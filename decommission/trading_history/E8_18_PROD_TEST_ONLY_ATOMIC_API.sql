-- E8.18 synthetic-only atomic journal API. Not a production chart writer.
-- No live-workspace writes, OpenMarket RPC, broker calls, Cron, Edge deployment.
DO $preflight$
BEGIN
 IF to_regclass('fwios_chart_internal.drawing_journal') IS NULL
    OR to_regclass('fwios_chart_internal.workspace_lease') IS NULL
    OR EXISTS(SELECT 1 FROM fwios_chart_internal.drawing_journal WHERE workspace_id='Bff6ymmQ')
    OR EXISTS(SELECT 1 FROM fwios_chart_internal.workspace_lease WHERE workspace_id='Bff6ymmQ')
    OR (SELECT COUNT(*) FROM fwios_chart_internal.drawing_journal
         WHERE event_key='TEST_E817_20261208_A' AND status='UNKNOWN')<>1
    OR EXISTS(SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='fwios_chart_internal')
 THEN RAISE EXCEPTION 'E818_FAIL_CLOSED_PREFLIGHT'; END IF;
END $preflight$;

ALTER TABLE fwios_chart_internal.drawing_journal
 DROP CONSTRAINT drawing_journal_workspace_id_check,
 DROP CONSTRAINT drawing_journal_check,
 ADD CONSTRAINT drawing_journal_workspace_id_check CHECK (
  workspace_id IN('Bff6ymmQ','__FWIOS_RECOVERY_PROBE__','__FWIOS_E818_ATOMIC_RACE__','__FWIOS_E818_ATOMIC_COMMIT__')),
 ADD CONSTRAINT drawing_journal_check CHECK (is_test=(workspace_id<>'Bff6ymmQ'));
ALTER TABLE fwios_chart_internal.workspace_lease
 DROP CONSTRAINT workspace_lease_workspace_id_check,
 DROP CONSTRAINT workspace_lease_check,
 ADD CONSTRAINT workspace_lease_workspace_id_check CHECK (
  workspace_id IN('Bff6ymmQ','__FWIOS_RECOVERY_PROBE__','__FWIOS_E818_ATOMIC_RACE__','__FWIOS_E818_ATOMIC_COMMIT__')),
 ADD CONSTRAINT workspace_lease_check CHECK (is_test=(workspace_id<>'Bff6ymmQ'));

INSERT INTO fwios_chart_internal.workspace_lease(workspace_id,is_test,fence_counter,lease_state)
VALUES ('__FWIOS_E818_ATOMIC_RACE__',true,0,'IDLE'),
       ('__FWIOS_E818_ATOMIC_COMMIT__',true,0,'IDLE');

-- One private transactional state machine provides Reserve/Dispatch/Unknown/Commit.
-- Every call row-locks the workspace lease; it never calls OpenMarket or broker.
CREATE FUNCTION fwios_chart_internal.e818_test_transition(
 p_action text,p_workspace text,p_event_key text,
 p_fence bigint DEFAULT NULL,p_payload_sha256 text DEFAULT NULL,
 p_expected_version bigint DEFAULT NULL,p_chart_index smallint DEFAULT NULL,
 p_synthetic_drawing_id text DEFAULT NULL,p_confirmed_version bigint DEFAULT NULL,
 p_receipt text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog
AS $fn$
DECLARE
 v_lease fwios_chart_internal.workspace_lease%ROWTYPE;
 v_event fwios_chart_internal.drawing_journal%ROWTYPE;
 v_new_fence bigint;
 v_exp timestamptz;
 v_changed integer;
 v_event_found boolean;
BEGIN
 IF p_action NOT IN ('RESERVE','DISPATCH','UNKNOWN','COMMIT')
    OR p_workspace NOT IN ('__FWIOS_E818_ATOMIC_RACE__','__FWIOS_E818_ATOMIC_COMMIT__')
    OR NOT ( (p_workspace='__FWIOS_E818_ATOMIC_RACE__' AND p_event_key ~ '^TEST_E818_RACE_[A-Z0-9_]{1,64}$')
          OR (p_workspace='__FWIOS_E818_ATOMIC_COMMIT__' AND p_event_key ~ '^TEST_E818_COMMIT_[A-Z0-9_]{1,64}$') )
 THEN
    RETURN jsonb_build_object('status','BLOCKED','reason','TEST_WORKSPACE_OR_EVENT_ONLY');
 END IF;
 SELECT * INTO v_lease FROM fwios_chart_internal.workspace_lease
 WHERE workspace_id=p_workspace AND is_test=true FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','BLOCKED','reason','TEST_LEASE_MISSING'); END IF;

 SELECT * INTO v_event FROM fwios_chart_internal.drawing_journal
 WHERE event_key=p_event_key;
 v_event_found:=FOUND;

 IF p_action='RESERVE' THEN
    IF p_payload_sha256 IS NULL OR p_payload_sha256 !~ '^[0-9a-f]{64}$'
       OR p_expected_version IS NULL OR p_expected_version<1
       OR p_chart_index IS NULL OR p_chart_index NOT IN (0,1) THEN
      RETURN jsonb_build_object('status','BLOCKED','reason','INVALID_TEST_PAYLOAD');
    END IF;
    IF v_event_found THEN
      IF v_event.workspace_id<>p_workspace OR v_event.payload_sha256<>p_payload_sha256
         OR v_event.chart_index<>p_chart_index
         OR v_event.expected_workspace_version<>p_expected_version THEN
        RETURN jsonb_build_object('status','STOP_FOR_REVIEW','reason','EVENT_PAYLOAD_CONFLICT');
      END IF;
      IF v_event.status='COMMITTED' THEN
        RETURN jsonb_build_object('status','DUPLICATE_NOOP','reason','SYNTHETIC_EVENT_ALREADY_COMMITTED');
      END IF;
      RETURN jsonb_build_object('status','STOP_FOR_REVIEW','reason','EXISTING_UNRESOLVED_OR_NONREPLAYABLE',
                                'journal_status',v_event.status);
    END IF;
    IF v_lease.lease_state<>'IDLE' OR v_lease.active_event_key IS NOT NULL
       OR EXISTS(SELECT 1 FROM fwios_chart_internal.drawing_journal
                 WHERE workspace_id=p_workspace AND status IN('PENDING','ADD_DISPATCHED','UNKNOWN','CONFLICT')) THEN
      RETURN jsonb_build_object('status','STOP_FOR_REVIEW','reason','WORKSPACE_BUSY_OR_QUARANTINED',
                                'lease_state',v_lease.lease_state);
    END IF;
    IF v_lease.fence_counter >= 9223372036854775806 THEN
      RETURN jsonb_build_object('status','BLOCKED','reason','FENCE_EXHAUSTED');
    END IF;
    v_new_fence:=v_lease.fence_counter+1;
    v_exp:=clock_timestamp()+INTERVAL '120 seconds';
    UPDATE fwios_chart_internal.workspace_lease
      SET fence_counter=v_new_fence,active_event_key=p_event_key,lease_state='PENDING',
          lease_expires_at=v_exp,updated_at=clock_timestamp()
    WHERE workspace_id=p_workspace AND is_test=true;
    GET DIAGNOSTICS v_changed=ROW_COUNT;
    IF v_changed<>1 THEN RAISE EXCEPTION 'E818_RESERVE_LEASE_UPDATE_FAILED'; END IF;
    INSERT INTO fwios_chart_internal.drawing_journal(
      event_key,workspace_id,is_test,status,fence_token,expected_workspace_version,
      lease_expires_at,chart_index,agent_id,payload_sha256,incident_reason)
    VALUES(p_event_key,p_workspace,true,'PENDING',v_new_fence,p_expected_version,
           v_exp,p_chart_index,'TEST_E818_NO_PROVIDER_CALL',p_payload_sha256,'TEST_ONLY_NO_OPENMARKET');
    GET DIAGNOSTICS v_changed=ROW_COUNT;
    IF v_changed<>1 THEN RAISE EXCEPTION 'E818_RESERVE_JOURNAL_INSERT_FAILED'; END IF;
    RETURN jsonb_build_object('status','RESERVED_TEST_ONLY','fence',v_new_fence,
             'backend_pid',pg_backend_pid(),'lock_acquired_at',clock_timestamp(),
             'event_key',p_event_key);
 END IF;

 -- No dispatch, unknown or commit without a durable existing journal record.
 IF NOT v_event_found THEN
   RETURN jsonb_build_object('status','BLOCKED','reason','JOURNAL_ROW_MISSING');
 END IF;
 -- All transitions require the exact fenced workspace claim.
 IF p_fence IS NULL OR p_fence<1 OR v_lease.fence_counter<>p_fence
    OR v_lease.active_event_key<>p_event_key THEN
    RETURN jsonb_build_object('status','BLOCKED','reason','STALE_FENCE_OR_EVENT');
 END IF;
 IF v_event.workspace_id<>p_workspace OR v_event.is_test<>true
    OR v_event.fence_token<>p_fence THEN
    RETURN jsonb_build_object('status','BLOCKED','reason','JOURNAL_FENCE_MISMATCH');
 END IF;

 IF p_action='DISPATCH' THEN
    IF v_lease.lease_state<>'PENDING' OR v_event.status<>'PENDING'
       OR v_event.dispatched_at IS NOT NULL
       OR v_lease.lease_expires_at<=clock_timestamp() THEN
      RETURN jsonb_build_object('status','BLOCKED','reason','DISPATCH_PHASE_OR_LEASE_INVALID');
    END IF;
    UPDATE fwios_chart_internal.drawing_journal
      SET status='ADD_DISPATCHED',dispatched_at=clock_timestamp(),
          updated_at=clock_timestamp(),incident_reason='TEST_DISPATCH_NO_PROVIDER_CALL'
    WHERE event_key=p_event_key AND is_test=true AND status='PENDING' AND fence_token=p_fence;
    GET DIAGNOSTICS v_changed=ROW_COUNT;
    IF v_changed<>1 THEN RAISE EXCEPTION 'E818_DISPATCH_JOURNAL_UPDATE_FAILED'; END IF;
    UPDATE fwios_chart_internal.workspace_lease
      SET lease_state='ADD_DISPATCHED',updated_at=clock_timestamp()
    WHERE workspace_id=p_workspace AND is_test=true AND fence_counter=p_fence;
    GET DIAGNOSTICS v_changed=ROW_COUNT;
    IF v_changed<>1 THEN RAISE EXCEPTION 'E818_DISPATCH_LEASE_UPDATE_FAILED'; END IF;
    RETURN jsonb_build_object('status','DISPATCH_RECORDED_TEST_ONLY','fence',p_fence);
 ELSIF p_action='UNKNOWN' THEN
    IF v_lease.lease_state<>'ADD_DISPATCHED' OR v_event.status<>'ADD_DISPATCHED'
       OR v_event.dispatched_at IS NULL THEN
      RETURN jsonb_build_object('status','BLOCKED','reason','UNKNOWN_REQUIRES_DISPATCH');
    END IF;
    UPDATE fwios_chart_internal.drawing_journal
      SET status='UNKNOWN',updated_at=clock_timestamp(),
          incident_reason='TEST_ONLY_SIMULATED_TIMEOUT_NO_PROVIDER_CALL'
    WHERE event_key=p_event_key AND is_test=true AND status='ADD_DISPATCHED' AND fence_token=p_fence;
    GET DIAGNOSTICS v_changed=ROW_COUNT;
    IF v_changed<>1 THEN RAISE EXCEPTION 'E818_TRANSITION_JOURNAL_UPDATE_FAILED'; END IF;
    UPDATE fwios_chart_internal.workspace_lease
      SET lease_state='UNKNOWN',updated_at=clock_timestamp()
    WHERE workspace_id=p_workspace AND is_test=true AND fence_counter=p_fence;
    GET DIAGNOSTICS v_changed=ROW_COUNT;
    IF v_changed<>1 THEN RAISE EXCEPTION 'E818_UNKNOWN_LEASE_UPDATE_FAILED'; END IF;
    RETURN jsonb_build_object('status','UNKNOWN_QUARANTINED_TEST_ONLY','fence',p_fence);
 ELSIF p_action='COMMIT' THEN
    -- Only a synthetic marker/ID is accepted, never a claimed real chart receipt.
    IF p_receipt IS DISTINCT FROM 'SYNTHETIC_ONLY_NO_PROVIDER_CALL'
       OR p_synthetic_drawing_id IS NULL
       OR p_synthetic_drawing_id !~ '^TEST_DRAWING_E818_[A-Z0-9_]{1,64}$'
       OR p_confirmed_version IS NULL OR
          p_confirmed_version<=v_event.expected_workspace_version
       OR v_lease.lease_state<>'ADD_DISPATCHED'
       OR v_event.status<>'ADD_DISPATCHED' OR v_event.dispatched_at IS NULL
       OR v_lease.lease_expires_at<=clock_timestamp() THEN
      RETURN jsonb_build_object('status','BLOCKED','reason','SYNTHETIC_RECEIPT_OR_STATE_INVALID');
    END IF;
    UPDATE fwios_chart_internal.drawing_journal
      SET status='COMMITTED',drawing_id=p_synthetic_drawing_id,
          confirmed_workspace_version=p_confirmed_version,updated_at=clock_timestamp(),
          incident_reason='SIMULATED_ONLY_NOT_PROVIDER_VERIFIED'
    WHERE event_key=p_event_key AND is_test=true AND status='ADD_DISPATCHED' AND fence_token=p_fence;
    GET DIAGNOSTICS v_changed=ROW_COUNT;
    IF v_changed<>1 THEN RAISE EXCEPTION 'E818_TRANSITION_JOURNAL_UPDATE_FAILED'; END IF;
    UPDATE fwios_chart_internal.workspace_lease
      SET lease_state='IDLE',active_event_key=NULL,lease_expires_at=NULL,updated_at=clock_timestamp()
    WHERE workspace_id=p_workspace AND is_test=true AND fence_counter=p_fence;
    GET DIAGNOSTICS v_changed=ROW_COUNT;
    IF v_changed<>1 THEN RAISE EXCEPTION 'E818_COMMIT_LEASE_UPDATE_FAILED'; END IF;
    RETURN jsonb_build_object('status','SIMULATED_COMMIT_ONLY','fence',p_fence,
             'provider_receipt_verified',false,'drawing_id',p_synthetic_drawing_id);
 END IF;
 RETURN jsonb_build_object('status','BLOCKED','reason','UNEXPECTED_ACTION');
END $fn$;

REVOKE ALL ON FUNCTION fwios_chart_internal.e818_test_transition(
 text,text,text,bigint,text,bigint,smallint,text,bigint,text)
 FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON ALL TABLES IN SCHEMA fwios_chart_internal FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON SCHEMA fwios_chart_internal FROM PUBLIC,anon,authenticated,service_role;
COMMENT ON FUNCTION fwios_chart_internal.e818_test_transition(
 text,text,text,bigint,text,bigint,smallint,text,bigint,text)
 IS 'E8.18 test-only atomic reserve/dispatch/unknown/commit, postgres-only and never OpenMarket writer';
