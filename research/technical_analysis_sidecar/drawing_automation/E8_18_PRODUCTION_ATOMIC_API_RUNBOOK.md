# FWIOS E8.18 — Atomic Journal State-Machine API, Production Synthetic Drill

**2026-12-08, Asia/Bangkok.** User authorized continuing with the atomic Reserve → Dispatch → Commit API and real concurrent-worker test **in Production**, while keeping live chart modification, trading, schedule, Shadow Automation and Capital Lineage Production disabled.

## Scope and governing invariants

- GitHub main pinned at `7cec347d695fe34e461e67a12c200ced4e783258` before candidate, E8.17 Production migration already applied (`20261208044722_fwios_e817_private_chart_recovery_storage_v1`).
- The E8.17 test workspace `__FWIOS_RECOVERY_PROBE__` remains `UNKNOWN` with one audit event. **Never resolve/retry/overwrite that event.**
- New strictly synthetic workspace IDs: `__FWIOS_E818_ATOMIC_RACE__` and `__FWIOS_E818_ATOMIC_COMMIT__`. These are DB-only identifiers; they are **not** OpenMarket chart IDs.
- Migration source `E8_18_PROD_TEST_ONLY_ATOMIC_API.sql` adds these two IDs to CHECK allowlists, seeds two empty lease rows and creates **one private function** `fwios_chart_internal.e818_test_transition` supporting exactly the four actions `RESERVE`, `DISPATCH`, `UNKNOWN`, `COMMIT`. The single RPC unifies all transitions under one workspace row lock and one database transaction; it is intentionally **test-only**, not a general-purpose/production writer RPC.
- `SECURITY INVOKER` with pinned `pg_catalog` search path; no function `EXECUTE`, schema USAGE or DML granted to PUBLIC, anon, authenticated or service_role. Only the existing admin/Postgres operator can run the synthetic drill. No public exposed or browser-callable API.
- No permissions, functions, event rows or lease rows for real `Bff6ymmQ`; explicit fail-closed input validation. Real Chart Writer, provider-scope introspection, Provider operations, broker orders, price workers, portfolio and Cron remain unchanged.

## Contract: action definitions

| Action | Preconditions | Result | Hard failure |
| --- | --- | --- | --- |
| `RESERVE` | Workspace synthetic, event key prefixed by workspace purpose, SHA256 payload, valid version/pane, lease IDLE, no unresolved journal row | Atomic row lock, monotonic fence, one PENDING journal and PENDING lease; returns `RESERVED_TEST_ONLY` | Duplicate active key => STOP; mismatched payload => STOP; concurrent workspace claim => STOP |
| `DISPATCH` | Same key + current fence, pending journal/lease, unexpired lease, never dispatched | Move both journal and lease to ADD_DISPATCHED; timestamp is strictly DB-only | Wrong/expired fence => BLOCKED |
| `UNKNOWN` | Current-fence ADD_DISPATCHED, already timestamped | Durable UNKNOWN quarantine. Even expired lease cannot grant a fresh Reserve | No dispatch => BLOCKED; no auto resend |
| `COMMIT` | Current-fence ADD_DISPATCHED and unexpired lease, **only** `TEST_DRAWING_E818_...` ID and `SYNTHETIC_ONLY_NO_PROVIDER_CALL` receipt marker | Synthetic journal COMMITTED, lease IDLE, `SIMULATED_COMMIT_ONLY`; replay same event yields `DUPLICATE_NOOP` | UNKNOWN/expired/stale fence or any real provider drawing ID => BLOCKED |

The COMMIT step **does not verify a real provider receipt**. It cannot safely become a real Chart Writer adapter. A separate release must bind an independently verified provider receipt + readback to a durable claim before production chart writes.

## Evidence required from real Production test

1. **Preflight:** Existing E8.17 UNKNOWN still exists; no live chart events/leases; zero private API functions; code/hash pinned; two original chart lines unchanged.
2. Apply exactly **once** through a named Supabase migration only after code review and CI. No DDL retries on ambiguous response; read back the catalog and migration log.
3. Read back function attributes, role EXECUTE privileges, schema access, two synthetic seed lease rows. Denied PUBLIC/anon/authenticated/service_role.
4. Try a genuine overlapping two-worker call on the `ATOMIC_RACE` workspace. Hold the winner transaction lock via in-transaction `pg_sleep` while issuing the contender on a different PostgreSQL backend. **Record actual statement timestamps and backend PIDs, and verify temporal overlap.** If tool gateway serializes requests, report `CONCURRENCY_NOT_VERIFIED` without pretending it passed.
5. Verify one RESERVED key and one rejected contender, no additional event; record fence. Record DISPATCH then simulated UNKNOWN, verify unchanged after another SQL transaction and after lease expiry; new Reserve blocked. Do not emit OpenMarket calls.
6. On the independent `ATOMIC_COMMIT` workspace, test Reserve, wrong-fence blocked, Dispatch, fake/non-synthetic commit blocked, **synthetic** Commit, replay => DUPLICATE_NOOP. No real Drawing ID is accepted.
7. Postflight: Live `Bff6ymmQ` journal and lease counts 0, no added/removed drawings, OpenMarket version and original two lines unchanged, price observation count unaffected by this test, no new Cron, no new Edge deploy, no any trading action.
8. Capture results in a separate docs-only PR and `docs/CURRENT_STATUS.md`. Preserve test journal data as tagged audit evidence; do not delete or clear UNKNOWN.

## Scope and unresolved risk

- Two distinct PostgreSQL backends are **not** by themselves overlapping workers; actual UTC statement/request times must overlap to classify a race PASS.
- Real provider ADD ambiguity/CAS/idempotency remains unverified; provider introspection and service-owned chart writer are still separate gates.
- PostgreSQL atomic function and synthetic test receipt are not sufficient for real Chart Writer release. **Never** set `recovery_ready_for_controlled_canary=true` based on this phase alone.
- User approval here authorizes this *private test-only API and bounded synthetic Production verification*, not live chart ADD, Edge service deployment, new operational scheduler or provider trading.

## Status

`E8_18_ATOMIC_TEST_API_DESIGN_READY` initially; gate to be determined by actual post-deploy readback.
`auto_trade=false`, `portfolio_mutation=false`, Shadow Automation=OFF, Capital Lineage Production BLOCKED.
