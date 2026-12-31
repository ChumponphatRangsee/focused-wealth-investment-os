-- READ-ONLY reporting reference. Not a migration, worker, or broker FX.
-- Caller MUST validate an independently supported timezone-aware execution
-- timestamp and bind it as $1; date-only/ambiguous evidence stays FX_PENDING.
-- A seven-calendar-day maximum age is a proposed COPY-only policy.
-- Canonical A:V (including native currency and FX) must not be modified.
WITH execution AS (
  SELECT $1::timestamptz AS execution_at
), candidates AS (
  SELECT e.execution_at, o.observation_id, o.observation_value, o.session_date,
         o.observed_at, o.created_at, o.provider,
         dense_rank() OVER (ORDER BY o.session_date DESC NULLS LAST,
                                    o.observed_at DESC NULLS LAST) AS priority
  FROM execution e
  LEFT JOIN (
    fwios.market_observations o
    JOIN fwios.instruments i ON i.instrument_id = o.instrument_id
      AND i.asset_class = 'FX' AND i.instrument_type = 'CURRENCY_PAIR'
      AND i.primary_venue = 'FRANKFURTER'
  ) ON e.execution_at IS NOT NULL
    AND o.fx_base_currency = 'USD' AND o.fx_quote_currency = 'THB'
    AND o.value_currency = 'THB' AND o.observation_type = 'FX'
    AND o.provider = 'FRANKFURTER_FX' AND o.provenance_status = 'PASS'
    AND o.observation_value > 0
    AND o.observed_at <= e.execution_at AND o.created_at <= e.execution_at
    AND o.session_date <= (e.execution_at AT TIME ZONE 'Asia/Bangkok')::date
    AND o.session_date >= (e.execution_at AT TIME ZONE 'Asia/Bangkok')::date - 7
)
SELECT execution_at, count(observation_id) AS candidate_count,
       CASE WHEN count(observation_id) = 1 THEN 'FX_REFERENCE_READY'
            WHEN count(observation_id) = 0 THEN 'FX_PENDING'
            ELSE 'STOP_FOR_REVIEW' END AS status,
       CASE WHEN count(observation_id) = 1 THEN max(observation_value) END AS usdthb,
       CASE WHEN count(observation_id) = 1 THEN max(session_date) END AS reference_date,
       CASE WHEN count(observation_id) = 1 THEN max(observed_at) END AS observed_at,
       CASE WHEN count(observation_id) = 1 THEN max(created_at) END AS ingested_at,
       CASE WHEN count(observation_id) = 1 THEN max(observation_id::text) END AS observation_id,
       CASE WHEN count(observation_id) = 1 THEN max(provider) END AS provider
FROM candidates
WHERE priority = 1
GROUP BY execution_at;
