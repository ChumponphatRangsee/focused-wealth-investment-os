# FWIOS E8.7 — Manual-only BTC BOS/CHoCH Production Read-only Release

**Date:** 2026-12-07. **User approval:** proceed E8.7–E8.9, with automatic chart drawing as the requested goal; actual chart writer and scheduler must remain OFF until exact Cloud OpenMarket credentials, real authenticated readback, idempotency, concurrency and recovery are certified.

## Intended source and change
- Existing Supabase project `ysjbmeukwbfnxnwqchuq`, Edge Function `technical-analysis-sidecar-v1`, v7 `ACTIVE`, `verify_jwt=true`, SHA-256 `39f9269e947d95f2d4226b505b1d499182a05cbdd549b360b84e74a4e2122d6d` at initial check.
- E8.7 bundles the **exact E8.6 read-only source** merged by PR #171. `index.ts` differs only by making the existing explicit final parameter `structurePreviewEnabled=true` instead of `false`, with `manualContextEnabled=true` unchanged.
- Existing protected JWT validation is at Supabase platform (`verify_jwt=true`); application-level `x-fwios-probe-token` SHA-256 comparison remains unchanged and precedes all market provider calls.
- New authenticated manual POST body (user may send through Supabase Dashboard):
  `{"assets":["BTC"],"manual_context":"volume_atr_structure"}`
  The response should have original ATR/Volume fields plus `structure_preview` with status `PREVIEW_READY` from original verified Bybit BTC Spot closed candles (1D and 4H). If source selects OKX, response blocks the structure path, never falsifies Bybit output. BOS and CHoCH are descriptive delayed confirmed pivot-break heuristics, not certified trade signals.
- Existing authenticated POST `{"assets":["BTC"]}` and `{"assets":["BTC"],"manual_context":"volume_atr"}` remain byte-identical in handler implementation to E8.6. New path provides bounded recent break history and levels; no raw candle serialization in output and no chart writes.
- Copy of `market_structure.mjs` remains pinned to unmerged Draft PR #158 engine; its source is intentionally isolated. Not a merge of that draft PR.

## Safety, evidence and testing
- Offline source gate checks v7 pinned source compatibility and 17 E8.6 files byte for byte; Deno strict checks complete function + tests; offline fixtures verify 19 pure pivot/BOS/CHoCH cases, 12 legacy ATR/Volume cases, 8 new structure handler cases. No live JWT+probe authenticated E8.7 smoke has been performed in this source release.
- Absolutely no OpenMarket drawing access from this Edge Function; no chart read/write, no job, no scheduler, no database/portfolio/trading action. `auto_trade=false`, `portfolio_mutation=false`, `chart_annotations_allowed=false`, Shadow Automation OFF, Capital Lineage Production Activation BLOCKED.
- A successful deploy is *not* the same as verified Production functionality. After deploy read back exact version/bundle hash/JWT, compare returned files (some bundle module/type declarations might be omitted by the readback service), and require the user or a trusted authenticated actor to test the 3 request variants. Do not claim live correctness without response.
- Do not enable automatic chart writers merely because the user requested them: confirm an independent server-to-OpenMarket authorized connection, writer-specific allowlist scope, operational idempotency, no accidental deletion of user/unknown drawings and a bounded recovery process. `chart_annotations_allowed=false` in the Sidecar remains correct; writer authorization belongs in a separate future release.
- Previously skipped backtest, OpenMarket Timeout/Operation ID Recovery and Concurrency were skipped for read-only analysis, **not** automatically safe to skip for unsupervised chart mutations.
