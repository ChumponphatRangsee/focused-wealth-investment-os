# FWIOS E8.24 — Actual 2-backend PostgreSQL COPY-only lab + provider identity status

**Date: 2026-12-09 Asia/Bangkok.** This is **NOT a Production Writer release**.

## Authoritative starting state

- GitHub `main` pinned `cd84daf12ef2a3108d86dd63589d6efb5093cdc0`, after E8.23 [PR #201](https://github.com/ChumponphatRangsee/focused-wealth-investment-os/pull/201) and status [PR #203](https://github.com/ChumponphatRangsee/focused-wealth-investment-os/pull/203).
- Supabase Production `ysjbmeukwbfnxnwqchuq` already has **E8.17** private `fwios_chart_internal.drawing_journal` / `workspace_lease` tables, RLS enabled and FORCED, deny to anon/authenticated/service_role. **Do not create duplicate ledger.** One operator-only function `e818_test_transition` is hard-pinned to synthetic test workspaces, **not available as a real Chart Writer**. Real `Bff6ymmQ` Journal/Lease rows **0/0**. No production Writer function, Edge, or Cron. E8.21 Cron job 21 remains active read-only.
- OpenMarket `Bff6ymmQ` version **40**, two original horizontal lines unchanged. Current OpenMarket connector's `chart_status.peerId` identifies the **ChatGPT agent**, not the Supabase-held `FWIOS_E815_OPENMARKET_AGENT_TOKEN` owner. The Supabase Edge secret's raw contents are not available from the allowed connector; no server-side token-to-provider Agent binding verified.
- Provider visible `chart_drawing_add` schema has one `point` for `HorizontalLine` but exposes no provider-supplied `expectedWorkspaceVersion` CAS or idempotent receipt. No safe no-write introspection method was discovered that independently certifies effective `mcp:read+mcp:chart` and absence of `mcp:trade` for the **actual Supabase service token**.

## What the E8.24 lab actually does

The new `e824_lab_transitions.sql` and `e824_lab_postgres_integration.py` run **only** in an ephemeral local PostgreSQL 16 service in GitHub Actions:

1. Assert the database is literally `e824_lab_ci` and the operator is local `postgres`; **reject** real Production connection identifiers. No Supabase DDL, no network provider API, no production environment secrets.
2. Read the checked-in canonical E8.17 Storage Foundation SQL and clone its actual *table/index/RLS shape* with `fwios_chart_internal` replaced solely by isolated `e824_lab`. This is an **ephemeral test copy**, not a second Production ledger. The CI PostgreSQL has no broker, Chart Writer, or Supabase connection.
3. `e824_lab.transition` is a `SECURITY INVOKER`, non-PUBLIC lab function, with the real workspace-like event-key validation, immutable expected action hash in DB, workspace-wide `SELECT ... FOR UPDATE` lease claim, monotonic fence, `RESERVE → DISPATCH → UNKNOWN / COMMIT` or safe `ABORT` before DISPATCH. Uses existing E8.17 statuses `PENDING / ADD_DISPATCHED / UNKNOWN / COMMITTED / ABORTED` and its one-unresolved-event-per-workspace partial unique index. **Test-only** COMMIT consumes a fabricated response, explicitly labeled `COMMITTED_TEST_ONLY`; it is NOT a real OpenMarket receipt.
4. Two **distinct PostgreSQL backend sessions** compete while the first holds the workspace lease row lock; the test independently observes the second backend's `pg_stat_activity.wait_event_type='Lock'` before committing first. The second request must then reject as BUSY, with exactly one persisted event.
5. Validate stale fence, mutated payload on replay/dispatch, repeat DISPATCH, zero retry on UNKNOWN even after expired lease, PRE-DISPATCH PENDING remaining quarantined (do not invent provider dispatch), ABORT only before DISPATCH, synthetic COMMIT duplicate NOOP.
6. Actually kill one Postgres **backend** after committing DISPATCH and reconnect from a new backend, verifying journal retention/quarantine; **this is not a full database server restart test** and cannot prove WAL / multi-zone failure modes.
7. Verify `anon`, `authenticated`, `service_role` have neither lab-schema USAGE nor function EXECUTE; lab tables inherit E8.17 RLS enabled and FORCED.

## Important correctness boundary

E8.17's journal CHECK requires `dispatched_at IS NOT NULL` for `UNKNOWN`. Thus a pre-dispatch durable-claim error cannot falsely mark `UNKNOWN` as though the provider was called. The claim must remain a persistent `PENDING` quarantine (or ABORT only when certain no provider call occurred and the transaction is separately validated). This gap also affects the unreleased E8.23 writer's generic `quarantine()` path; a future Cloud Journal adapter **must** explicitly distinguish pre-dispatch uncertainty from post-dispatch UNKNOWN, with invariant tests, before any release.

Also, a DB `COMMITTED_TEST_ONLY` under fake drawing ID is never independently authenticated provider author/readback. External human/agent edits can occur between chart preflight and ADD because provider CAS was not exposed. Do not equate DB fences or CI tests to cross-system atomicity.

## Independent gates / result

| Gate | Evidence after this phase |
|---|---|
| Separate Cloud service token -> official OpenMarket Agent identity | **NOT ATTESTED** |
| Chart-only effective scopes `mcp:read + mcp:chart`, no `mcp:trade` | **NOT ATTESTED** |
| Production E8.17 private durable table foundation | **EXISTS**, zero real rows |
| Real two-backend contention on isolated PostgreSQL | **CI REQUIRED**; see workflow results |
| Actual backend termination and re-read | **CI REQUIRED**; does not equal full DB restart |
| Lab UNKNOWN persistence after lease expiry | **CI REQUIRED** |
| Production writer journal transition RPC | **NOT DEPLOYED** |
| Real provider ADD/readback/idempotent receipt | **NOT TESTED** |
| OpenMarket CAS across outside writers | **NOT AVAILABLE IN OBSERVED SCHEMA** |
| Live canary release | **BLOCKED**, separate user approval required |
| Automatic Drawing & Trading | **OFF** |

## Next release step

1. Obtain **provider-authoritative** evidence of the Supabase-held OpenMarket Agent Token's identity/scopes from OpenMarket's Agent settings or supported secure token introspection; return only masked token ID and effective scopes, no raw tokens. If unavailable, keep the Writer blocked.
2. A separately authorized **Production transition RPC** should reuse existing E8.17 tables and add no parallel canonical ledger. Explicitly design pre-dispatch PENDING quarantine vs post-dispatch UNKNOWN, durable action payload origin/hashing and readback/incident resolution; run real multi-session PostgreSQL **against a COPY**, not real workspace.
3. Independently verify a restart/recovery drill and actual provider receipt constraints. Only after this, consider one manually observed latest-close genuine event canary under separate approval; otherwise NOOP.

**Safety:** `auto_trade=false`, `portfolio_mutation=false`, `Shadow Automation=OFF`, `Capital Lineage Production Activation=BLOCKED`, `Production Chart Writer=BLOCKED`. No scripts in E8.24 were deployed to Supabase Production.
