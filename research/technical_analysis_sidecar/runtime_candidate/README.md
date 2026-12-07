# FWIOS E8.2 — Authenticated Manual Read-only Sidecar v6 candidate

**Date:** 2026-12-07 (Asia/Bangkok). **Status:** GitHub code-only candidate, **NOT DEPLOYED**, **NOT ENABLED**; Production Activation remains **BLOCKED**. This is not a production release or a new Sidecar Edge Function.

## Verified baseline
Source copied directly and exactly (except one intentionally modified candidate file) from the connected deployed Supabase `technical-analysis-sidecar-v1`, project `ysjbmeukwbfnxnwqchuq`, **version 6**, `verify_jwt=true`, deployed provider bundle hash `295b133578bde7dca31f73bd6072a6eb387b936821ae0fcef0b4e0d96eb2095d` at the start of E8.2. It is a pinned read-only source snapshot; **do not treat it as a live deployment configuration**. The 8 copied live files are `index.ts`, `sidecar.ts`, `engine.ts`, `mtf_classifier.ts`, `integrity_diagnostic.ts`, `visualization_layer.ts`, `numerical_reference.ts` and `deno.json`. No tokens, keys or environment variable values were copied.

**Intended sole runtime-candidate differences:** `sidecar.ts` imports the E8.1 pure helper `../../context/v6_bridge.mjs` and has a default-disabled optional `manualContextEnabled:boolean=false` argument at the end of the existing `handler(...)` signature. Original `index.ts` is unchanged: it does **not** pass `true`. Existing routes, standard output, rate limits, signed input fingerprints, provider fallbacks, JWT gateway and probe-token check remain intact in the candidate.

## Request contract — DISABLED unless separately released
After existing v6 authentication, hypothetical **manual-only** exact request:
```json
{"assets":["BTC"],"manual_context":"volume_atr"}
```
- With default `manualContextEnabled=false`: returns HTTP **503** `MANUAL_CONTEXT_NOT_RELEASED` **before any price-provider fetch**, including when probe token was correct. No HTTP route was enabled.
- Invalid asset, extra key, raw candle field, missing/duplicate assets or unknown `manual_context`: HTTP **400** without provider fetch.
- Bad `x-fwios-probe-token`: existing HTTP **401** without provider fetch. Supabase `verify_jwt=true` remains an **external gateway guarantee requiring live verification**, not a capability simulated by synthetic tests.
- If later explicitly enabled in a nonproduction test, the path calls the **same v6 `analyzeAsset` code**, with **only** a request-scoped, in-memory `Client.observeInput` to capture quality-passing candidate inputs. The E8.1 `summarizeValidatedSidecarV6` helper selects **only the successful provider** and re-hashes all 1W, 1D, 4H original closed bars; compares v6 Analysis ID, indicator metadata and Wilder ATR14. Returns only 4H and 1D descriptive ATR/volume, never raw input bars, while 1W remains mandatory to match existing Analysis ID. Upstream failure or evidence mismatch yields 422 `BLOCKED`, not fabricated values.
- No network to OpenMarket and no cross-venue Bybit/OKX relabeling. No separate market-price work, cron, exchange orders, chart annotations, portfolio writes, Supabase data writes, retries or rollback. The existing v6 provider reads do not create broker orders.
- BOS/CHoCH remains `UNAVAILABLE`; the OpenMarket-specific structure engine is on **unmerged Draft PR #158** and no certified Bybit/OKX-native equivalent exists.

## Tests and interpretation
- `manual_context_test.ts` uses the **actual copied v6 `handler`**, mocked BYBIT/OKX public REST responses, synthetic valid 240-bar 1W/1D/4H frames, and injected local secret. Deno runs with **no network, database, environment or filesystem permissions**. It covers unchanged legacy response, auth-before-provider, disabled-by-default, exact schema, Bybit/OKX fallback, integrity route, data failures, and safety flags. The tests do **not** invoke the live Supabase function, know the actual JWT signing secret, or prove live E2E.
- The imported `v6_bridge.mjs` is canonical in `research/technical_analysis_sidecar/context/`; `v6_bridge.d.mts` is **type-only** and has no runtime effect.
- Strict Deno `deno check` now targets **the entire staged candidate entrypoint `index.ts` and test harness**, using a **separately sourced** `openmarket_consistency.ts`: the file was **missing from the eight-file Supabase v6 source listing**, but was found at **unmerged Draft PR #158** (commit `5fd1213a453a948585c1eee7bc9f6bec3e2f9e51`, blob `f2b5bb9216bb26c09ea155d8c201d885a28561be`). The branch's `sidecar.ts`, `engine.ts` and `visualization_layer.ts` match live v6 exactly; nevertheless the recovered dependency's deployment provenance is **NOT independently verified**. A successful **candidate bundle** compile is **not proof of source completeness/authenticity of the deployed bundle** and never authorizes a release.

## Release gate — not met
For a future authorized release, **do not** deploy from this relative-path research tree without reviewing packaging/imports. Recompare the entire current live v6 bundle, JWT configuration, secret boundary and checksums; require source identity parity, 100% relevant tests, actual authenticated live provider data, traceable manual response, no legacy endpoint regression, explicit feature flag enablement and independent readback.

**Release status:** `DEPLOYMENT_NOT_EXECUTED`, `MANUAL_CONTEXT_ENABLED=false`, `PRODUCTION_ACTIVATION_BLOCKED`. Never switch this based solely on a merged PR.

Backtest: `SKIPPED_BY_USER`. OpenMarket Operation ID/Timeout Recovery: `SKIPPED_BY_USER_NOT_VERIFIED`. Concurrency: `SKIPPED_BY_USER_UNRESOLVED`. No automatic trading/drawing and no Capital Lineage activation.
