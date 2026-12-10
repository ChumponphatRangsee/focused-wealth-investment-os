# FWIOS E8.14 — Durable Journal / Recovery Code-only Candidate

**Date:** 2026-12-07 (Asia/Bangkok). **Status:** OFFLINE DESIGN + READ-ONLY RECOVERY CANDIDATE. **Production release: BLOCKED.** No Supabase DDL, Functions, Secrets, Cron or OpenMarket drawing mutations are authorized by this document.

## Observed Production baseline

- GitHub main at E8.13 handoff: 81f332254861f50172730b01ffde82b2552589f8 (PR #179 merged).
- Supabase project ysjbmeukwbfnxnwqchuq is ACTIVE_HEALTHY. technical-analysis-sidecar-v1 version 9 ACTIVE, verify_jwt=true, checksum f0dd07f3fba30fa250f9e4a3075d2187f06f5aa8a22494bad4014b6e75a6195a.
- Live OpenMarket workspace Bff6ymmQ is version 40, BTCUSDT BYBIT_SPOT 4h/1d, original two 4H HorizontalLines unchanged at inspection. The ChatGPT MCP connection cannot be reused as proof of Supabase server-side chart OAuth.
- Read-only Supabase metadata inspection found no named journal/lease/chart tables, no matching chart-drawing functions and no matching Cron jobs under the inspected name filters; this is not an exhaustive search of arbitrary names.
- E8.13 Full Loop and E8.9 Writer are injected-port candidates; no deployed cloud orchestration, independent JWT/probe invoke, standalone chart writer identity, durable PostgreSQL journal or live canary has been verified.

## New offline components

- journal_model.mjs is an explicitly NON-DURABLE in-memory contract model, deliberately incompatible with the E8.9 Production Journal port. It simulates workspace-wide single-flight, unique-event reservation, monotonic fences, COMMITTED/ABORTED states, and UNKNOWN/PENDING quarantine even after lease expiry. A crash erases the model; passing these tests is NOT Production durability evidence.
- recovery.mjs is a READ-ONLY incident adjudicator. It fetches one UNKNOWN record from an injected durable journal reader; reads chart.show + chart.list; validates workspace version/membership, exact event label, time/price anchors and server writer author. It NEVER calls chart.add, update, remove, journal.markCommitted or any retry. An exact match returns MATCH_FOUND_REVIEW_REQUIRED rather than RECORDED_AND_VERIFIED; absent mark remains QUARANTINED_UNRESOLVED, duplicates/conflicts trigger STOP_FOR_REVIEW.
- All 21 E8.14 tests are local/offline injected-fake cases, not real PostgreSQL transaction races or Cloud OAuth tests.

## Proposed durable SQL authority (NOT DEPLOYED)

Separate Production DDL approval is required. Proposed private objects (illustrative, not a migration):
1. fwios_chart_internal.drawing_journal: unique immutable event/idempotency key, workspace/venue/symbol/timeframe, full intended one-ADD payload hash, expected chart version, writer agent identity, operation phase, durable fence/lease, outcome, resulting drawing ID/version, incident reason and audit timestamps. Retain unresolved history.
2. fwios_chart_internal.workspace_lease: workspace primary key and monotonic fence counter. Every lease reservation must be atomic in ONE PostgreSQL transaction, excluding both a duplicate event and a different concurrent event targeting the same workspace. A unique event key alone does not prevent two distinct events racing on the same chart.
3. Unexposed private schema with carefully reviewed least-privilege RLS/grants and non-public narrow server RPCs. No anon/authenticated/PUBLIC write access. Audit SECURITY DEFINER search_path and execution privileges; never expose service secrets or tokens.
4. Database-side reserve must reject any outstanding PENDING/UNKNOWN/CONFLICT event, even with expired lease. markAborted only before ADD dispatch; markCommitted only for current fence/lease with verified drawing identity. markUnknown stays quarantined pending explicit incident reconciliation.
5. Crash after reserve or timeout on OpenMarket ADD is AMBIGUOUS. Expired DB lease never permits resending. The read-only Recovery module can suggest manual reconciliation but must not mutate the durable journal itself.
6. OpenMarket chart_drawing_add lacks provider-side expected-chart-version CAS or DB fence inputs. PostgreSQL fencing protects only cooperating FWIOS workers, not human/other agent chart edits between recheck and add. Preflight/readback/quarantine are mitigations, NOT cross-system atomicity.

## Real release tests still required

- PostgreSQL two-session race tests, restart/durability evidence, unique and cross-event claims, stale-fence rejection, UNKNOWN non-reclaim on lease expiry and operator resolution audit.
- Supabase v9 real authenticated JWT+probe smoke, consistent BTC Bybit Spot 1D/4H last-closed new BOS/CHoCH event (NOOP if absent).
- Official unattended server-owned OpenMarket OAuth / Agent Token transport using scoped mcp:read+mcp:chart only (NO mcp:trade), secure credentials, revocation and tool/identity verification.
- One separately approved live Cloud-authenticated new-event ADD canary, writer identity and immutable drawing ID/anchor readback, rerun duplicate NOOP.
- Only after all gates PASS, separately authorize new Production schema/Edge Writer/Cron and kill switch. Chart writer/scheduler remain OFF.

**Safety:** auto_trade=false, portfolio_mutation=false, Shadow Automation OFF, Capital Lineage Production BLOCKED. Adaptive Strategy and Paper Trading Demo paused. Existing two live drawings untouched.
