# FWIOS E8.6 — BTC BOS/CHoCH Read-only Integration Candidate

**Date:** 2026-12-07 Asia/Bangkok. **Scope:** Code-only, OFFLINE candidate. **Production remains Sidecar v7**, BTC Manual ATR(14)/Volume active in code, JWT and the existing probe-token boundary intact. **BOS/CHoCH is NOT deployed, NOT activated, and not a validated trading signal**. No automatic or manual chart writes are made by this adapter.

## User direction
After supplying a successful Manual ATR/Volume and legacy BTC Sidecar sample with matching analysis IDs, the user authorized continuing into the suggested next task: **BOS/CHoCH Engine Read-only integration and tests without Automatic Drawing or Auto Trading**. The prior E8.5 Production overwrite authorization applied to the ATR/Volume release; no new v8 Production overwrite is inferred from the shorter follow-up.

## Source, trust and provenance
- Supabase production `technical-analysis-sidecar-v1`: v7 `ACTIVE`, `verify_jwt=true`, bundle hash `39f9269e947d95f2d4226b505b1d499182a05cbdd549b360b84e74a4e2122d6d`. Provider-sourced authenticated Manual ATR/Volume JSON from 2026-12-07 was supplied by the user; it is NOT a BOS/CHoCH test.
- The E8.6 Sidecar file starts as byte-for-byte copies of the pinned E8.5 code (GitHub main at `18c05fc6885eb41674372de38e32c10987f5cb08`); only the explicit opt-in structure request branch and a new final default-off argument are added. `index.ts` keeps the E8.5 Manual ATR/Volume flag `true` and sets E8.6 Structure flag `false`.
- `market_structure.mjs` (Git blob `4a04ce7017b3f89e707f4ff28d6fe07e290b6e57`) and `market_structure_test.mjs` (Git blob `52846a5c748bebeb324c70359ae573a0407a5a10`) are exact source snapshots from **still-unmerged Draft PR #158**, revision `5fd1213a453a948585c1eee7bc9f6bec3e2f9e51`. They are a **heuristic research reference**; copying them here does NOT merge the rest of PR #158 or validate a provider-native structure feed.
- Existing E8.1 `summarizeValidatedSidecarV6` must complete with the original selected provider's three validated candle fingerprints, indicator parity and `analysis_id` before `summarizeVerifiedStructure` is permitted to run.
- Structure currently supports **BTCUSDT BYBIT_SPOT** only. If the existing v7 selected-provider fallback chooses OKX, the structure-only result is **BLOCKED** (HTTP 422 in offline fixture), while the original `volume_atr` endpoint remains unchanged and supports OKX.
- The original research engine required OpenMarket-shaped points and data provenance, whereas the v7 sidecar has Bybit/OKX internal validated closed bars. The new in-memory adapter converts *only* the original captured, verified Bybit bars into the engine's expected data structure without making any OpenMarket call or claiming independent OpenMarket evidence.

## New HTTP request contract (candidate ONLY)
- `POST {"assets":["BTC"],"manual_context":"volume_atr"}` stays backward-compatible with Production v7.
- `POST {"assets":["BTC"],"manual_context":"volume_atr_structure"}` is **gated** behind `structurePreviewEnabled:boolean=false` in the handler and explicitly `false` in candidate `index.ts`. If disabled, returns HTTP 503 `STRUCTURE_PREVIEW_NOT_RELEASED` before any provider fetch.
- With injected `structurePreviewEnabled=true` **only in synthetic tests**, verifies 1W/1D/4H original request-scoped selected Bybit candles; the response adds `structure_preview` for **1D and 4H**, showing bounded recent confirmed-close break events, up to four nearest levels and counts of confirmed/pending pivots. Not all pivots, raw bars or full event history are exposed.
- Each BOS/CHoCH item is strictly **a descriptive candle-close heuristic** based on delayed confirmed strict pivots, not evidence of market maker intent or a confirmed reversal. No forecast, stop/target, position sizing, strategy scoring, broker order, provider-authenticity claim or OpenMarket chart sync.
- All safety flags remain false. In particular `chart_annotations_allowed=false`, `production_activation=false`, `auto_trade=false`, `portfolio_mutation=false`, `write_authorized=false`, `automatic_retry=false`. Shadow Automation OFF, Capital Lineage Activation BLOCKED.

## Tests and release gates
- `source_contract_test.mjs`: pinned source parity and only expected changes to the Sidecar and disabled candidate entrypoint; no chart connector operations.
- `structure_bridge_test.mjs`: fake selected-source input parity, wrong venue/provider, snapshot drift, missing/duplicate/uncosed candles, invalid bars, no raw bars in public output and no writes.
- Pinned `market_structure_test.mjs`: confirmed pivots, BOS/CHoCH generation, wick-only rejection, strict delayed confirmation and safe drawing-planner proposal behavior (planner **never invoked** by HTTP candidate).
- Original `manual_context_test.ts`: unchanged 12 offline v7 HTTP behavior cases.
- New `structure_preview_test.ts`: candidate route default disabled, Bybit success, OKX blocked, auth before provider, legacy and volume route compatibility, fail closed on invalid input.
- Strict Deno type checks and PR-only CI must pass. **No live authenticated v8 call** has occurred, no source bundle deployment or Supabase mutation, no chart drawing, no worker/cron/portfolio modification.
- **Backtest `SKIPPED_BY_USER`; OpenMarket timeout/operation-id recovery `SKIPPED_BY_USER_NOT_VERIFIED`; Concurrency `SKIPPED_BY_USER_UNRESOLVED`.** These remain explicitly unverified and are not silently changed.

**Release:** A separate controlled E8.7 request should confirm deployment and authenticated live readback, verify the selected provider is Bybit with the original dataset fingerprints, review external consumers, and only then consider setting E8.6 Structure flag true. PR merge alone is not Production activation approval.
