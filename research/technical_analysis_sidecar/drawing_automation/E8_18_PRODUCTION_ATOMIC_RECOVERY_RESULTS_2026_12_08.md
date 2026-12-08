# FWIOS E8.18 — Actual Production Atomic Recovery API & Concurrent-Worker Test Report

**Date:** 2026-12-08, Asia/Bangkok  
**Result:** `ATOMIC_DB_STATE_MACHINE_SYNTHETIC_TESTS_PASS / TRUE_OVERLAPPING_WORKERS_NOT_VERIFIED / LIVE_CHART_WRITER_BLOCKED`

## Authority and change provenance

- User authorized proceeding with the atomic Reserve/Dispatch/Commit API and two-worker concurrency tests **on Supabase Production** without a separate test database. Approval does not extend to broker trading, OpenMarket chart ADD/update/remove, automatic writer, new Cron, Shadow Automation or Capital Lineage Production.
- Production project: `ysjbmeukwbfnxnwqchuq`.
- GitHub main change: PR [#188](https://github.com/ChumponphatRangsee/focused-wealth-investment-os/pull/188) merged at `4f1d2ed14f82b727214fae4e550711522e8a785e`; pre-deployment fail-closed hardening PR [#189](https://github.com/ChumponphatRangsee/focused-wealth-investment-os/pull/189) merged at `beeede3cb24ed1aa57accb932a88acf64ead5c74`. Both CI **5/5 PASS**. Static SQL guards are **not** SQL execution/production integration evidence.
- Production `apply_migration` **success**, one-time applied `20261208063120_fwios_e818_private_atomic_test_api_v1` using exact source `research/technical_analysis_sidecar/drawing_automation/E8_18_PROD_TEST_ONLY_ATOMIC_API.sql` from pinned main; source blob `fd11405a770f67417c303bd13c2d03772a7fa68c`. Do not reapply.
- E8.17 `TEST_E817_20261208_A` UNKNOWN remained preserved. No new real `Bff6ymmQ` journal/lease rows before or after.

## Production change boundaries

- **One private test-only PL/pgSQL API:** `fwios_chart_internal.e818_test_transition`, actions `RESERVE`, `DISPATCH`, `UNKNOWN` and `COMMIT`; each function call is one PostgreSQL transaction and uses `SELECT ... FOR UPDATE` on a workspace-wide Lease row.
- Two new **synthetic** workspace IDs are added to existing private CHECK constraints and lease-seeded: `__FWIOS_E818_ATOMIC_RACE__` and `__FWIOS_E818_ATOMIC_COMMIT__`. Neither ID is a real OpenMarket workspace.
- Readback proves `SECURITY INVOKER`, `search_path=pg_catalog`, **no EXECUTE or schema USAGE for PUBLIC/anon/authenticated/service_role**; FORCE RLS still enabled on both tables with no client policies. Only PostgreSQL admin operator can call test API; it is **not** callable by a released Cloud Writer and cannot target the real chart.
- No new tables, custom triggers, Edge Function, Cron, provider HTTP requests, real Drawing receipt, orders, portfolio or price-worker modifications.

## Actual Production tests

| Test | Observed result | Evidentiary limit |
| --- | --- | --- |
| Live workspace target blocked | `RESERVE` targeting `Bff6ymmQ` returned `BLOCKED / TEST_WORKSPACE_OR_EVENT_ONLY` | Does not prove provider scopes |
| First synthetic Reserve | `TEST_E818_RACE_A1` got `RESERVED_TEST_ONLY`, fence 1 | Correct DB operation |
| Second synthetically competing Reserve | `TEST_E818_RACE_B1` returned `STOP_FOR_REVIEW / WORKSPACE_BUSY_OR_QUARANTINED` | **Not simultaneous** with first transaction |
| Wrong-fence Dispatch | `STALE_FENCE_OR_EVENT / BLOCKED` | Strict DB predicate |
| Correct Dispatch | `DISPATCH_RECORDED_TEST_ONLY` | No OpenMarket dispatch |
| Simulated timeout | `UNKNOWN_QUARANTINED_TEST_ONLY` | No real provider timeout |
| Commit after UNKNOWN | `BLOCKED / SYNTHETIC_RECEIPT_OR_STATE_INVALID` | Safe quarantine |
| Another Reserve while UNKNOWN | `STOP_FOR_REVIEW / WORKSPACE_BUSY_OR_QUARANTINED` | Never automatic retry |
| Expire UNKNOWN lease then retry | Still blocked; UNKNOWN remains after another committed transaction/backend | Not a power-loss or Edge restart test |
| Wrong-fence and real-like drawing-ID Commit | `BLOCKED` | Does not validate provider receipt |
| Synthetic Commit under separate workspace | `SIMULATED_COMMIT_ONLY`, `provider_receipt_verified=false`; fence=1 | **Not a real OpenMarket success** |
| Replay same COMMITTED Event | `DUPLICATE_NOOP` | Synthetic event only |
| Same event different payload | `STOP_FOR_REVIEW / EVENT_PAYLOAD_CONFLICT` | Synthetic event only |
| New event after synthetic commit | Fence increased **1 to 2**; second simulated commit success, Workspace returned IDLE | No external writer integration |

### The intended overlapping Worker race did NOT overlap

The tool layer executed two actual Supabase requests on different PostgreSQL backends but **sequentially despite Promise.all**:

- Worker A: PID **3053975**, statement start **2026-12-08 06:31:57.362985 UTC**, finish **06:32:09.392997 UTC**, held transaction for ~12 seconds, RESERVE fence 1.
- Worker B: PID **3053977**, statement start **06:32:14.403979 UTC**, finish **06:32:14.407792 UTC**, STOP_FOR_REVIEW.
- The second statement started ~**5.01 seconds after** the first had already completed. It therefore did **not** wait on a live row lock held by Worker A. This is a **sequential two-backend exclusion test**, **not** verified simultaneous worker concurrency. No claim of genuine cross-worker collision is permitted from these results.

## Final readback / inventory

```
test_journal_rows_total: 4
  TEST_E817_20261208_A: UNKNOWN (preserved)
  TEST_E818_RACE_A1: UNKNOWN (expired; quarantined)
  TEST_E818_COMMIT_C1: COMMITTED (synthetic-only receipt)
  TEST_E818_COMMIT_C2: COMMITTED (synthetic-only receipt)
test_workspace_leases: 3
  E817: UNKNOWN / fence 1
  E818 RACE: UNKNOWN / fence 1
  E818 COMMIT: IDLE / fence 2
real_Bff6ymmQ_journal_rows: 0
real_Bff6ymmQ_lease_rows: 0
OpenMarket_Bff6ymmQ_workspace_version: 40
OpenMarket_original_drawings: 2, unchanged
Supabase_fwios_market_observations_at_pre_and_postflight: 1443
chart_related_Cron_jobs: 0
new_custom_SQL_triggers: 0
real_provider_ADD_calls: 0
```

The live drawings remained `976c16e352544ff49c156c5a60684c9d` and `565194a3873c435e964517d4bb448ada`. Existing four Edge Functions unchanged by E8.18. RLS advisor `RLS Enabled No Policy` INFO on the two private chart tables is expected intentional DENY-ALL.

## Remaining strict release blockers

1. **TRUE_CONCURRENT_WORKERS_NOT_VERIFIED:** Requires two independently controlled overlapping database sessions with trustworthy timestamp/lock-wait evidence and postflight unique winning claim. The connected SQL tool serialized the two attempts; do not substitute sequential results.
2. **END_TO_END_CRASH_RECOVERY_NOT_VERIFIED:** No actual cold crash/power loss or Edge restart.
3. **PROVIDER_TIMEOUT_AND_RECEIPT_NOT_VERIFIED:** No OpenMarket ADD command, no provider idempotency/CAS/immutable receipt, no verified live Cloud Writer identity/scope binding.
4. This SQL state machine is intentionally **test-only/operator-only**. Its synthetic Commit has no provider-authenticated evidence; **do not grant service_role or reuse it for live Bff6ymmQ**. Future live Writer must have its own independently audited receipt, access control and recovery interface.
5. E8.15 manual Cloud readback succeeded earlier, but provider-scoped attestation is still not independently verified; Sidecar v9 authenticated current source/readback and genuine latest BOS/CHoCH event still require independent release review.
6. Production `FWIOS_E815_PROBE_ENABLED` Secret cannot be introspected via this connector; operator must keep it disabled.

**Release verdict:** `E818_SYNTHETIC_ATOMIC_API_INSTALLED_AND_DB_CHECKS_PASS`, `ATOMIC_JOURNAL_AND_CONCURRENCY_VERIFIED=false`, `RECOVERY_READY_FOR_CONTROLLED_CANARY=false`, `PRODUCTION_AUTOMATIC_DRAWING=BLOCKED`, `auto_trade=false`, `portfolio_mutation=false`, Shadow Automation OFF, Capital Lineage Production BLOCKED.
