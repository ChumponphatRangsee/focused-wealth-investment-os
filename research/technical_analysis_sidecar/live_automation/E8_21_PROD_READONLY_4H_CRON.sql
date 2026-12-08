-- FWIOS E8.21 — operator-approved recurring PRODUCTION READ-ONLY monitor.
-- BTCUSDT BYBIT_SPOT 4H close at 00/04/08/12/16/20 UTC; +7 min buffer.
-- UTC cron.timezone observed GMT; Asia/Bangkok +07 means:
-- 07:07 / 11:07 / 15:07 / 19:07 / 23:07 / 03:07 local time.
-- This creates only ONE pg_cron schedule; NO chart writer, trading,
-- new SQL functions, schema/tables, triggers, prices or portfolio changes.
-- The existing E8.20 Runner already fail-closes on missing credentials.
-- Never inline or materialize the Vault token in cron.job.command.
DO $e821$
DECLARE
  v_id bigint;
BEGIN
  IF current_setting('cron.timezone',true) NOT IN ('GMT','UTC','Etc/UTC') THEN
    RAISE EXCEPTION 'E821_STOP_CRON_TIMEZONE_UNVERIFIED';
  END IF;
  IF current_user <> 'postgres' THEN
    RAISE EXCEPTION 'E821_STOP_OPERATOR_NOT_POSTGRES';
  END IF;
  IF (SELECT count(*) FROM cron.job
      WHERE jobname = 'fwios-e821-btc-4h-closed-readonly') <> 0 THEN
    RAISE EXCEPTION 'E821_STOP_ALREADY_SCHEDULED';
  END IF;
  IF (SELECT count(*) FROM cron.job
      WHERE jobname ~* '(e820|e821|openmarket|chart|drawing|bos|choch)') <> 0 THEN
    RAISE EXCEPTION 'E821_STOP_OTHER_CHART_SCHEDULER_DETECTED';
  END IF;
  IF (SELECT count(*) FROM vault.secrets
      WHERE name='fwios_e820_runner_token') <> 1 THEN
    RAISE EXCEPTION 'E821_STOP_RUNNER_TOKEN_MISSING';
  END IF;
  IF (SELECT count(*) FROM vault.secrets
      WHERE name='fwios_e820_gateway_legacy_anon_jwt') <> 1 THEN
    RAISE EXCEPTION 'E821_STOP_GATEWAY_JWT_MISSING';
  END IF;
  IF (SELECT count(*) FROM fwios_chart_internal.drawing_journal
      WHERE workspace_id='Bff6ymmQ') <> 0
     OR (SELECT count(*) FROM fwios_chart_internal.workspace_lease
      WHERE workspace_id='Bff6ymmQ') <> 0 THEN
    RAISE EXCEPTION 'E821_STOP_LIVE_CHART_JOURNAL_OR_LEASE_CHANGED';
  END IF;
  IF NOT EXISTS(
    SELECT 1 FROM net._http_response
    WHERE id=12211 AND status_code=200 AND
      content::jsonb->>'status'='READONLY_LIVE_HTTP_VERIFIED'
      AND content::jsonb->>'upstream_status'='NOOP'
      AND content::jsonb->>'chart_mutation'='false'
      AND content::jsonb->>'writer_enabled'='false'
      AND content::jsonb->>'auto_trade'='false'
  ) THEN
    RAISE EXCEPTION 'E821_STOP_PRIOR_AUTHENTICATED_READ_ONLY_EVIDENCE_MISSING';
  END IF;

  SELECT cron.schedule(
    'fwios-e821-btc-4h-closed-readonly',
    '7 0,4,8,12,16,20 * * *',
    $pgnet$
      SELECT net.http_post(
        url := 'https://ysjbmeukwbfnxnwqchuq.supabase.co/functions/v1/fwios-e820-live-readonly-once',
        body := '{"mode":"LIVE_READONLY_ONCE"}'::jsonb,
        headers := jsonb_build_object(
          'content-type','application/json',
          'x-fwios-e820-runner-token',
          (SELECT decrypted_secret FROM vault.decrypted_secrets
           WHERE name='fwios_e820_runner_token')
        ),
        timeout_milliseconds := 60000
      ) AS one_shot_request_id;
    $pgnet$
  ) INTO v_id;
  IF v_id IS NULL OR v_id <= 0 THEN
    RAISE EXCEPTION 'E821_STOP_CRON_SCHEDULE_UNVERIFIED';
  END IF;
END
$e821$;
