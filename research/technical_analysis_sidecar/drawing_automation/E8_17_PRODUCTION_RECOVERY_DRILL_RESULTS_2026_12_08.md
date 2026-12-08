# FWIOS E8.17 — Production PostgreSQL Recovery Storage Drill Results

**Date:** 2026-12-08 Asia/Bangkok  
**Verdict:** `PROD_PERSISTENT_STORAGE_VERIFIED / SYNTHETIC_TIMEOUT_QUARANTINE_VERIFIED / CONCURRENT_RACE_NOT_VERIFIED / FULL_CHART_WRITER_RECOVERY_NO_GO`

## 1. Authorization, scope and authority
- The user specifically elected to run the recovery tests **in Supabase Production**, not an isolated environment, and subsequently authorized creating the previously proposed private Durable Drawing Journal and Workspace Lease.
- Production Project `ysjbmeukwbfnxnwqchuq`. GitHub PR **#186** merged, pinned commit `af93494ea0337298bfb977b615e7394d0085a994`, CI 4/4 PASS. The exact SQL blob at `research/technical_analysis_sidecar/drawing_automation/E8_17_PRIVATE_JOURNAL_STORAGE_FOUNDATION.sql` was applied **one time** using Supabase `apply_migration`:
  - Actual database migration `20261208044722_fwios_e817_private_chart_recovery_storage_v1` — success.
  - Exact original source is preserved under `research/technical_analysis_sidecar/drawing_automation/E8_17_PRIVATE_JOURNAL_STORAGE_FOUNDATION.sql`; the applied database migration version is recorded in Supabase. The price-only `supabase/migrations/` repository allowlist is intentionally left unchanged.
- Changes were restricted to private schema `fwios_chart_internal`, tables `drawing_journal` and `workspace_lease`; FORCE RLS on both; explicit deny of schema and DML to PUBLIC/anon/authenticated/service_role. No functions, triggers, Edge deployment, additional Secrets, Cron, broker or chart mutations.
- Test data written **only** under `workspace_id='__FWIOS_RECOVERY_PROBE__'`, `is_test=true`, event `TEST_E817_20261208_A`. **No table row** was written for live workspace `Bff6ymmQ`. Synthetic test state retained, not hard-deleted.

## 2. Actual verified Production results

| Check | Result | Evidence and limitation |
| --- | --- | --- |
| Migration and table readback | **PASS** | Actual success and separate catalog readback: 2 private tables, both RLS=true, FORCE RLS=true |
| Access restriction | **PASS** | `anon`, `authenticated`, `service_role` have neither schema USAGE nor table DML; custom Functions=0, custom Triggers=0 |
| Primary key / same-event duplicate | **PASS** | Attempted repeat `TEST_E817_20261208_A`; `ON CONFLICT DO NOTHING` returned 0 rows; event count stayed 1 |
| Unique unresolved per workspace | **PASS** | Different `TEST_E817_20261208_B` rejected while A `PENDING`; later C rejected while A `UNKNOWN`, including after expiry |
| Sequential two-backend claim | **PASS, narrowly** | Backend 3046428 took one lease and inserted one journal row; backend 3046429 returned 0/0; attempts started ~4s apart. **Not a genuine overlapping two-transaction race** |
| Durable state across committed SQL transactions and separate backends | **PASS, narrowly** | UNKNOWN committed on backend 3046435 and read back on backend 3046438; shows persistence across connections, **not** simulated DB/Edge process crash |
| Simulated ambiguous ADD timeout | **PASS, database only** | No OpenMarket call. Test row marked `UNKNOWN`, simulated `dispatched_at` and expired lease; fresh claim and second unresolved event rejected. Durable test `UNKNOWN` retained |
| Wrong fence conditional command | **PASS, narrowly** | Attempted UPDATE with `fence_token=0` changed 0 rows; no authorized production reserve/commit RPC exists yet |
| Abort after Dispatch | **PASS** | Attempted `UNKNOWN → ABORTED` while `dispatched_at IS NOT NULL` rejected by PostgreSQL CHECK 23514; readback still UNKNOWN |
| Production workspace isolation | **PASS** | `Bff6ymmQ` journal rows=0, lease rows=0; independent OpenMarket read showed unchanged v40 and same 2 Drawing IDs |
| Unrelated price service baseline | **UNCHANGED AT CHECK** | `fwios.market_observations` 1,443 before/after; existing four Edge Functions unchanged by this drill |
| Chart Cron | **NOT FOUND** | Named read-only `cron.job` filter returned zero chart/openmarket/drawing/BOS/CHoCH jobs |
| Security advisors | **INFO** | `RLS Enabled No Policy` for the two new tables is expected DENY-ALL staging; deliberate lack of client policies/grants. Does not mean a user-facing read API is available |

## 3. Actual durable test row left for audit
```
workspace_id: __FWIOS_RECOVERY_PROBE__
is_test: true
event_key: TEST_E817_20261208_A
journal_status: UNKNOWN
workspace_lease_state: UNKNOWN
fence_counter: 1
lease_expires_at: IN_PAST
drawing_id: null
incident_reason: TEST_ONLY_SIMULATED_TIMEOUT_NO_OPENMARKET_CALL
writer_enabled: false
```
This is **deliberately unresolved synthetic audit evidence** and must never trigger an OpenMarket ADD, be counted as a confirmed drawing, or be automatically retried or cleaned up. There is **no provider receipt** and no real timed-out OpenMarket command.

## 4. Important NO-GO findings

1. **Overlapping multi-session concurrency not verified.** Two SQL tool calls returned different backend IDs and exactly one claim but their timestamps do **not overlap**. A production release still needs real simultaneous sessions, plus a tested atomic reserve mechanism.
2. **No crash/power-loss drill** was performed. Separate committed transactions prove durable PostgreSQL storage, not crash consistency or Edge-process restart orchestration.
3. **No narrow atomic reserve/markUnknown/commit RPC**, no writer identity authorization, no immutable dispatch-phase transaction guard. Direct privileged SQL can bypass application state machine; current database CHECKs and index alone do not make a production writer safe.
4. **No provider-side CAS/idempotency/immutable ADD receipt** for OpenMarket; a real possible post-commit timeout remains ambiguous. No live Cloud Chart Canary was authorized/performed.
5. E8.15 user-supplied Cloud readback and provider UI `Chart control` observed, but **provider-scoped binding to the exact Supabase secret** remains not independently attested. Existing Sidecar v9-equivalent authenticated source still needs a separate smoke.
6. Client `service_role` has no grants to these tables deliberately. Any future hardened internal RPC, role grant or Edge Writer requires a **separate** release approval and security review.

## 5. Postflight live invariants
- `Bff6ymmQ` version **40**, panes BTCUSDT BYBIT_SPOT 4h/1d, original `HorizontalLine` IDs:
  - `976c16e352544ff49c156c5a60684c9d`
  - `565194a3873c435e964517d4bb448ada`
- New private tables: one test journal row and one test lease, **zero** real-workspace entries.
- No Cloud Writer, Cron, chart mutation, auto-trading, portfolio mutation, Shadow Automation or Capital Lineage Production activation.

## 6. Next gate (requires separate scope approval)
Implement tightly-scoped private transactional reserve/dispatch/commit/review API with privileges fixed to one authenticated Cloud service identity, and genuine overlapping transaction concurrency/restart/UNKNOWN-outcome tests before any live-chart canary. Do not add service grants, triggers/functions, Writer/Cron or trade endpoints based solely on E8.17 storage PASS.

**Final decision:** `RECOVERY_STORAGE_FOUNDATION_INSTALLED_AND_DATABASE_GUARDS_TESTED`, **`RECOVERY_READY_FOR_CONTROLLED_CANARY=false`**, **`AUTOMATIC_DRAWING_BLOCKED`**.
