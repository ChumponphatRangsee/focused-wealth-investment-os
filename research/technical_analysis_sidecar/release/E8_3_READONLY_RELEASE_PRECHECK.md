# FWIOS E8.3 — Read-only Production Release Precheck

**As of:** 2026-12-07 Asia/Bangkok.  
**Decision:** `RELEASE_BLOCKED` for deploying or activating the E8.2 Manual Read-only Candidate; source and CI evidence are ready for review, but a real authenticated manual runtime result is **NOT VERIFIED**. This is **not** a plan to enable automatic trading, drawings or scheduling.

## 1. First-party GitHub / actual Supabase observations

- GitHub `main` at E8.3 branch point `37b6c675a34820a8174bc92dfef18466d13f1835` (PR #166 merged); PR #166 completed **6/6** pull-request workflows, post-merge push workflows **3/3 successful**. This is code CI, not a deployed runtime result.
- Connected Supabase project `ysjbmeukwbfnxnwqchuq`: `ACTIVE_HEALTHY`.
- Production Edge Function `technical-analysis-sidecar-v1` is **ACTIVE v6**, `verify_jwt=true`, provider bundle SHA-256 `295b133578bde7dca31f73bd6072a6eb387b936821ae0fcef0b4e0d96eb2095d`. It has **not been replaced** as part of E8.0–E8.3.
- Live connector `get_edge_function` returned **eight** source files: `index.ts`, `sidecar.ts`, `engine.ts`, `mtf_classifier.ts`, `integrity_diagnostic.ts`, `visualization_layer.ts`, `numerical_reference.ts`, `deno.json`. The live `visualization_layer.ts` references a separate `openmarket_consistency.ts` **not present in the returned live bundle file list**. Existence or hash of this dependency in the actual deployed build therefore remains **NOT VERIFIED**. This does **not** prove the running Edge Function lacks it.
- A file called `openmarket_consistency.ts` was retrieved from **unmerged Draft PR #158**, revision `5fd1213a45342bb...` (exact pinned commit `5fd1213a453a948585c1eee7bc9f6bec3e2f9e51`), Git blob `f2b5bb9216bb26c09ea155d8c201d885a28561be`. Its presence allows **the staged research-candidate entrypoint** to compile, but does not prove it was deployed. The rest of the archived live v6 files were confirmed byte-identical to their GitHub research copies, except intentionally modified `sidecar.ts`.
- Current Supabase documentation distinguishes the external platform `verify_jwt=true` check from application-level auth and warns against disabling platform JWT verification to bypass errors: https://supabase.com/docs/guides/functions/auth and https://supabase.com/docs/guides/functions/auth-headers (updated 2026-11-20).
- A read-only 24-hour operational-log metadata check returned only **two function-edge records** in the window, associated with price-refresh and price-sheet-sync function IDs, **not** Sidecar. This limited query cannot prove zero older Sidecar usage, a functioning JWT gateway, a real authorized request, or an absence of provider incidents. No secret, JWT, request payload or raw runtime log content was requested or copied.

## 2. New E8.3 evidence guard

`preflight.mjs` is an isolated pure Node.js function, `assessReadOnlyRelease(...)`. It **never calls GitHub, Supabase, a broker, or OpenMarket**. The caller must supply **current trusted connector source** and an exact pinned GitHub snapshot; **synthetic tests are not live evidence**.

It checks:
1. Project health and live Sidecar status, version and exact pinned deployed bundle SHA-256.
2. Supabase gateway JWT still enabled, and candidate `manualContextEnabled:boolean=false`.
3. Staged Sidecar source and entire pinned selected Git blob bytes (not caller-asserted hashes). Exactly the **seven other live files** must match their source snapshots.
4. Original deployed Sidecar Git blob, modified Sidecar candidate blob, unchanged entrypoint blob, draft-only dependency blob.
5. Manual handler dispatch follows the existing constant-time probe-token rejection gate; no implicit launch.
6. Six exact successful head-pinned PR checks from E8.2 and no Release status change from GitHub merging alone.
7. The unresolved live dependency, **actual authenticated live smoke**, and **separate release activation authorization** are blocking until real evidence.

Every output retains `production_activation=false`, `auto_trade=false`, `portfolio_mutation=false`, `chart_annotations_allowed=false`, `write_authorized=false`, `automatic_retry=false`, `automatic_rollback=false`. Even if all evidence booleans are asserted true, the diagnostic code always returns **`RELEASE_BLOCKED`** and **never performs a release**. Any future release requires a separately authorized, manually controlled process and verified runtime readback.

## 3. No authenticated production HTTP request in E8.3

The exposed Supabase plugin supports reading the deployed Edge Function, checking project health, and reading logs but **does not expose a function invocation mechanism with this Sidecar's authorized JWT plus the existing private `x-fwios-probe-token`**. Neither credential is disclosed or available through this workflow. Fetching publicly available project information or querying metadata logs is **not a substitute** for authenticated E2E.

No attempt was made to bypass JWT, use publishable/secret keys as token substitutes, expose a new endpoint, send a live manual request, or simulate a successful Production readback.

**Missing** before any authorized manual release: verified live source dependency resolution, authenticated live invocation through an approved actor/path, confirmed manual ATR/volume output sourced from the exact selected validated Bybit/OKX candles, retained v6 standard-path regression, and independent post-deploy hash/readback. These cannot be marked passed by fixture tests.

## 4. Explicitly out of scope

- No Backtest (`SKIPPED_BY_USER`); these are descriptive indicators, not an automated trading strategy.
- No Concurrency (`SKIPPED_BY_USER_UNRESOLVED`); no concurrent chart writers touched.
- No OpenMarket Operation ID / Timeout recovery (`SKIPPED_BY_USER_NOT_VERIFIED`); no chart-writing Recovery activated.
- No BOS/CHoCH automatic chart annotation, no provider-side Operation ID inference or timeline replay.
- No new Edge Function, DDL/table, Supabase cron, portfolio/price worker, Google Sheets update, trading, release flag activation or order.

**Status at handoff:** `CODE_RESEARCH_CI_VERIFIED` / `PRODUCTION_RUNTIME_MANUAL_SMOKE_NOT_VERIFIED` / `RELEASE_BLOCKED`.

## 5. Verification and controls

`node --test research/technical_analysis_sidecar/release/preflight_test.mjs` runs **17 synthetic and static-file source integrity tests** including reconstructing the original v6 Sidecar blob by removing the bounded proposed candidate patch, simulating Git blob tampering, auth and feature-gate failures, missing live dependency and missing true live E2E evidence. The tests may validate a code boundary; **they cannot authenticate a Production request**.

Current connected first-party service state must be rechecked immediately before any real future release. Any drift, missing dependency, unverified authentication or unexpectedly enabled feature must produce `RELEASE_BLOCKED`. GitHub merges and test passes are not Production activation authorization.
