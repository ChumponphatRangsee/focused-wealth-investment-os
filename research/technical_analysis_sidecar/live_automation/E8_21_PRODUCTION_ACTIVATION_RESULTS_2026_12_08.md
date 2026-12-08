# E8.21 — Actual Production READ-ONLY BTC 4H Post-close Schedule Activation

**Date:** 2026-12-08 (Asia/Bangkok)  
**Result:** `READONLY_SCHEDULE_INSTALLED_AND_VERIFIED`; `FIRST_SCHEDULED_HTTP_NOT_YET_OBSERVED`

## Authority and scope

The user approved proceeding after E8.20's proven actual Cloud authenticated one-shot returned HTTP 200 `READONLY_LIVE_HTTP_VERIFIED / NOOP` (Supabase `net._http_response.id=12211`). Authorization covers only **recurring read-only inspection after each 4H bar closes**. This does not release live OpenMarket ADD/UPDATE/REMOVE, Automated Chart Writer, broker orders, strategy execution, Capital Lineage writes, or Shadow Automation.

## GitHub code and release gates

- GitHub PR [#198](https://github.com/ChumponphatRangsee/focused-wealth-investment-os/pull/198), merged into main at `a335197044c88be46b06cdf35a36185f2a4f5468`, CI **5/5 PASS**.
- Source `research/technical_analysis_sidecar/live_automation/E8_21_PROD_READONLY_4H_CRON.sql`, pinned GitHub blob `fcb3038f978ec06e4fc33da26168de36483f4a74`, was applied **once** via Supabase `execute_sql` as a guarded operator-approved `DO`/ `cron.schedule` transaction. Source kept out of `supabase/migrations` because that folder is protected for Price Service only.
- Preflight required Postgres operator, `cron.timezone = GMT`, exactly six unrelated existing jobs, **no existing chart/E8.20/E8.21 Cron**, one Vault Runner token, one separate Vault legacy gateway JWT, live workspace Journal/Lease zero, E8.20 v3 ACTIVE bundle hash `7d645345ebaf509cf87fb8410fde9e485af008430671e82028ddbcf3ea912d85`, E8.19 v1 ACTIVE verify_jwt=true, real NOOP receipt #12211 with writer/trade flags false, saved OpenMarket `Bff6ymmQ` v40 and original two drawings.
- The command is fixed to `net.http_post` on the existing E8.20 Runner, body `{"mode":"LIVE_READONLY_ONCE"}`, dynamically acquiring only `fwios_e820_runner_token` from Vault **at run time**. No literal token or JWT is stored in `cron.job.command`. E8.20 itself only calls protected E8.19 read-only. The job creates **no new database table, function, trigger, schema, Edge deployment or price/portfolio transaction**.

## Exact Production readback after the write

```text
cron.job.jobid:                 21
cron.job.jobname:               fwios-e821-btc-4h-closed-readonly
cron.job.schedule:              7 0,4,8,12,16,20 * * *
cron.job.active:                true
cron.job.username:              postgres
command pins E8.20:            true
command requires one-shot:      true
command uses Vault at runtime:  true
command contains net.http_post: true
command contains writer/order:  false
count of E8.21 jobs:            1
total cron jobs:                7 (six pre-existing + one read-only)
existing jobs 15–20 changed:    no
OpenMarket workspace version:   40
live workspace Journal rows:    0
live workspace Lease rows:      0
first automated cron runs:      0 (at initial verification)
```

**UTC run times:** 00:07, 04:07, 08:07, 12:07, 16:07, 20:07 daily.  
**Asia/Bangkok run times:** 07:07, 11:07, 15:07, 19:07, 23:07, 03:07 daily (chronological ascending in local time: 03:07, 07:07, 11:07, 15:07, 19:07, 23:07).

The seven-minute delay is operational buffering for Bybit/Sidecar last-closed candle availability. E8.19 retains its own strict checks and reports NOOP/READY_BUT_WRITER_DISABLED/BLOCKED. The 1D pane is reviewed as part of the same invocation; no additional daily Cron is installed.

## What is and is not verified

- **Verified:** the single recurring Cron entry was created, is active, has exact schedule, points to E8.20 with Vault-sourced token and no exposed credential literals. Existing six job configurations, live drawing journal/lease and chart snapshot are unchanged.
- **Verified previously:** the same E8.20 Vault-token-to-E8.19 Cloud chain achieved real HTTP 200 at #12211, status NOOP because the latest closed 4H/1D candles showed no new confirmed eligible BOS/CHoCH. No drawing was created.
- **NOT yet verified at activation time:** any actual E8.21 **scheduled** execution or associated HTTP receipt. `cron.job_run_details` count was **0** immediately after enabling; we do not claim the job has fired yet.
- A future `cron.job_run_details.status='succeeded'` alone would prove the SQL enqueue statement, **not** a completed HTTP 200. An HTTP response must be correlated from `net._http_response` or Supabase Edge logs; do not automatically retry ambiguous/timeout outcomes.
- Unchanged blockers: real provider write scope binding, durable real chart writer/journal (E8.18 is synthetic-only), provider receipt/collision/CAS, true overlapping DB workers, controlled live canary. All **PRODUCTION CHART WRITER**, Automatic Drawing, Trading, Shadow Automation and Capital Lineage Production stay OFF/BLOCKED.

## Operational monitoring and pause

To review activity after a scheduled UTC slot:
- Query `cron.job` for job 21 and `cron.job_run_details` by jobid (status/timestamps only; do **not** dump the encrypted token).
- Correlate the `net.http_post` request ID with `net._http_response` status and E8.20/E8.19 function HTTP logs. A 200 `READONLY_LIVE_HTTP_VERIFIED` with `NOOP` is normal absence of new signals, not a problem. A 503/424 must be investigated without automatic retry.
- To pause by explicit operator request, disable only the exact job 21 and verify `active=false`. Do not remove Price/Portfolio jobs or shared E8.20 Vault credentials.

**Decision:** `E821_RECURRING_READONLY=ACTIVE`, `FIRST_RECURRING_HTTP=PENDING_OBSERVATION`, `CHART_WRITER_RELEASE=false`, `auto_trade=false`, `portfolio_mutation=false`, `shadow_automation=OFF`, `capital_lineage_production_activation=BLOCKED`.
