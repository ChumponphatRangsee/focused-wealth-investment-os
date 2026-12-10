-- Durable COMMIT foundation: separate native verifier, still NOLOGIN.
-- Does not establish provider attestation, enable login or authorize ADD.
-- The verifier must independently authenticate the provider and validate
-- actual ACK/readback before this private API can ever be released.
BEGIN;
SET LOCAL lock_timeout='3s';
LOCK TABLE fwios_chart_internal.workspace_lease, fwios_chart_internal.drawing_journal IN SHARE ROW EXCLUSIVE MODE;
DO $guard$
BEGIN
 IF current_database()<>'postgres' OR current_user<>'postgres'
    OR to_regprocedure('fwios_chart_internal.e839_read_status()') IS NULL
    OR to_regprocedure('fwios_chart_internal.e839_transition(text,text,text,bigint,bigint)') IS NULL
    OR EXISTS(SELECT 1 FROM pg_roles WHERE rolname='fwios_chart_receipt_verifier')
    OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='fwios_chart_writer' AND NOT rolcanlogin)
    OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='fwios_chart_api_owner' AND NOT rolcanlogin AND NOT rolbypassrls)
    OR EXISTS(SELECT 1 FROM fwios_chart_internal.drawing_journal WHERE NOT is_test)
    OR (SELECT count(*) FROM fwios_chart_internal.workspace_lease WHERE NOT is_test)<>1
    OR NOT EXISTS(SELECT 1 FROM fwios_chart_internal.workspace_lease WHERE workspace_id='Bff6ymmQ' AND NOT is_test AND lease_state='IDLE' AND fence_counter=0 AND active_event_key IS NULL AND lease_expires_at IS NULL)
 THEN RAISE EXCEPTION 'COMMIT_BASELINE_CHANGED'; END IF;
END $guard$;
CREATE ROLE fwios_chart_receipt_verifier NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT USAGE ON SCHEMA fwios_chart_internal TO fwios_chart_receipt_verifier;
ALTER TABLE fwios_chart_internal.drawing_journal
 ADD COLUMN receipt_bytes text,
 ADD COLUMN receipt_sha256 text,
 ADD COLUMN receipt_recorded_at timestamptz,
 ADD CONSTRAINT e841_receipt_integrity CHECK (is_test OR (
   (status='COMMITTED' AND receipt_bytes IS NOT NULL AND receipt_sha256 IS NOT NULL
    AND receipt_recorded_at IS NOT NULL AND octet_length(receipt_bytes) BETWEEN 2 AND 32768
    AND receipt_sha256=encode(sha256(convert_to(receipt_bytes,'UTF8')),'hex'))
   OR (status<>'COMMITTED' AND receipt_bytes IS NULL AND receipt_sha256 IS NULL AND receipt_recorded_at IS NULL)
 ));
CREATE UNIQUE INDEX e841_unique_real_drawing_id ON fwios_chart_internal.drawing_journal(workspace_id,drawing_id)
 WHERE NOT is_test AND status='COMMITTED';
CREATE FUNCTION fwios_chart_internal.e841_receipt_immutable() RETURNS trigger
 LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
 IF OLD.status='COMMITTED' AND NEW IS DISTINCT FROM OLD THEN
   RAISE EXCEPTION 'COMMITTED_JOURNAL_IMMUTABLE';
 END IF;
 IF NEW.status='COMMITTED' AND OLD.status<>'COMMITTED'
    AND (OLD.status<>'ADD_DISPATCHED' OR current_user<>'fwios_chart_api_owner'
         OR session_user<>'fwios_chart_receipt_verifier') THEN
   RAISE EXCEPTION 'INDEPENDENT_RECEIPT_VERIFIER_REQUIRED';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER e841_receipt_immutable BEFORE UPDATE ON fwios_chart_internal.drawing_journal
 FOR EACH ROW WHEN (NOT OLD.is_test) EXECUTE FUNCTION fwios_chart_internal.e841_receipt_immutable();
GRANT UPDATE(drawing_id,confirmed_workspace_version,receipt_bytes,receipt_sha256,receipt_recorded_at)
 ON fwios_chart_internal.drawing_journal TO fwios_chart_api_owner;
-- Existing restricted owner is subject to forced workspace-scoped RLS.
GRANT CREATE ON SCHEMA fwios_chart_internal TO fwios_chart_api_owner;
CREATE FUNCTION fwios_chart_internal.e841_commit_observed_receipt(k text,f bigint,raw_receipt text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
 l fwios_chart_internal.workspace_lease%ROWTYPE;
 j fwios_chart_internal.drawing_journal%ROWTYPE;
 a jsonb; r jsonb; v bigint; observed bigint; now_ms bigint; hash text;
BEGIN
 -- This is the trusted native verifier boundary, not a claim that SQL
 -- itself can authenticate OpenMarket. No verifier login is provisioned.
 IF current_user<>'fwios_chart_api_owner' OR session_user<>'fwios_chart_receipt_verifier'
 THEN RETURN jsonb_build_object('status','BLOCKED','reason','INDEPENDENT_RECEIPT_VERIFIER_REQUIRED'); END IF;
 IF k IS NULL OR k !~ '^Bff6ymmQ[|]BYBIT_SPOT[|]BTCUSDT[|](4H|1D)[|](4H|1D):[HL]:[0-9]{13}:BREAK$'
    OR f IS NULL OR f<=0 OR raw_receipt IS NULL OR octet_length(raw_receipt) NOT BETWEEN 2 AND 32768
    OR NOT (raw_receipt IS JSON OBJECT WITH UNIQUE KEYS)
 THEN RETURN jsonb_build_object('status','BLOCKED','reason','RECEIPT_INPUT_INVALID'); END IF;
 r:=raw_receipt::jsonb;
 IF NOT (r ?& ARRAY['kind','workspace_id','event_key','action_sha256','fence','credential_id','agent_id',
    'drawing_id','expected_version','acknowledged_version','observed_version','chart_index','tool','text',
    'anchors','style','author_kind','observed_at_ms'])
    OR (SELECT count(*) FROM jsonb_object_keys(r))<>18
    OR r->>'kind' IS DISTINCT FROM 'OPENMARKET_AUTHENTICATED_ACK_READBACK_V1'
    OR r->>'workspace_id' IS DISTINCT FROM 'Bff6ymmQ'
    OR r->>'event_key' IS DISTINCT FROM k
    OR r->'fence' IS DISTINCT FROM to_jsonb(f::text)
    OR COALESCE(r->>'credential_id','') !~ '^[A-Za-z0-9_.:@-]{8,128}$'
    OR jsonb_typeof(r->'credential_id') IS DISTINCT FROM 'string'
    OR COALESCE(r->>'drawing_id','') !~ '^[A-Za-z0-9_-]{8,128}$'
    OR jsonb_typeof(r->'drawing_id') IS DISTINCT FROM 'string'
    OR COALESCE(r->>'author_kind','') NOT IN ('self','peer')
    OR jsonb_typeof(r->'acknowledged_version') IS DISTINCT FROM 'number'
    OR COALESCE(r->>'acknowledged_version','') !~ '^[1-9][0-9]{0,15}$'
    OR r->'observed_version' IS DISTINCT FROM r->'acknowledged_version'
    OR jsonb_typeof(r->'observed_at_ms') IS DISTINCT FROM 'number'
    OR COALESCE(r->>'observed_at_ms','') !~ '^[0-9]{13}$'
 THEN RETURN jsonb_build_object('status','BLOCKED','reason','RECEIPT_SHAPE_INVALID'); END IF;
 v:=(r->>'acknowledged_version')::bigint; observed:=(r->>'observed_at_ms')::bigint;
 hash:=encode(sha256(convert_to(raw_receipt,'UTF8')),'hex');
 SELECT * INTO l FROM fwios_chart_internal.workspace_lease WHERE workspace_id='Bff6ymmQ' AND NOT is_test FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','STOP_FOR_REVIEW','reason','LEASE_MISSING'); END IF;
 SELECT * INTO j FROM fwios_chart_internal.drawing_journal WHERE event_key=k AND NOT is_test FOR UPDATE;
 IF NOT FOUND OR j.workspace_id IS DISTINCT FROM 'Bff6ymmQ' OR j.fence_token IS DISTINCT FROM f
    OR j.action_bytes IS NULL OR j.action_encoding IS DISTINCT FROM 'E836_UTF8_ACTION_V1'
    OR j.payload_sha256 IS DISTINCT FROM encode(sha256(convert_to(j.action_bytes,'UTF8')),'hex')
 THEN RETURN jsonb_build_object('status','STOP_FOR_REVIEW','reason','JOURNAL_INTENT_MISSING_OR_CHANGED'); END IF;
 a:=j.action_bytes::jsonb;
 IF r->>'action_sha256' IS DISTINCT FROM j.payload_sha256
    OR r->>'agent_id' IS DISTINCT FROM j.agent_id
    OR r->'expected_version' IS DISTINCT FROM to_jsonb(j.expected_workspace_version)
    OR v<=j.expected_workspace_version OR v>9007199254740991
    OR r->'chart_index' IS DISTINCT FROM a->'chartIndex'
    OR r->'tool' IS DISTINCT FROM a->'tool'
    OR r->'text' IS DISTINCT FROM a->'text'
    OR r->'anchors' IS DISTINCT FROM a->'anchors'
    OR r->'style' IS DISTINCT FROM a->'style'
 THEN RETURN jsonb_build_object('status','STOP_FOR_REVIEW','reason','RECEIPT_INTENT_MISMATCH'); END IF;
 IF j.status='COMMITTED' THEN
   IF j.receipt_bytes IS NOT DISTINCT FROM raw_receipt AND j.receipt_sha256 IS NOT DISTINCT FROM hash
    THEN RETURN jsonb_build_object('status','DUPLICATE_NOOP','event_key',k,'drawing_id',j.drawing_id,'receipt_sha256',hash); END IF;
   RETURN jsonb_build_object('status','STOP_FOR_REVIEW','reason','COMMITTED_RECEIPT_DIFFERS');
 END IF;
 now_ms:=floor(extract(epoch from clock_timestamp())*1000)::bigint;
 IF j.status IS DISTINCT FROM 'ADD_DISPATCHED' OR l.lease_state IS DISTINCT FROM 'ADD_DISPATCHED'
    OR l.active_event_key IS DISTINCT FROM k OR l.fence_counter IS DISTINCT FROM f
    OR j.dispatched_at IS NULL OR l.lease_expires_at IS NULL
    OR j.lease_expires_at IS DISTINCT FROM l.lease_expires_at
    OR l.lease_expires_at<=clock_timestamp()
    OR observed<floor(extract(epoch from j.dispatched_at)*1000)::bigint
    OR observed>now_ms OR observed<now_ms-30000
 THEN RETURN jsonb_build_object('status','STOP_FOR_REVIEW','reason','DISPATCH_OR_RECEIPT_STALE'); END IF;
 IF EXISTS(SELECT 1 FROM fwios_chart_internal.drawing_journal WHERE workspace_id='Bff6ymmQ' AND NOT is_test AND status='COMMITTED' AND drawing_id=r->>'drawing_id')
 THEN RETURN jsonb_build_object('status','STOP_FOR_REVIEW','reason','DRAWING_ID_ALREADY_COMMITTED'); END IF;
 UPDATE fwios_chart_internal.drawing_journal SET status='COMMITTED',drawing_id=r->>'drawing_id',
   confirmed_workspace_version=v,receipt_bytes=raw_receipt,receipt_sha256=hash,
   receipt_recorded_at=clock_timestamp(),updated_at=clock_timestamp()
 WHERE event_key=k AND NOT is_test;
 UPDATE fwios_chart_internal.workspace_lease SET lease_state='IDLE',active_event_key=NULL,
   lease_expires_at=NULL,updated_at=clock_timestamp() WHERE workspace_id='Bff6ymmQ' AND NOT is_test;
 RETURN jsonb_build_object('status','COMMITTED','workspace_id','Bff6ymmQ','event_key',k,
   'fence',f::text,'drawing_id',r->>'drawing_id','confirmed_workspace_version',v,'receipt_sha256',hash);
END $$;
REVOKE ALL ON FUNCTION fwios_chart_internal.e841_receipt_immutable(),
 fwios_chart_internal.e841_commit_observed_receipt(text,bigint,text)
 FROM PUBLIC,anon,authenticated,service_role,fwios_chart_writer;
ALTER FUNCTION fwios_chart_internal.e841_commit_observed_receipt(text,bigint,text) OWNER TO fwios_chart_api_owner;
GRANT EXECUTE ON FUNCTION fwios_chart_internal.e841_commit_observed_receipt(text,bigint,text)
 TO fwios_chart_receipt_verifier;
REVOKE CREATE ON SCHEMA fwios_chart_internal FROM fwios_chart_api_owner;
-- NOLOGIN role and absence of independent verifier credentials remain deliberate.
COMMIT;
