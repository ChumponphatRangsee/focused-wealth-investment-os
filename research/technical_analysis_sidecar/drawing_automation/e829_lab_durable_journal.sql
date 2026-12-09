-- E8.29 G2 COPY LAB ONLY. No provider or production deployment.
BEGIN;
DO $guard$
BEGIN
 IF current_database() <> 'e829_lab_ci' OR current_user <> 'postgres'
    OR to_regclass('e829_lab.drawing_journal') IS NULL
    OR to_regclass('e829_lab.workspace_lease') IS NULL
    OR to_regclass('fwios_chart_internal.drawing_journal') IS NOT NULL
 THEN RAISE EXCEPTION 'E829_COPY_ONLY_REQUIRED'; END IF;
END $guard$;
ALTER TABLE e829_lab.drawing_journal
 ADD COLUMN action_encoding text NOT NULL CHECK (action_encoding='UTF8_JSON_BYTES_V1'),
 ADD COLUMN action_bytes text NOT NULL CHECK (octet_length(action_bytes) BETWEEN 2 AND 16384),
 ADD COLUMN lab_receipt jsonb,
 ADD CONSTRAINT e829_hash_matches CHECK (payload_sha256=encode(sha256(convert_to(action_bytes,'UTF8')),'hex')),
 ADD CONSTRAINT e829_receipt_phase CHECK ((status='COMMITTED')=(lab_receipt IS NOT NULL));
-- Immutable intent even if an accidental UPDATE is issued by the lab operator.
CREATE FUNCTION e829_lab.immutable_intent() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
 IF ROW(NEW.event_key,NEW.workspace_id,NEW.is_test,NEW.fence_token,NEW.expected_workspace_version,
        NEW.chart_index,NEW.agent_id,NEW.payload_sha256,NEW.action_encoding,NEW.action_bytes)
    IS DISTINCT FROM
    ROW(OLD.event_key,OLD.workspace_id,OLD.is_test,OLD.fence_token,OLD.expected_workspace_version,
        OLD.chart_index,OLD.agent_id,OLD.payload_sha256,OLD.action_encoding,OLD.action_bytes)
 OR (OLD.lab_receipt IS NOT NULL AND NEW.lab_receipt IS DISTINCT FROM OLD.lab_receipt)
 THEN RAISE EXCEPTION 'E829_IMMUTABLE_INTENT'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER e829_immutable BEFORE UPDATE ON e829_lab.drawing_journal
 FOR EACH ROW EXECUTE FUNCTION e829_lab.immutable_intent();

CREATE FUNCTION e829_lab.transition(
 op text, k text, raw_action text, expected bigint, fence bigint DEFAULT NULL,
 receipt jsonb DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE
 l e829_lab.workspace_lease%ROWTYPE;
 j e829_lab.drawing_journal%ROWTYPE;
 a jsonb; h text; pane smallint; tf text; event_time bigint; anchor jsonb; expires timestamptz;
 out_status text; did text; ver bigint;
BEGIN
 IF current_database()<>'e829_lab_ci' OR current_user<>'postgres' THEN
   RETURN jsonb_build_object('status','BLOCKED','reason','COPY_ONLY'); END IF;
 IF op IS NULL OR op NOT IN ('RESERVE','HOLD','DISPATCH','ABORT','UNKNOWN','COMMIT')
    OR k IS NULL OR k !~ '^Bff6ymmQ[|]BYBIT_SPOT[|]BTCUSDT[|](4H|1D)[|](4H|1D):[HL]:[0-9]{13}:BREAK$'
    OR expected IS NULL OR expected<1 OR raw_action IS NULL
    OR octet_length(raw_action) NOT BETWEEN 2 AND 16384 THEN
   RETURN jsonb_build_object('status','BLOCKED','reason','BAD_INPUT'); END IF;
 tf:=split_part(k,'|',4);
 IF tf<>split_part(split_part(k,'|',5),':',1) THEN
   RETURN jsonb_build_object('status','BLOCKED','reason','BAD_TIMEFRAME'); END IF;
 pane:=CASE WHEN tf='4H' THEN 0 ELSE 1 END;
 event_time:=split_part(split_part(k,'|',5),':',3)::bigint;
 BEGIN a:=raw_action::jsonb;
 EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN
   RETURN jsonb_build_object('status','BLOCKED','reason','BAD_JSON'); END;
 IF jsonb_typeof(a) IS DISTINCT FROM 'object' THEN
   RETURN jsonb_build_object('status','BLOCKED','reason','BAD_ACTION'); END IF;
 IF NOT (a ?& ARRAY['event_key','agent_id','chartIndex','tool','text','anchors','style','engine_sha','analysis_id','closed_at_ms'])
    OR (SELECT count(*) FROM jsonb_object_keys(a))<>10
    OR a->>'event_key' IS DISTINCT FROM k
    OR a->>'agent_id' IS DISTINCT FROM 'agent:e829-copy-test'
    OR a->'chartIndex' IS DISTINCT FROM to_jsonb(pane)
    OR a->>'tool' IS DISTINCT FROM 'HorizontalLine'
    OR COALESCE(a->>'text','') !~ '^FWIOS (BOS|CHOCH) (4H|1D) (4H|1D):[HL]:[0-9]{13}:BREAK$'
    OR split_part(a->>'text',' ',3)<>tf OR split_part(a->>'text',' ',4)<>split_part(k,'|',5)
    OR COALESCE(a->>'engine_sha','') !~ '^[0-9a-f]{40}$'
    OR COALESCE(a->>'analysis_id','') !~ '^ta-analysis-sha256-v1:[0-9a-f]{64}$'
    OR COALESCE(a->>'closed_at_ms','') !~ '^[0-9]{13}$'
    OR jsonb_typeof(a->'closed_at_ms') IS DISTINCT FROM 'number'
    OR jsonb_typeof(a->'anchors') IS DISTINCT FROM 'array'
    OR jsonb_typeof(a->'style') IS DISTINCT FROM 'object' THEN
   RETURN jsonb_build_object('status','BLOCKED','reason','BAD_ACTION'); END IF;
 IF (a->>'closed_at_ms')::bigint<event_time OR jsonb_array_length(a->'anchors')<>1 THEN
   RETURN jsonb_build_object('status','BLOCKED','reason','BAD_CLOSED_EVENT'); END IF;
 anchor:=a->'anchors'->0;
 IF jsonb_typeof(anchor) IS DISTINCT FROM 'object' THEN
   RETURN jsonb_build_object('status','BLOCKED','reason','BAD_ANCHOR'); END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(anchor))<>3
    OR anchor->>'role' IS DISTINCT FROM 'point'
    OR anchor->'time' IS DISTINCT FROM a->'closed_at_ms'
    OR jsonb_typeof(anchor->'price') IS DISTINCT FROM 'number'
    OR COALESCE(anchor->>'price','') !~ '^[0-9]+([.][0-9]+)?$'
    OR (anchor->>'price')::numeric<=0
    OR EXISTS(SELECT 1 FROM jsonb_object_keys(a->'style') AS x(name)
       WHERE name NOT IN ('color','fontColor','lineWidth','lineStyle','fontSize','textPosition','textVerticalPosition','fontWeight','fontStyle'))
 THEN RETURN jsonb_build_object('status','BLOCKED','reason','BAD_ANCHOR_OR_STYLE'); END IF;
 -- Exact UTF8 bytes, not implicit JSONB reserialization. Different bytes fail closed.
 h:=encode(sha256(convert_to(raw_action,'UTF8')),'hex');
 SELECT * INTO l FROM e829_lab.workspace_lease WHERE workspace_id='Bff6ymmQ' FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','BLOCKED','reason','NO_LAB_LEASE'); END IF;
 SELECT * INTO j FROM e829_lab.drawing_journal WHERE event_key=k FOR UPDATE;
 IF op='RESERVE' THEN
   IF j.event_key IS NOT NULL THEN
     IF j.action_bytes IS DISTINCT FROM raw_action OR j.payload_sha256 IS DISTINCT FROM h
        OR j.expected_workspace_version IS DISTINCT FROM expected THEN
       RETURN jsonb_build_object('status','STOP_FOR_REVIEW','reason','INTENT_CHANGED'); END IF;
     IF j.status='COMMITTED' THEN
       RETURN jsonb_build_object('status','DUPLICATE_NOOP','event_key',k,'hash',h,'fence',j.fence_token::text); END IF;
     RETURN jsonb_build_object('status','STOP_FOR_REVIEW','reason','EVENT_NONREPLAYABLE','phase',j.status);
   END IF;
   IF fence IS NOT NULL OR receipt IS NOT NULL OR l.lease_state<>'IDLE' OR l.active_event_key IS NOT NULL
      OR EXISTS(SELECT 1 FROM e829_lab.drawing_journal WHERE workspace_id='Bff6ymmQ' AND status IN ('PENDING','ADD_DISPATCHED','UNKNOWN','CONFLICT'))
      OR l.fence_counter>=9223372036854775806 THEN
     RETURN jsonb_build_object('status','STOP_FOR_REVIEW','reason','WORKSPACE_BUSY_OR_INVALID'); END IF;
   fence:=l.fence_counter+1; expires:=clock_timestamp()+interval '120 seconds';
   UPDATE e829_lab.workspace_lease SET fence_counter=fence,active_event_key=k,lease_state='PENDING',lease_expires_at=expires,updated_at=clock_timestamp() WHERE workspace_id='Bff6ymmQ';
   INSERT INTO e829_lab.drawing_journal(event_key,workspace_id,is_test,status,fence_token,expected_workspace_version,lease_expires_at,chart_index,agent_id,payload_sha256,action_encoding,action_bytes,incident_reason)
   VALUES(k,'Bff6ymmQ',false,'PENDING',fence,expected,expires,pane,'agent:e829-copy-test',h,'UTF8_JSON_BYTES_V1',raw_action,'COPY_ONLY_NO_PROVIDER');
   out_status:='PENDING';
 ELSE
   IF j.event_key IS NULL OR fence IS NULL OR fence<1
      OR l.active_event_key IS DISTINCT FROM k OR l.fence_counter IS DISTINCT FROM fence
      OR j.fence_token IS DISTINCT FROM fence OR j.action_bytes IS DISTINCT FROM raw_action
      OR j.payload_sha256 IS DISTINCT FROM h OR j.expected_workspace_version IS DISTINCT FROM expected
      OR j.status IS DISTINCT FROM l.lease_state
      OR (op<>'COMMIT' AND receipt IS NOT NULL) THEN
      RETURN jsonb_build_object('status','STOP_FOR_REVIEW','reason','STALE_FENCE_OR_INTENT'); END IF;
   IF op IN ('HOLD','DISPATCH','ABORT') AND (j.status<>'PENDING' OR j.dispatched_at IS NOT NULL) THEN
      RETURN jsonb_build_object('status','BLOCKED','reason','NOT_PRE_DISPATCH'); END IF;
   IF op IN ('UNKNOWN','COMMIT') AND (j.status<>'ADD_DISPATCHED' OR j.dispatched_at IS NULL) THEN
      RETURN jsonb_build_object('status','BLOCKED','reason','NOT_DISPATCHED'); END IF;
   IF op='HOLD' THEN
      UPDATE e829_lab.drawing_journal SET incident_reason='LAB_HELD_NO_PROVIDER_CALL',updated_at=clock_timestamp() WHERE event_key=k;
      out_status:='PENDING';
   ELSIF op='DISPATCH' THEN
      IF j.incident_reason='LAB_HELD_NO_PROVIDER_CALL' OR l.lease_expires_at<=clock_timestamp()+interval '15 seconds' THEN
         RETURN jsonb_build_object('status','STOP_FOR_REVIEW','reason','HELD_OR_SHORT_LEASE'); END IF;
      UPDATE e829_lab.drawing_journal SET status='ADD_DISPATCHED',dispatched_at=clock_timestamp(),updated_at=clock_timestamp() WHERE event_key=k;
      UPDATE e829_lab.workspace_lease SET lease_state='ADD_DISPATCHED',updated_at=clock_timestamp() WHERE workspace_id='Bff6ymmQ';
      out_status:='ADD_DISPATCHED';
   ELSIF op='UNKNOWN' THEN
      UPDATE e829_lab.drawing_journal SET status='UNKNOWN',incident_reason='LAB_SIMULATED_ATTEMPT_UNKNOWN',updated_at=clock_timestamp() WHERE event_key=k;
      UPDATE e829_lab.workspace_lease SET lease_state='UNKNOWN',updated_at=clock_timestamp() WHERE workspace_id='Bff6ymmQ';
      out_status:='UNKNOWN';
   ELSIF op='ABORT' THEN
      UPDATE e829_lab.drawing_journal SET status='ABORTED',incident_reason='LAB_NO_DISPATCH',updated_at=clock_timestamp() WHERE event_key=k;
      out_status:='ABORTED';
   ELSIF op='COMMIT' THEN
      -- Explicitly synthetic receipt, NEVER provider attestation.
      IF jsonb_typeof(receipt) IS DISTINCT FROM 'object' THEN RETURN jsonb_build_object('status','BLOCKED','reason','BAD_LAB_RECEIPT'); END IF;
      IF (SELECT count(*) FROM jsonb_object_keys(receipt))<>6
        OR receipt->>'kind' IS DISTINCT FROM 'SYNTHETIC_LAB_ONLY'
        OR receipt->>'event_key' IS DISTINCT FROM k OR receipt->>'hash' IS DISTINCT FROM h
        OR receipt->>'agent_id' IS DISTINCT FROM 'agent:e829-copy-test'
        OR COALESCE(receipt->>'drawing_id','') !~ '^lab_only_[a-z0-9]{8,64}$'
        OR COALESCE(receipt->>'version','') !~ '^[1-9][0-9]{0,17}$'
        OR l.lease_expires_at<=clock_timestamp() THEN
        RETURN jsonb_build_object('status','STOP_FOR_REVIEW','reason','BAD_LAB_RECEIPT'); END IF;
      did:=receipt->>'drawing_id'; ver:=(receipt->>'version')::bigint;
      IF ver<=expected THEN RETURN jsonb_build_object('status','STOP_FOR_REVIEW','reason','BAD_LAB_VERSION'); END IF;
      UPDATE e829_lab.drawing_journal SET status='COMMITTED',drawing_id=did,confirmed_workspace_version=ver,lab_receipt=receipt,incident_reason='SYNTHETIC_LAB_ONLY',updated_at=clock_timestamp() WHERE event_key=k;
      out_status:='COMMITTED_TEST_ONLY';
   END IF;
   IF out_status IN ('ABORTED','COMMITTED_TEST_ONLY') THEN
      UPDATE e829_lab.workspace_lease SET lease_state='IDLE',active_event_key=NULL,lease_expires_at=NULL,updated_at=clock_timestamp() WHERE workspace_id='Bff6ymmQ';
   END IF;
 END IF;
 RETURN jsonb_build_object('status',out_status,'event_key',k,'hash',h,'fence',fence::text,'lab_only',true);
END $$;
REVOKE ALL ON FUNCTION e829_lab.transition(text,text,text,bigint,bigint,jsonb), e829_lab.immutable_intent() FROM PUBLIC,anon,authenticated,service_role;
-- E8.32 COPY-only read status, single consistent SQL snapshot.
CREATE FUNCTION e829_lab.read_status() RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $read$
 SELECT CASE WHEN current_database()<>'e829_lab_ci' OR current_user<>'postgres'
   THEN jsonb_build_object('status','UNVERIFIED')
   ELSE COALESCE((
     SELECT jsonb_build_object('workspace_id','Bff6ymmQ',
       'status',CASE WHEN l.lease_state='IDLE' AND l.active_event_key IS NULL
         AND j.n=0 THEN 'CLEAR' ELSE 'REVIEW_REQUIRED' END,
       'unresolved_count',j.n,'lease_state',l.lease_state,'active_event_key',l.active_event_key)
     FROM e829_lab.workspace_lease l CROSS JOIN (
       SELECT count(*) AS n FROM e829_lab.drawing_journal
       WHERE workspace_id='Bff6ymmQ' AND status IN ('PENDING','ADD_DISPATCHED','UNKNOWN','CONFLICT')
     ) j WHERE l.workspace_id='Bff6ymmQ' AND l.is_test=false
   ),jsonb_build_object('status','UNVERIFIED')) END;
$read$;
REVOKE ALL ON FUNCTION e829_lab.read_status() FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
