# FWIOS E8.17 — Production Persistent Recovery Storage & Restricted Drill

**2026-12-08 Asia/Bangkok.** User explicitly approved the previously proposed Production private Durable Drawing Journal and Workspace Lease to test Recovery Readiness **in Prod without an isolated database**. Approval applies to the two private storage tables and a bounded, tagged **database-only** test; it does not cover any `chart_drawing_add`, Edge Writer deployment, chart change, Cron, trading, portfolio actions or additional SQL functions/triggers.

## Scope and evidence

- Pinned GitHub `main` prior to change: `620d70a430b1c6a138925ab113628ee76bb06f22`. Read `docs/CURRENT_STATUS.md`, E8.14 PR #180 design, E8.16 release gates, and E8.9 `writer.mjs` first.
- Actual Production preflight: Supabase project `ysjbmeukwbfnxnwqchuq`, PostgreSQL 17.6, `current_user=postgres`. `fwios_chart_internal` and both required tables absent prior to migration. No matching drawing/broker chart Cron or writer functions found. No authorization to alter holdings or price pipeline.
- OpenMarket permanent workspace `Bff6ymmQ`: BTCUSDT BYBIT_SPOT 4H/1D, version **40**, original drawing IDs `976c16e352544ff49c156c5a60684c9d` and `565194a3873c435e964517d4bb448ada` unchanged.
- Migration source: `E8_17_PRIVATE_JOURNAL_STORAGE_FOUNDATION.sql`. Required to be applied exactly **once** via Supabase migration tool only after preflight identity, code review, and source pin. No `IF NOT EXISTS` blind redeploy. No unrelated modifications.

## Immutable safety boundaries

1. New non-exposed private schema `fwios_chart_internal`, tables `drawing_journal` and `workspace_lease` only. No Functions, Triggers, RPC, Cron, Edge changes, new RLS policies or client writer grants. FORCE RLS + deny PUBLIC/anon/authenticated/service_role schema and table privileges.
2. **Production Workspace Bff6ymmQ must not have any new rows** during these tests. Only synthetic, clearly tagged `workspace_id='__FWIOS_RECOVERY_PROBE__'`, `is_test=true`. Do not call OpenMarket to create/update/remove any drawing.
3. Journal has immutable unique `event_key` identity and a *partial unique index* allowing at most one unresolved `PENDING/ADD_DISPATCHED/UNKNOWN/CONFLICT` event per workspace. Lease row stores a monotonic `fence_counter` and active claim. A non-durable in-memory model is NOT used to execute Production writes.
4. Test and forensic rows should remain available as clearly tagged evidence, not copied into Portfolio, Performance, Capital Lineage or chart writer sources.
5. **No external writer adapter yet.** Operator SQL tests are not authorization for unattended chart mutation. The table schema alone does not enforce all state-machine transitions, crash-safe orchestration or provider-side CAS. Any unresolved production event must remain quarantined.

## Controlled drill — execute only on test workspace

| Check | SQL behavior and expected evidence | Scope |
|---|---|---|
| Schema and privileges | Verify exactly 2 tables, FORCE RLS, private, no anon/authenticated/service_role usage or DML | Live Production catalog, READ ONLY |
| Persisted first lease | Insert one tagged `workspace_lease` row with `fence_counter=0`, `lease_state='IDLE'`, no live workspace lease | Synthetic test identity |
| Two-session claim | Two separate connections attempt **transactional UPDATE ... WHERE lease_state='IDLE'**; one increments fence and reserves; unique unresolved event index rejects/blocks competing event insert | Synthetic test identity; report backend IDs and distinct commits |
| Unknown timeout | Mark synthetic event `UNKNOWN` with `dispatched_at` set, lease `UNKNOWN`. New claim must get 0 rows and uniqueness disallows a second unresolved event—even after expired test lease | Synthetic test identity only |
| Cross-session restart proxy | Read committed UNKNOWN in a **new SQL invocation** and verify it persists. This is connection separation, not proof of an actual Edge cold restart or DB power failure | Synthetic identity |
| Stale fence | Commit/claim attempts with wrong/older fence must fail or affect 0 rows. DB state and monotonic counter must remain unchanged | Synthetic identity |
| Duplicate | An identical `event_key` INSERT must reject on PK; distinct unresolved event must reject on workspace partial unique index | Synthetic identity |
| Reconciliation | With UNKNOWN unresolved, no auto retry, no fake provider receipt, no COMMITTED claim; leave test row quarantined as durable evidence | Synthetic identity |
| Live postflight | Query production workspace event count=0 and lease count=0, existing chart two original drawing IDs, no Cron/new Edge Writer, unrelated tables untouched | READ ONLY |

### Interpretation

- **PASS** means production PostgreSQL tables are persistent and tested SQL invariants work on tagged data. Real concurrency requires overlapping sessions with sufficient evidence; otherwise label `CONCURRENCY_NOT_VERIFIED`.
- **NOT PASS** for end-to-end recovery until an actual guarded server journal API, verified state transitions, crash/power-loss and provider timeout reconciliation exist. In particular, the provider's `chart_drawing_add` still exposes no independent idempotency/expected-version CAS.
- Keep statuses `DURABLE_STORAGE_INSTALLED`, `PROD_SYNTHETIC_SQL_CHECKS`, `WRITER_NOT_RELEASED`. **Never** call storage-only success `RECOVERY_READY_FOR_CONTROLLED_CANARY`.
- A later production API/Function/Trigger/Cron/Writer or chart mutation needs separate authorization.

**Conservative rollback:** Do not drop persistent test or safety records automatically. If migration partly applies, inspect catalog and migration history before any recovery; do not blindly retry. No chart changes to undo.
