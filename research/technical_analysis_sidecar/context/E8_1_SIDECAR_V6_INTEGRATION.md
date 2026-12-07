# FWIOS E8.1 — Sidecar v6 Manual Read-only Bridge (Code Candidate)

**2026-12-07 (Asia/Bangkok)**. Status **CODE-ONLY CANDIDATE / NOT WIRED / NOT DEPLOYED / PRODUCTION ACTIVATION BLOCKED**.

## 1. Problem verified from actual runtime
Supabase project `ysjbmeukwbfnxnwqchuq` is `ACTIVE_HEALTHY`; Edge Function `technical-analysis-sidecar-v1` reports version **6**, `ACTIVE`, `verify_jwt=true`. Its deployed `sidecar.ts` reads **Bybit/OKX spot REST** candles with original identity/provenance and uses `Client.collect` to return validated 1W/1D/4H frames with a minimum **200** closed bars. `Client` already has an optional `observeInput(input:ValidatedInput)` hook that receives sanitized, frozen, in-memory bars only after quality and indicator calculations succeed. However the live HTTP `index.ts` handler does **not** pass an observer; the hook is not exposed and **no manual integration was activated**.

Existing `volume_atr_structure.mjs` (E8.0) expects a **real OpenMarket points envelope** and a **caller-supplied unmerged** `btc-structure-preview-v1` result. Never falsify provenance by re-labeling Bybit/OKX data as `BYBIT_SPOT` OpenMarket.

The candidate module `v6_bridge.mjs` accepts a matching `analyzeAsset` v6 output **plus** its selected provider's `ValidatedInput` values. This is a **prospective integration contract**, not a new endpoint and not a deployed substitute for the deployed sidecar.

## 2. What the bridge actually does
- Supports **BTC only**, both original `bybit` and fallback `okx`; never mixes venues and never downgrades an authenticated provider identity to a synthetic one.
- Requires a complete selected v6 `ta-context-v2` analysis with the 1W, 1D, 4H frames and original `PASS` quality. Preserves 200 closed bars minimum for **every** frame including weekly. It does not bypass v6 quality/freshness or change the 600-bar target semantics.
- Validates ascending, contiguous, closed, aligned OHLCV and original exchange snapshot; verifies the source identity, instrument, spot market, quote currency, indicator versions and normalized frame metadata.
- Independently recomputes v6 SHA-256 `ta-ohlcv-json-f64-v1` **dataset fingerprints** for all three selected frames, and the v6 `ta-analysis-sha256-v1` analysis ID, with v6's exact configuration and frame ordering. Correlation hashes are **not** cryptographic proof that the exchange data itself is authentic.
- Independently recomputes the v6 **Wilder ATR14** and checks it against the selected Sidecar v6 indicator output. Computes latest **closed** volume divided by the prior 20 **closed** bars, without including the latest in the baseline. Handles zero volume baseline with `volume_ratio=null`.
- Returns only 4H and 1D diagnostic context, never a price-prediction or executable trading signal. The unchanged weekly frame exists only for provenance and analysis-ID matching.
- **BOS/CHoCH remains explicitly `UNAVAILABLE`**: the market-structure engine is on unmerged Draft PR #158, is designed for OpenMarket source envelopes, and does not exist as a v6 Bybit/OKX-native fully verified/merged input. Do not represent it as produced, validated or deployed. E8.1 does not copy or repackage that candidate engine.
- All failure paths return `BLOCKED`, no drawing changes, no external network connection, no persistence or scheduling.

## 3. Required future integration boundary (NOT EXECUTED)
1. Revalidate the exact Production v6 source file contents, hash, auth and deployed release. The **source currently only exists as a Supabase-deployed function, not in GitHub main**; do not overwrite it blindly. No change to existing endpoint is proposed here.
2. Keep existing `verify_jwt=true` **and** the v6 `x-fwios-probe-token` secret hash authorization. Never create another public route, weaken JWT, log secrets, or accept caller-supplied arbitrary bars via HTTP. The pure bridge's `request_authentication` output is a *requirement*, not proof of auth.
3. Add an explicitly approved **manual-only, optional** observer exclusively *inside* an already-authenticated v6 request path. Keep it in-memory, bounded, and for exactly the selected validated provider/asset; never make `observeInput` active for all requests automatically.
4. Independently confirm v6 `dataset_fingerprint` and `analysis_id` parity plus the new bridge's strict 200+ bar gate, and require a real authorized on-demand run + readback. A fixture PASS is not an authenticated live endpoint test.
5. Introduce a separate, independently verified **Bybit/OKX-native** market-structure adapter (not fabricated OpenMarket identity), with **closed-bar confirmation** and explicit provenance, before showing BOS/CHoCH.
6. No deployment/cron/auto chart drawing/auto orders/Production activation merely because this research PR is merged. Separate release sign-off and actual runtime verification remain mandatory.

## 4. Verification
`node --test research/technical_analysis_sidecar/context/v6_bridge_test.mjs`: **19 deterministic synthetic fixture cases**, including exact hashes, Bybit and OKX, no market mixing, strict timestamps, no forming candles, zero-denominator handling, invalid ATR or close parity, minimum 200-bar gate, missing frames, and forbidden operations. All fixture-generated inputs, not a real live v6 request; **live v6 authenticated E2E NOT EXECUTED**.

Previous E8.0 read-only OpenMarket data observation remains independent of this bridge; it is not proof of Bybit/OKX numerical parity or production connectivity.

## 5. Safety and release
`auto_trade=false`, `portfolio_mutation=false`, `chart_annotations_allowed=false`, `production_activation=false`, `write_authorized=false`, `automatic_retry=false`, `automatic_rollback=false`, Shadow Automation OFF, Capital Lineage Production BLOCKED.

- **Backtest:** `SKIPPED_BY_USER`; this descriptive read-only context does not become a predictive strategy.
- **OpenMarket Operation ID/Timeout Recovery:** `SKIPPED_BY_USER_NOT_VERIFIED`; not a blocker for this purely informational work, **not** a PASS and not authority for chart writes.
- **Concurrency:** `SKIPPED_BY_USER_UNRESOLVED`; no atomic or concurrent-writer guarantees.
- **Production deployment:** **NOT EXECUTED**. No Supabase Edge Function replacement, new function, table, cron, or chart mutation.
