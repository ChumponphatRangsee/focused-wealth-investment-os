-- E8.24 COPY-ONLY PostgreSQL LAB. NEVER execute against Supabase Production.
-- This runs ONLY after the test fixture copies the E8.17 storage DDL into
-- a separate local database named e824_lab_ci and schema e824_lab.
-- It does not create another canonical portfolio/chart ledger in Production.
-- G1 provider-issued chart-only token identity is NOT attested.
DO $guard$
BEGIN
  IF current_database()<>'e824_lab_ci' OR
     to_regclass('e824_lab.drawing_journal') IS NULL OR
     to_regclass('e824_lab.workspace_lease') IS NULL THEN
    RAISE EXCEPTION 'E824_COPY_ONLY_DATABASE_REQUIRED';
  END IF;
END $guard$;

CREATE OR REPLACE FUNCTION e824_lab.transition(
  p_action text,
  p_event_key text,
  p_payload jsonb DEFAULT NULL,
  p_expected_version bigint DEFAULT NULL,
  p_chart_index smallint DEFAULT NULL,
  p_agent_id text DEFAULT NULL,
  p_fence bigint DEFAULT NULL,
  p_drawing_id text DEFAULT NULL,
  p_confirmed_version bigint DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER
SET search_path TO 'pg_catalog'
AS $fn$
DECLARE
  v_lease e824_lab.workspace_lease%ROWTYPE;
  v_event e824_lab.drawing_journal%ROWTYPE;
  v_hash text;
  v_new_fence bigint;
  v_expires timestamptz;
BEGIN
  -- COPY-only lab function; forbid invocation in a repurposed database.
  IF current_database()<>'e824_lab_ci' THEN
    RETURN jsonb_build_object('status','BLOCKED','reason','E824_COPY_ONLY');
  END IF;
  IF p_action NOT IN ('RESERVE','DISPATCH','UNKNOWN','ABORT','COMMIT')
    OR p_event_key !~ '^Bff6ymmQ[|]BYBIT_SPOT[|]BTCUSDT[|](4H|1D)[|](4H|1D):[HL]:[0-9]{13}:BREAK$'
    OR split_part(p_event_key,'|',4)<>split_part(split_part(p_event_key,'|',5),':',1) THEN
    RETURN jsonb_build_object('status','BLOCKED','reason','INVALID_LAB_EVENT');
  END IF;

  -- Workspace-wide row lock, not merely a unique key lock.
  SELECT * INTO v_lease FROM e824_lab.workspace_lease
    WHERE workspace_id='Bff6ymmQ' AND is_test=false FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status','BLOCKED','reason','LAB_WORKSPACE_LEASE_NOT_PRESEEDED');
  END IF;
  SELECT * INTO v_event FROM e824_lab.drawing_journal
    WHERE event_key=p_event_key;

  IF p_action='RESERVE' THEN
    IF p_payload IS NULL OR jsonb_typeof(p_payload)<>'object'
      OR p_expected_version IS NULL OR p_expected_version<1
      OR p_chart_index IS NULL OR p_chart_index NOT IN (0,1)
      OR p_agent_id IS NULL OR length(p_agent_id) NOT BETWEEN 8 AND 128
      OR p_payload->>'tool'<>'HorizontalLine'
      OR p_payload->>'chartIndex'<>p_chart_index::text
      OR p_payload->>'text' !~ '^FWIOS (BOS|CHOCH) (4H|1D) (4H|1D):[HL]:[0-9]{13}:BREAK$'
      OR jsonb_typeof(p_payload->'anchors')<>'array'
      OR jsonb_array_length(p_payload->'anchors')<>1
      OR p_payload->'anchors'->0->>'time' !~ '^[0-9]{13}$'
      OR p_payload->'anchors'->0->>'price' !~ '^[0-9]+([.][0-9]+)?$'
      OR (p_chart_index=0 AND split_part(p_event_key,'|',4)<>'4H')
      OR (p_chart_index=1 AND split_part(p_event_key,'|',4)<>'1D')
      OR split_part(p_payload->>'text',' ',3)<>split_part(p_event_key,'|',4)
      OR split_part(p_payload->>'text',' ',4)<>split_part(p_event_key,'|',5)
    THEN
      RETURN jsonb_build_object('status','BLOCKED','reason','INVALID_LAB_ACTION');
    END IF;
    v_hash:=encode(public.digest(p_payload::text,'sha256'),'hex');
    IF FOUND THEN
      IF v_event.payload_sha256<>v_hash
         OR v_event.expected_workspace_version<>p_expected_version
         OR v_event.chart_index<>p_chart_index
         OR v_event.agent_id<>p_agent_id THEN
        RETURN jsonb_build_object('status','STOP_FOR_REVIEW','reason','EVENT_PAYLOAD_CHANGED');
      END IF;
      IF v_event.status='COMMITTED' THEN
        RETURN jsonb_build_object('status','DUPLICATE_NOOP','reason','ALREADY_COMMITTED');
      END IF;
      RETURN jsonb_build_object('status','STOP_FOR_REVIEW','reason','EXISTING_EVENT_NONREPLAYABLE',
                                'phase',v_event.status);
    END IF;
    IF v_lease.lease_state<>'IDLE' OR v_lease.active_event_key IS NOT NULL
       OR EXISTS(SELECT 1 FROM e824_lab.drawing_journal
                 WHERE workspace_id='Bff6ymmQ'
                   AND status IN ('PENDING','ADD_DISPATCHED','UNKNOWN','CONFLICT')) THEN
      RETURN jsonb_build_object('status','STOP_FOR_REVIEW','reason','WORKSPACE_BUSY_OR_QUARANTINED');
    END IF;
    IF v_lease.fence_counter>=9223372036854775806 THEN
      RETURN jsonb_build_object('status','BLOCKED','reason','FENCE_EXHAUSTED');
    END IF;
    v_new_fence:=v_lease.fence_counter+1;
    v_expires:=clock_timestamp()+interval '120 seconds';
    UPDATE e824_lab.workspace_lease
      SET fence_counter=v_new_fence, active_event_key=p_event_key,
          lease_state='PENDING', lease_expires_at=v_expires, updated_at=clock_timestamp()
      WHERE workspace_id='Bff6ymmQ' AND is_test=false;
    INSERT INTO e824_lab.drawing_journal(
        event_key,workspace_id,is_test,status,fence_token,expected_workspace_version,
        lease_expires_at,chart_index,agent_id,payload_sha256,incident_reason)
      VALUES(p_event_key,'Bff6ymmQ',false,'PENDING',v_new_fence,p_expected_version,
             v_expires,p_chart_index,p_agent_id,v_hash,'E824_LAB_NO_PROVIDER_CALL');
    RETURN jsonb_build_object('status','RESERVED','fence',v_new_fence,
                              'lease_expires_at',v_expires);
  END IF;

  IF p_fence IS NULL OR p_fence<1 OR v_lease.fence_counter<>p_fence
    OR v_lease.active_event_key<>p_event_key
    OR NOT FOUND OR v_event.fence_token<>p_fence OR v_event.is_test<>false
    OR v_event.workspace_id<>'Bff6ymmQ' THEN
    RETURN jsonb_build_object('status','BLOCKED','reason','STALE_FENCE_OR_EVENT');
  END IF;

  IF p_action='DISPATCH' THEN
    IF v_event.status<>'PENDING' OR v_lease.lease_state<>'PENDING'
       OR v_event.dispatched_at IS NOT NULL OR
          v_lease.lease_expires_at<=clock_timestamp()+interval '15 seconds'
       OR p_payload IS NULL OR
          encode(public.digest(p_payload::text,'sha256'),'hex')<>v_event.payload_sha256
       OR p_expected_version IS DISTINCT FROM v_event.expected_workspace_version
       OR p_chart_index IS DISTINCT FROM v_event.chart_index
       OR p_agent_id IS DISTINCT FROM v_event.agent_id THEN
      RETURN jsonb_build_object('status','BLOCKED','reason','DISPATCH_PHASE_LEASE_OR_ACTION_INVALID');
    END IF;
    UPDATE e824_lab.drawing_journal
      SET status='ADD_DISPATCHED',dispatched_at=clock_timestamp(),updated_at=clock_timestamp()
      WHERE event_key=p_event_key AND status='PENDING' AND fence_token=p_fence;
    UPDATE e824_lab.workspace_lease SET lease_state='ADD_DISPATCHED',
      updated_at=clock_timestamp()
      WHERE workspace_id='Bff6ymmQ' AND fence_counter=p_fence;
    RETURN jsonb_build_object('status','DISPATCHED','fence',p_fence);
  ELSIF p_action='UNKNOWN' THEN
    -- A RESERVED/PENDING outcome remains unresolved without inventing a
    -- provider request. E8.17 schema requires dispatched_at for UNKNOWN.
    IF v_event.status<>'ADD_DISPATCHED' OR v_event.dispatched_at IS NULL
       OR v_lease.lease_state<>'ADD_DISPATCHED' THEN
      RETURN jsonb_build_object('status','BLOCKED','reason','UNKNOWN_ONLY_AFTER_DISPATCH');
    END IF;
    UPDATE e824_lab.drawing_journal
      SET status='UNKNOWN',incident_reason='E824_UNRESOLVED_NO_RETRY',
          updated_at=clock_timestamp()
      WHERE event_key=p_event_key AND fence_token=p_fence;
    UPDATE e824_lab.workspace_lease
      SET lease_state='UNKNOWN',updated_at=clock_timestamp()
      WHERE workspace_id='Bff6ymmQ' AND fence_counter=p_fence;
    RETURN jsonb_build_object('status','QUARANTINED_UNRESOLVED');
  ELSIF p_action='ABORT' THEN
    IF v_event.status<>'PENDING' OR v_lease.lease_state<>'PENDING'
      OR v_event.dispatched_at IS NOT NULL THEN
      RETURN jsonb_build_object('status','BLOCKED','reason','ABORT_DISPATCHED_OR_NOT_PENDING');
    END IF;
    UPDATE e824_lab.drawing_journal SET status='ABORTED',
      incident_reason='E824_LAB_ABORT_BEFORE_ADD',
      updated_at=clock_timestamp() WHERE event_key=p_event_key AND fence_token=p_fence;
    UPDATE e824_lab.workspace_lease SET lease_state='IDLE',
      active_event_key=NULL,lease_expires_at=NULL,updated_at=clock_timestamp()
      WHERE workspace_id='Bff6ymmQ' AND fence_counter=p_fence;
    RETURN jsonb_build_object('status','ABORTED_BEFORE_ADD');
  ELSIF p_action='COMMIT' THEN
    IF v_event.status<>'ADD_DISPATCHED' OR v_event.dispatched_at IS NULL
      OR v_lease.lease_state<>'ADD_DISPATCHED'
      OR v_lease.lease_expires_at<=clock_timestamp()
      OR p_drawing_id IS NULL OR length(p_drawing_id)<8
      OR p_confirmed_version IS NULL
      OR p_confirmed_version<=v_event.expected_workspace_version THEN
      RETURN jsonb_build_object('status','BLOCKED','reason','COMMIT_PHASE_LEASE_OR_RECEIPT_INVALID');
    END IF;
    -- A caller must separately attest a real provider readback, authorship,
    -- unique drawing membership and anchor matches. Lab's fabricated receipt
    -- is NOT proof of any actual OpenMarket ADD.
    UPDATE e824_lab.drawing_journal SET status='COMMITTED',
      drawing_id=p_drawing_id,confirmed_workspace_version=p_confirmed_version,
      updated_at=clock_timestamp(),incident_reason='E824_LAB_FAKE_RECEIPT_ONLY'
      WHERE event_key=p_event_key AND fence_token=p_fence;
    UPDATE e824_lab.workspace_lease SET lease_state='IDLE',
      active_event_key=NULL,lease_expires_at=NULL,updated_at=clock_timestamp()
      WHERE workspace_id='Bff6ymmQ' AND fence_counter=p_fence;
    RETURN jsonb_build_object('status','COMMITTED_TEST_ONLY','drawing_id',p_drawing_id);
  END IF;
  RETURN jsonb_build_object('status','BLOCKED','reason','UNKNOWN_LAB_TRANSITION');
END
$fn$;

-- Even in a local test database, do not expose a writer transition to PUBLIC.
REVOKE ALL ON FUNCTION e824_lab.transition(text,text,jsonb,bigint,smallint,text,bigint,text,bigint)
  FROM PUBLIC, anon, authenticated, service_role;
