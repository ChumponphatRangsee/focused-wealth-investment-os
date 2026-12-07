# FWIOS E8.5 — Actual Production Deployment Receipt and Readback

**Deployment date:** 2026-12-07 (Asia/Bangkok).  
**Status:** `DEPLOYED_ACTIVE / MANUAL_ENABLED_IN_CODE / LIVE_AUTHENTICATED_SMOKE_NOT_VERIFIED`

## Scope and explicit approval

The user explicitly authorized overwriting the existing Production Sidecar even if it caused downtime and might need manual repair afterwards. This authorization applies only to the **BTC Manual Read-only ATR14 and Volume Context** Edge Function, **not** to auto trading, chart drawing, capital lineage, price/portfolio workers, database objects or cron.

## Authoritative Production change

- Supabase project: `ysjbmeukwbfnxnwqchuq` (`ACTIVE_HEALTHY`).
- Edge Function slug: `technical-analysis-sidecar-v1`.
- Previous deployed version: **v6**, `ACTIVE`, SHA-256 `295b133578bde7dca31f73bd6072a6eb387b936821ae0fcef0b4e0d96eb2095d`.
- New deployed version: **v7**, `ACTIVE`, Supabase bundle SHA-256 `39f9269e947d95f2d4226b505b1d499182a05cbdd549b360b84e74a4e2122d6d`.
- Platform auth: `verify_jwt=true` both before and after deployment.
- Original app auth: `x-fwios-probe-token` constant-time SHA-256 comparison preserved; `FWIOS_TA_PROBE_TOKEN` remains a runtime Secret reference, with no secret value copied or revealed.
- New manual feature activation: `index.ts` explicitly passes `manualContextEnabled=true` to the existing handler. Supported exact request body (after both JWT and probe-token checks): `{"assets":["BTC"],"manual_context":"volume_atr"}`.
- Existing legacy handler remains supported. BOS/CHoCH output remains `UNAVAILABLE`, never a certified reversal or trade signal.
- Tool action used: `Supabase.deploy_edge_function`, **once** for same existing slug, with `entrypoint_path=index.ts`, `import_map_path=deno.json`, `verify_jwt=true`.
- Exact release code: GitHub PR #169 squash-merged `main` commit `6df37b47d051138e9697bede7150376a71aa0af5`, path `research/technical_analysis_sidecar/release/e8_5_prod/`.

## CI verification before deployment

- Full release bundle static parity: **8/8 PASS**.
- Original and Manual Handler synthetic Deno tests: **12/12 PASS**.
- Strict Deno type checking of release `index.ts` and test harness: **PASS**.
- Head-specific PR CI: **5/5 PASS**.
- Post-merge CI: **3/3 PASS**.
- All tests above are **offline** and **not equivalent** to live authenticated Production HTTP calls.

## Production readback after deployment

`get_edge_function` reported v7 `ACTIVE`, `verify_jwt=true` and the expected SHA-256 exactly. All **9 files surfaced** by the connector matched the exact pinned GitHub upload source byte-for-byte:

1. `index.ts`
2. `sidecar.ts`
3. `v6_bridge.mjs`
4. `engine.ts`
5. `mtf_classifier.ts`
6. `integrity_diagnostic.ts`
7. `visualization_layer.ts`
8. `numerical_reference.ts`
9. `deno.json`

The connector **did not return** the following 2 uploaded files in its readback list:
- `openmarket_consistency.ts` (pinned Draft #158 dependency).
- `v6_bridge.d.mts` (type-only declaration).

**Neither presence nor absence of these 2 files in the deployed runtime can be independently proven from this readback**. A successful source bundle hash and `ACTIVE` Edge metadata are not evidence that every possible route initializes and runs successfully. The connector similarly omitted `openmarket_consistency.ts` from the previous v6 source listing.

A 24-hour read-only Supabase function-log metadata query for Sidecar function id `4c35ee58-2160-4053-a1f0-a21236e4a9bf` returned **no entries**. This is NOT a PASS for runtime health, nor proof the function has never been used.

## Remaining blockers for verified operation

- **No authenticated live smoke**: the available tool cannot invoke with the required authorized JWT and separately private existing probe token, and no such credentials were available. E8.4 guarded Live Smoke utility exists but was **not run**. No output of `LIVE_READONLY_SMOKE_PASS` was observed.
- **No independent deployed dependency attestation**: `openmarket_consistency.ts` source comes from unmerged Draft PR #158 and was not surfaced by readback.
- **Runtime availability uncertain** until an authorized operator executes the original `{"assets":["BTC"]}` request and the manual `{"assets":["BTC"],"manual_context":"volume_atr"}` request, verifies original provider + dataset `analysis_id` parity and ATR/Volume outputs, and checks errors/logs.
- **E8.3 evidence preflight remains `RELEASE_BLOCKED`** as a factual status of missing proof; it was **not** changed or misrepresented as passing. User explicitly accepted risk to deploy despite incomplete evidence. **Do not equate the deploy with successful acceptance.**
- **No automatic rollback or retry was performed.** Manual recovery is required if the live route is found broken.

## Safety unchanged

`auto_trade=false`, `portfolio_mutation=false`, `chart_annotations_allowed=false`, `write_authorized=false`, `automatic_retry=false`, `automatic_rollback=false`, Shadow Automation OFF, Capital Lineage Production Activation BLOCKED. None of the price workers, market observations, portfolio accounting, Google Sheets or broker orders were changed.

Backtest `SKIPPED_BY_USER`; OpenMarket Timeout/Operation ID Recovery `SKIPPED_BY_USER_NOT_VERIFIED`; Concurrency `SKIPPED_BY_USER_UNRESOLVED`.

**Final operational distinction:** `PRODUCTION_DEPLOYED_ACTIVE` is verified via Supabase deployment and metadata readback. `PRODUCTION_MANUAL_INDICATOR_FUNCTIONAL` is **NOT_VERIFIED** until a real authenticated smoke request passes.
