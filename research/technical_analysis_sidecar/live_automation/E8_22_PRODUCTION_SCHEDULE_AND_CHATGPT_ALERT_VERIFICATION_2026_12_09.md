# FWIOS E8.22 — Production Cron runtime and ChatGPT alert timing verification

**Read-only verification date:** 2026-12-09, Asia/Bangkok.  
**Disposition:** `E821_SCHEDULED_CLOUD_READ_VERIFIED`; `CHATGPT_AUTOMATION_REGISTERED_AND_TIMING_MODE_CORRECTED`; `ACTUAL_EVENT_PUSH_DELIVERY_NOT_YET_VERIFIED`.

## Verified real scheduled Production execution

Supabase Production project `ysjbmeukwbfnxnwqchuq`, `cron.job.jobid=21`, `fwios-e821-btc-4h-closed-readonly`, `active=true`, schedule `7 0,4,8,12,16,20 * * *` (GMT), has **four actual scheduled executions**, all `cron.job_run_details.status=succeeded`. This alone only proves enqueue, so corroborate with Edge logs and HTTP receipts.

| Run ID | UTC start | Bangkok scheduled | Postgres run | Edge E8.19/E8.20 |
|---|---|---|---|---|
| 19547 | 2026-12-08 12:07:00Z | Dec 8 19:07 | succeeded | Both POST 200, 12:07:03–04Z |
| 19548 | 2026-12-08 16:07:00Z | Dec 8 23:07 | succeeded | Both POST 200, 16:07:04Z |
| 19549 | 2026-12-08 20:07:00Z | Dec 9 03:07 | succeeded | Both POST 200, 20:07:04Z |
| 19556 | 2026-12-09 00:07:00Z | Dec 9 07:07 | succeeded | Both POST 200, 00:07:04Z |

The **two latest** completed read-only HTTP receipts were independently read back:
- `net._http_response.id=12214`, UTC `2026-12-08 20:07:00.361576`: HTTP **200**, `READONLY_LIVE_HTTP_VERIFIED`, E8.19 HTTP 200 `NOOP`, reason `NO_NEW_CONFIRMED_BOS_CHOCH_AT_LAST_CLOSE`, proposal count 0, no timeout/transport error.
- `net._http_response.id=12218`, UTC `2026-12-09 00:07:00.325393`: HTTP **200**, `READONLY_LIVE_HTTP_VERIFIED`, E8.19 HTTP 200 `NOOP`, reason `NO_NEW_CONFIRMED_BOS_CHOCH_AT_LAST_CLOSE`, proposal count 0, no timeout/transport error.

Older slots had independent E8.19/E8.20 POST 200 logs; their actual `net._http_response` rows were **not available at readback time**, so do not fabricate the response JSON contents or claim their proposals count was zero solely from HTTP 200. The `net.http_request_queue` was empty at the check. The limited receipt retention requires the ChatGPT task to use function logs as a fallback and distinguish absence of a receipt from HTTP failure.

OpenMarket saved production workspace `Bff6ymmQ` remains **version 40**, original two Drawing IDs `976c16e352544ff49c156c5a60684c9d` and `565194a3873c435e964517d4bb448ada`. Real Journal/Lease rows for that workspace remain **0/0**; no other chart-related Cron. No OpenMarket drawing, Trading, price/portfolio mutation or new Supabase runtime deployment was made by E8.22.

## ChatGPT Task observation and correction

Existing ChatGPT Task ID: `6b17da93fd348191be0c7c6a10d54cfd`, title **FWIOS BTC Signal Alerts**. It had been `condition_watch` with intended Asia/Bangkok slots **03:12, 07:12, 11:12, 15:12, 19:12, 23:12**. Private automation run history revealed **timing variability**:
- A task scheduled for Dec 9 **07:12 Bangkok** started Dec 9 **06:42 Bangkok** (30 min before), thus read the prior 03:07 Cron and correctly could not evaluate the future 07:07 result.
- Other prior runs could be ~10–15 minutes late or ~20 minutes early; a conditional monitor could miss freshly closed-bar analysis until its next 4H run.

The existing Task was **updated**, not duplicated:
- `timing_mode=exact_schedule`, existing six daily times and Asia/Bangkok timezone preserved.
- New prompt pins each check to the **latest already-due** Cron cycle with timestamps, signed analysis id, `cron.job_run_details`, real E8.20 HTTP receipts and Edge log fallback; no invented price, signal, or receipt. Older manual request #12211 is never treated as the current scheduled result.
- Notify about fresh confirmed `READY_BUT_WRITER_DISABLED` proposal or independently corroborated failure; avoid false Cron Failure before slot, allow 15-min grace for missing Cron, avoid duplicate alerts, suppress normal NOOP whenever possible.
- Post-update readback: Task `is_enabled=true`, `timing_mode=exact_schedule`, next run **2026-12-09 11:12 Asia/Bangkok**. No new task/cron was created.

**Unverified limit:** The updated ChatGPT Task has **not yet completed a post-change scheduled run**, and a real event-triggered ChatGPT **push notification delivery has not been independently proven**; `delivery_status=unknown`. Changing the task scheduling mode and prompt does not constitute delivery proof. User device ChatGPT push-notification permissions also cannot be inspected via this backend. Do not claim end-to-end push success or guaranteed no-notification on NOOP until observed.

## Follow-up and strict boundaries

- At the next real slot, check whether the ChatGPT Task actually starts after Cron and can correlate the latest E8.20 receipt. Do not initiate artificial BOS/CHoCH events to force a notification.
- Future `READONLY_LIVE_HTTP_VERIFIED / NOOP` is ordinary silence; authentic `READY_BUT_WRITER_DISABLED` can notify **without drawing**, no trading. An unavailable connector must report ACCESS_UNAVAILABLE rather than guess.
- This E8.22 action was exclusively **Production Read-only inspection + user-approved ChatGPT Task timing/prompt adjustment + GitHub documentation**. Did not change Supabase Cron, Vault, Edge Function, provider drawings, price/portfolio ledgers, real Writer or test-only E8.18 API.

```text
E821_CRON_REAL_EXECUTIONS: 4, SUCCEEDED_AND_EDGE_HTTP_200
E821_LATEST_CONFIRMED_UPSTREAM: HTTP_200_NOOP
E822_CHATGPT_TASK: ENABLED_EXACT_SCHEDULE
E822_NEXT_TASK_RUN: 2026-12-09 11:12 Asia/Bangkok
E822_POST_UPDATE_TASK_RUN: PENDING
E822_REAL_PUSH_DELIVERY: NOT_VERIFIED
E822_SUPABASE_OR_CHART_MUTATIONS: NONE
PRODUCTION_CHART_WRITER: BLOCKED
auto_trade: false
portfolio_mutation: false
automatic_drawing: false
Shadow Automation: OFF
Capital Lineage Production: BLOCKED
```
