# FWIOS E8.0 — Volume, ATR14 & BOS/CHoCH Closed-Candle Context

**Scope: independent, code-only research module; NOT DEPLOYED.**

## Purpose
`volume_atr_structure.mjs` exports `summarizeClosedCandleContext({raw,tf,asOf,structure})`, a pure-function **read-only** formatter/calculator for 4H and 1D BYBIT_SPOT BTCUSDT. Caller supplies:
- One same-market and same-timeframe OpenMarket `points(TRADE_SIDE_AGNOSTIC_AGG)` response. This source is **not independently authenticated** by the module.
- A previously computed, explicitly bound `btc-structure-preview-v1` result from the pinned, **separate, Draft/unmerged** market-structure research engine (`market_structure.mjs`, GitHub revision `5fd1213a453a948585c1eee7bc9f6bec3e2f9e51`, blob `4a04ce7017b3f89e707f4ff28d6fe07e290b6e57`). The module does not import or deploy that engine.

## Method
- Refuses wrong venue/spot category, asset, timeframe, malformed or paginated rows, nonfinite OHLCV, gaps/duplicates, stale/future evidence, missing latest closed candles, and changed/mismatched structure provenance fields.
- Rejects using the currently **forming** candle for any metric; excludes at most one unfinished bar, and requires the last closed bar adjacent to the snapshot.
- ATR(14) = first true range high-low, subsequent max(high-low, abs(high-prevClose), abs(low-prevClose)); seed SMA of first 14 true ranges, then **Wilder** smoothing, native USDT units; ATR% is ATR / last closed candle price ×100. ATR is descriptive volatility only, not a stop-loss, signal or prediction.
- Volume ratio = latest **closed** bar's base volume divided by the mean of the **previous 20 closed bars**, excluding the latest; zero denominator yields `CONTEXT_PARTIAL` rather than a fabricated Infinity/signal.
- Validates supplied BOS, CHoCH, STRUCTURE_BREAK event timestamps, close price, level-break direction and volume ratio against the exact closed candle; independently verifies event fingerprints **only against supplied data**. CHoCH is **not a confirmed reversal**. Does not recompute pivot or market structure classification.
- Outputs `indicator_200_bar_gate_met` separately; 20–29 bars can be sufficient for *structure research* but not for the existing 200-bar indicator engine. `indicator_certification` remains `NOT_VERIFIED` even when the bar count passes.
- Fails closed when structure source/market/period/close mismatches; no cross-venue mixing, probability, confidence score, orders, chart operations, runtime polling, persistent raw OHLCV, connection, connector or local file IO.

## Live read-only diagnostic (2026-12-07, **snapshot example only**)
Read OpenMarket `BYBIT_SPOT BTCUSDT` 4H and 1D `points` plus pinned pure market-structure engine:
- Snapshot `2026-12-07T05:27:43Z`, input history clamped to approximately **719 hours** by the account's available data.
- 4H: 179 closed candles, ATR14 approximately **2090.71 USDT**, last closed volume / previous20 approximately **0.4603**, shape MIXED. An earlier bearish BOS and upward CHoCH were observed in event history; these do **not** certify a reversal.
- 1D: 29 closed candles, ATR14 approximately **4012.17 USDT**, volume ratio **1.0288**, shape MIXED.
- **This one-off example does not certify provider authenticity, historical reproducibility, actual on-chart indicator parity, prediction, strategy profitability, or 200-bar indicator readiness.** Results are not continuously refreshed.

## Test coverage
Run: `node --test research/technical_analysis_sidecar/context/volume_atr_structure_test.mjs`.
There are **19 synthetic Node.js fixture cases**: Wilder ATR, gap treatment, volume window, forming bar exclusion, fail-closed misbinding, BOS/CHoCH invariants, zero denominator, malformed candles, pending data, deterministic replay and safety flags. Passing tests does not prove live numerical chart display parity or strategy effectiveness.

## Release & safety
No runtime imports, adapters, writes, workflow schedule or cron. PR-triggered offline test workflow only.

`auto_trade=false`, `portfolio_mutation=false`, `chart_annotations_allowed=false`, `production_activation=false`, Shadow Automation OFF, Capital Lineage Production Activation BLOCKED; no auto-retry or rollback.

**OpenMarket operation ID / Timeout recovery remains `SKIPPED_BY_USER_NOT_VERIFIED` at the user's request.** This context module is independent of it. No chart drawing / Controlled Mutation is performed or authorized.
