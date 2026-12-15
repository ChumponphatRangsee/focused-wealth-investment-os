-- E8.39 authorized Production private API preparation. No login, chart mutation or provider COMMIT.
-- Supersedes unapplied E8.36 candidate SQL. Existing E8.38 initial lease required.
BEGIN;
-- E8.38: existing initialized IDLE production lease is now required.
SET LOCAL lock_timeout='3s';
LOCK TABLE fwios_chart_internal.workspace_lease, fwios_chart_internal.drawing_journal IN SHARE ROW EXCLUSIVE MODE;
DO $guard$
BEGIN
 IF current_database()<>'postgres' OR current_user<>'postgres'
    OR current_setting('server_version_num')::int < 170000
    OR EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN ('fwios_chart_writer','fwios_chart_api_owner'))
    OR EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='fwios_chart_internal' AND table_name='drawing_journal' AND column_name IN ('action_encoding','action_bytes'))
    OR to_regclass('fwios_chart_internal.drawing_journal') IS NULL
    OR to_regclass('fwios_chart_internal.workspace_lease') IS NULL
    OR EXISTS(SELECT 1 FROM fwios_chart_internal.drawing_journal WHERE NOT is_test)
    OR (SELECT count(*) FROM fwios_chart_internal.workspace_lease WHERE NOT is_test) <> 1
    OR NOT EXISTS(SELECT 1 FROM fwios_chart_internal.workspace_lease
        WHERE workspace_id='Bff6ymmQ' AND NOT is_test AND fence_counter=0
          AND lease_state='IDLE' AND active_event_key IS NULL AND lease_expires_at IS NULL)
 THEN RAISE EXCEPTION 'E839_UNEXPECTED_PRODUCTION_BASELINE'; END IF;
END $guard$;
-- Owner has narrowly scoped table rights; caller gets EXECUTE only.
CREATE ROLE fwios_chart_api_owner NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE fwios_chart_writer NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT fwios_chart_api_owner TO postgres WITH SET TRUE;
GRANT USAGE, CREATE ON SCHEMA fwios_chart_internal TO fwios_chart_api_owner;
GRANT USAGE ON SCHEMA fwios_chart_internal TO fwios_chart_writer;
ALTER TABLE fwios_chart_internal.drawing_journal
 ADD COLUMN action_encoding text,
 ADD COLUMN action_bytes text,
 ADD CONSTRAINT e839_real_intent CHECK (is_test OR (
   action_encoding IS NOT NULL AND action_encoding='E836_UTF8_ACTION_V1'
   AND action_bytes IS NOT NULL AND octet_length(action_bytes) BETWEEN 2 AND 16384
   AND payload_sha256=encode(sha256(convert_to(action_bytes,'UTF8')),'hex')));
CREATE FUNCTION fwios_chart_internal.e839_immutable_action() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
 IF ROW(NEW.event_key,NEW.workspace_id,NEW.is_test,NEW.fence_token,
        NEW.expected_workspace_version,NEW.chart_index,NEW.agent_id,
        NEW.payload_sha256,NEW.action_encoding,NEW.action_bytes)
    IS DISTINCT FROM
    ROW(OLD.event_key,OLD.workspace_id,OLD.is_test,OLD.fence_token,
        OLD.expected_workspace_version,OLD.chart_index,OLD.agent_id,
        OLD.payload_sha256,OLD.action_encoding,OLD.action_bytes)
 THEN RAISE EXCEPTION 'E836_IMMUTABLE_ACTION'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER e839_immutable_action BEFORE UPDATE ON fwios_chart_internal.drawing_journal
 FOR EACH ROW WHEN (NOT OLD.is_test) EXECUTE FUNCTION fwios_chart_internal.e839_immutable_action();
GRANT SELECT ON fwios_chart_internal.drawing_journal,fwios_chart_internal.workspace_lease TO fwios_chart_api_owner;
GRANT INSERT(event_key,workspace_id,is_test,status,fence_token,expected_workspace_version,lease_expires_at,chart_index,agent_id,payload_sha256,action_encoding,action_bytes),
 UPDATE(status,dispatched_at,incident_reason,updated_at) ON fwios_chart_internal.drawing_journal TO fwios_chart_api_owner;
GRANT UPDATE(fence_counter,active_event_key,lease_state,lease_expires_at,updated_at) ON fwios_chart_internal.workspace_lease TO fwios_chart_api_owner;
CREATE POLICY e839_owner_read ON fwios_chart_internal.drawing_journal FOR SELECT TO fwios_chart_api_owner USING (workspace_id='Bff6ymmQ' AND NOT is_test);
CREATE POLICY e839_owner_insert ON fwios_chart_internal.drawing_journal FOR INSERT TO fwios_chart_api_owner WITH CHECK (workspace_id='Bff6ymmQ' AND NOT is_test);
CREATE POLICY e839_owner_update ON fwios_chart_internal.drawing_journal FOR UPDATE TO fwios_chart_api_owner USING (workspace_id='Bff6ymmQ' AND NOT is_test) WITH CHECK (workspace_id='Bff6ymmQ' AND NOT is_test);
CREATE POLICY e839_lease_read ON fwios_chart_internal.workspace_lease FOR SELECT TO fwios_chart_api_owner USING (workspace_id='Bff6ymmQ' AND NOT is_test);
CREATE POLICY e839_lease_update ON fwios_chart_internal.workspace_lease FOR UPDATE TO fwios_chart_api_owner USING (workspace_id='Bff6ymmQ' AND NOT is_test) WITH CHECK (workspace_id='Bff6ymmQ' AND NOT is_test);
CREATE FUNCTION fwios_chart_internal.e839_read_status() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT COALESCE((
 SELECT jsonb_build_object('workspace_id','Bff6ymmQ',
  'status',CASE WHEN l.lease_state='IDLE' AND l.active_event_key IS NULL AND j.n=0
                THEN 'CLEAR' ELSE 'REVIEW_REQUIRED' END,
  'unresolved_count',j.n,'lease_state',l.lease_state,'active_event_key',l.active_event_key)
 FROM fwios_chart_internal.workspace_lease l CROSS JOIN (
   SELECT count(*) n FROM fwios_chart_internal.drawing_journal WHERE workspace_id='Bff6ymmQ'
     AND NOT is_test AND status IN ('PENDING','ADD_DISPATCHED','UNKNOWN','CONFLICT')
 ) j WHERE l.workspace_id='Bff6ymmQ' AND NOT l.is_test
 ),jsonb_build_object('status','UNVERIFIED'));
$$;
CREATE FUNCTION fwios_chart_internal.e839_transition(
 op text,k text,raw_action text,expected bigint,fence bigint DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
 l fwios_chart_internal.workspace_lease%ROWTYPE;
 j fwios_chart_internal.drawing_journal%ROWTYPE;
 a jsonb; h text; tf text; ev text; side text; kind text; pane smallint;
 t bigint; anchor jsonb; expires timestamptz; out_status text; color text;
BEGIN
 -- Only the separately provisioned native login may dispatch; still NOLOGIN.
 IF current_user <> 'fwios_chart_api_owner' OR session_user <> 'fwios_chart_writer'
 THEN RETURN jsonb_build_object('status','BLOCKED','reason','PRIVATE_WRITER_ROLE_REQUIRED'); END IF;
 IF op IS NULL OR op NOT IN ('RESERVE','HOLD','DISPATCH','ABORT','UNKNOWN') THEN
   RETURN jsonb_build_object('status','BLOCKED','reason','OP_NOT_RELEASED'); END IF;
 IF k IS NULL OR k !~ '^Bff6ymmQ[|]BYBIT_SPOT[|]BTCUSDT[|](4H|1D)[|](4H|1D):[HL]:[0-9]{13}:BREAK$'
    OR expected IS NULL OR expected<1 OR raw_action IS NULL
    OR octet_length(raw_action) NOT BETWEEN 2 AND 16384
    OR NOT (raw_action IS JSON OBJECT WITH UNIQUE KEYS)
 THEN RETURN jsonb_build_object('status','BLOCKED','reason','BAD_INPUT'); END IF;
 tf:=split_part(k,'|',4); ev:=split_part(k,'|',5); side:=split_part(ev,':',2);
 IF tf<>split_part(ev,':',1) THEN RETURN jsonb_build_object('status','BLOCKED','reason','BAD_TIMEFRAME'); END IF;
 pane:=CASE WHEN tf='4H' THEN 0 ELSE 1 END;
 BEGIN
   a:=raw_action::jsonb;
   IF NOT (a ?& ARRAY['event_key','agent_id','chartIndex','tool','text','anchors','style','engine_sha','analysis_id','closed_at_ms'])
      OR (SELECT count(*) FROM jsonb_object_keys(a))<>10
      OR a->>'event_key' IS DISTINCT FROM k
      OR jsonb_typeof(a->'agent_id') IS DISTINCT FROM 'string'
      OR COALESCE(a->>'agent_id','') !~ '^[A-Za-z0-9_.:@-]{8,128}$'
      OR a->'chartIndex' IS DISTINCT FROM to_jsonb(pane)
      OR a->>'tool' IS DISTINCT FROM 'HorizontalLine'
      OR COALESCE(a->>'engine_sha','') !~ '^[0-9a-f]{40}$'
      OR COALESCE(a->>'analysis_id','') !~ '^ta-analysis-sha256-v1:[0-9a-f]{64}$'
      OR jsonb_typeof(a->'closed_at_ms') IS DISTINCT FROM 'number'
      OR COALESCE(a->>'closed_at_ms','') !~ '^[0-9]{13}$'
      OR jsonb_typeof(a->'anchors') IS DISTINCT FROM 'array'
      OR jsonb_typeof(a->'style') IS DISTINCT FROM 'object'
   THEN RETURN jsonb_build_object('status','BLOCKED','reason','BAD_ACTION'); END IF;
   kind:=split_part(a->>'text',' ',2);
   IF kind IS NULL OR kind NOT IN ('BOS','CHOCH') OR a->>'text' IS DISTINCT FROM ('FWIOS '||kind||' '||tf||' '||ev)
     OR jsonb_array_length(a->'anchors')<>1 THEN
     RETURN jsonb_build_object('status','BLOCKED','reason','BAD_LABEL_OR_ANCHORS'); END IF;
   t:=(a->>'closed_at_ms')::bigint;
   IF t<=split_part(ev,':',3)::bigint OR t%(CASE WHEN tf='4H' THEN 14400000 ELSE 86400000 END)<>0
     THEN RETURN jsonb_build_object('status','BLOCKED','reason','BAD_CLOSE'); END IF;
   anchor:=a->'anchors'->0;
   color:=CASE WHEN kind='CHOCH' THEN '#E49A34' WHEN side='H' THEN '#2EAB64' ELSE '#D95763' END;
   IF jsonb_typeof(anchor) IS DISTINCT FROM 'object' OR (SELECT count(*) FROM jsonb_object_keys(anchor))<>3
      OR anchor->>'role' IS DISTINCT FROM 'point' OR anchor->'time' IS DISTINCT FROM a->'closed_at_ms'
      OR jsonb_typeof(anchor->'price') IS DISTINCT FROM 'number' OR (anchor->>'price')::numeric<=0
      OR a->'style' IS DISTINCT FROM jsonb_build_object('color',color,'lineWidth',2,'lineStyle',CASE WHEN kind='CHOCH' THEN 'dashed' ELSE 'solid' END)
   THEN RETURN jsonb_build_object('status','BLOCKED','reason','BAD_ANCHOR_STYLE'); END IF;
 EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range OR invalid_parameter_value
 THEN RETURN jsonb_build_object('status','BLOCKED','reason','BAD_ACTION_ENCODING'); END;
 -- Hash exact UTF-8 action bytes, not JSONB serialization. Source/engine and
 -- effective provider identity are externally verified in the trusted writer;
 -- this database function validates only format, immutable bytes and fencing.
 h:=encode(sha256(convert_to(raw_action,'UTF8')),'hex');
 SELECT * INTO l FROM fwios_chart_internal.workspace_lease WHERE workspace_id='Bff6ymmQ' AND NOT is_test FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','BLOCKED','reason','LEASE_NOT_INITIALIZED'); END IF;
 SELECT * INTO j FROM fwios_chart_internal.drawing_journal WHERE event_key=k AND NOT is_test FOR UPDATE;
 IF op='RESERVE' THEN
   IF t>floor(extract(epoch from clock_timestamp())*1000)::bigint OR
      t<floor(extract(epoch from clock_timestamp())*1000)::bigint-(CASE WHEN tf='4H' THEN 14400000 ELSE 86400000 END)-600000
     THEN RETURN jsonb_build_object('status','BLOCKED','reason','STALE_OR_FUTURE_CLOSE'); END IF;
   IF j.event_key IS NOT NULL THEN
     IF j.action_bytes IS DISTINCT FROM raw_action OR j.expected_workspace_version IS DISTINCT FROM expected
       THEN RETURN jsonb_build_object('status','STOP_FOR_REVIEW','reason','INTENT_CHANGED'); END IF;
     RETURN jsonb_build_object('status',CASE WHEN j.status='COMMITTED' THEN 'DUPLICATE_NOOP' ELSE 'STOP_FOR_REVIEW' END);
   END IF;
   IF fence IS NOT NULL OR l.lease_state<>'IDLE' OR l.active_event_key IS NOT NULL OR
     l.fence_counter>=9223372036854775806 OR EXISTS(SELECT 1 FROM fwios_chart_internal.drawing_journal
       WHERE workspace_id='Bff6ymmQ' AND NOT is_test AND status IN ('PENDING','ADD_DISPATCHED','UNKNOWN','CONFLICT'))
     THEN RETURN jsonb_build_object('status','STOP_FOR_REVIEW','reason','WORKSPACE_BUSY'); END IF;
   fence:=l.fence_counter+1; expires:=clock_timestamp()+interval '120 seconds';
   UPDATE fwios_chart_internal.workspace_lease SET fence_counter=fence,active_event_key=k,lease_state='PENDING',
      lease_expires_at=expires,updated_at=clock_timestamp() WHERE workspace_id='Bff6ymmQ' AND NOT is_test;
   INSERT INTO fwios_chart_internal.drawing_journal(event_key,workspace_id,is_test,status,fence_token,
     expected_workspace_version,lease_expires_at,chart_index,agent_id,payload_sha256,action_encoding,action_bytes)
   VALUES(k,'Bff6ymmQ',false,'PENDING',fence,expected,expires,pane,a->>'agent_id',h,'E836_UTF8_ACTION_V1',raw_action);
   out_status:='PENDING';
 ELSE
   IF fence IS NULL OR j.event_key IS NULL OR j.fence_token IS DISTINCT FROM fence
     OR l.fence_counter IS DISTINCT FROM fence OR l.active_event_key IS DISTINCT FROM k
     OR j.status IS DISTINCT FROM l.lease_state OR j.action_bytes IS DISTINCT FROM raw_action
     OR j.payload_sha256 IS DISTINCT FROM h OR j.expected_workspace_version IS DISTINCT FROM expected
     THEN RETURN jsonb_build_object('status','STOP_FOR_REVIEW','reason','STALE_FENCE_OR_INTENT'); END IF;
   expires:=l.lease_expires_at;
   IF op IN ('HOLD','DISPATCH','ABORT') AND (j.status<>'PENDING' OR j.dispatched_at IS NOT NULL)
     THEN RETURN jsonb_build_object('status','BLOCKED','reason','NOT_PRE_DISPATCH'); END IF;
   IF op='UNKNOWN' AND (j.status<>'ADD_DISPATCHED' OR j.dispatched_at IS NULL)
     THEN RETURN jsonb_build_object('status','BLOCKED','reason','NOT_DISPATCHED'); END IF;
   IF op='HOLD' THEN
     UPDATE fwios_chart_internal.drawing_journal SET incident_reason='HELD_NO_PROVIDER_CALL',updated_at=clock_timestamp() WHERE event_key=k AND NOT is_test;
     out_status:='PENDING';
   ELSIF op='DISPATCH' THEN
     IF j.incident_reason IS NOT NULL OR expires IS NULL OR expires<=clock_timestamp()+interval '15 seconds'
       THEN RETURN jsonb_build_object('status','STOP_FOR_REVIEW','reason','HELD_OR_SHORT_LEASE'); END IF;
     UPDATE fwios_chart_internal.drawing_journal SET status='ADD_DISPATCHED',dispatched_at=clock_timestamp(),updated_at=clock_timestamp() WHERE event_key=k AND NOT is_test;
     UPDATE fwios_chart_internal.workspace_lease SET lease_state='ADD_DISPATCHED',updated_at=clock_timestamp() WHERE workspace_id='Bff6ymmQ' AND NOT is_test;
     out_status:='ADD_DISPATCHED';
   ELSIF op='UNKNOWN' THEN
     UPDATE fwios_chart_internal.drawing_journal SET status='UNKNOWN',incident_reason='PROVIDER_OUTCOME_UNCERTAIN',updated_at=clock_timestamp() WHERE event_key=k AND NOT is_test;
     UPDATE fwios_chart_internal.workspace_lease SET lease_state='UNKNOWN',updated_at=clock_timestamp() WHERE workspace_id='Bff6ymmQ' AND NOT is_test;
     out_status:='UNKNOWN';
   ELSIF op='ABORT' THEN
     UPDATE fwios_chart_internal.drawing_journal SET status='ABORTED',incident_reason='NO_DISPATCH',updated_at=clock_timestamp() WHERE event_key=k AND NOT is_test;
     UPDATE fwios_chart_internal.workspace_lease SET lease_state='IDLE',active_event_key=NULL,lease_expires_at=NULL,updated_at=clock_timestamp() WHERE workspace_id='Bff6ymmQ' AND NOT is_test;
     out_status:='ABORTED';
   END IF;
 END IF;
 RETURN jsonb_build_object('status',out_status,'workspace_id','Bff6ymmQ','event_key',k,'hash',h,
    'fence',fence::text,'lease_until_ms',floor(extract(epoch from expires)*1000)::bigint);
END $$;
-- No COMMIT until actual provider receipt integration. Native caller NOLOGIN.
REVOKE ALL ON FUNCTION fwios_chart_internal.e839_immutable_action(),fwios_chart_internal.e839_read_status(),
 fwios_chart_internal.e839_transition(text,text,text,bigint,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION fwios_chart_internal.e839_read_status() TO postgres,fwios_chart_writer;
GRANT EXECUTE ON FUNCTION fwios_chart_internal.e839_transition(text,text,text,bigint,bigint) TO fwios_chart_writer;
ALTER FUNCTION fwios_chart_internal.e839_read_status() OWNER TO fwios_chart_api_owner;
ALTER FUNCTION fwios_chart_internal.e839_transition(text,text,text,bigint,bigint) OWNER TO fwios_chart_api_owner;
REVOKE CREATE ON SCHEMA fwios_chart_internal FROM fwios_chart_api_owner;
-- Role cannot authenticate or bypass the private entrypoints.
COMMIT;
