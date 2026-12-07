# FWIOS E8.7–E8.10 — Actual Production and Automation Release Receipt

**Date:** 2026-12-07 Asia/Bangkok. **Decision:** Manual E8.7 Sidecar v8 deployed. E8.8–E8.10 drawing/scheduler implementation **code-only and OFF** pending independent Cloud authorization and recovery evidence.

## 1. User intent

The user expressly approved proceeding with the proposed workflow for **automatic BOS/CHoCH drawings** in their OpenMarket BTC workspace, without needing a local computer. There is **no** authorization to broker trade, mutate portfolios, change price pipelines, switch asset/workspace, modify user-authored drawings, or activate Capital Lineage. The earlier Backtest skip is preserved for the research engine, not a waiver of concurrency and recovery controls for durable chart mutations.

## 2. Completed E8.7 Production deploy (actual write)

- Supabase project `ysjbmeukwbfnxnwqchuq`, Edge Function slug `technical-analysis-sidecar-v1`.
- Old v7: `ACTIVE`, `verify_jwt=true`, SHA-256 `39f9269e947d95f2d4226b505b1d499182a05cbdd549b360b84e74a4e2122d6d`.
- New v8: `ACTIVE`, `verify_jwt=true`, SHA-256 `69e8748cfca5124c2fd4469c3a3613ae0b6634522d270e656157ed221de57632`.
- GitHub PR #173 squash-merged to main at `7e51ab84c5753938f542f27c4a3df05ce4a140f5` after **5/5 PR CI PASS**. E8.7 pins all 17 E8.6 source/test files; `index.ts` changes only the explicit E8.6 read-only structure flag from `false` to `true`, preserving the existing ATR/Volume flag `true`.
- Deployed exactly **14 pinned function source and declaration files**, one Supabase `deploy_edge_function` call with `verify_jwt=true` and no credential copied/revealed.
- Post-deploy independent `get_edge_function` returned v8 `ACTIVE` and expected SHA-256 and JWT flag exactly. The 11 returned source files matched GitHub's pinned deploy bundle **11/11** byte-for-byte. **Three uploaded files were omitted from readback**: `openmarket_consistency.ts`, `v6_bridge.d.mts`, `structure_bridge.d.mts`. Missing from returned listing is neither proof of absence nor independent attestation that deployed file matches. Complete 14/14 source attestation is **NOT VERIFIED**.
- A real **authenticated v8** request (Supabase User JWT plus separately private `x-fwios-probe-token`) was **not executed by connected tools**. User-supplied v7 Legacy and ATR/Volume response bodies from 2026-12-07 are prior evidence, **not** v8 BOS/CHoCH functionality proof. Do not call live BOS/CHoCH verified until a real authenticated manual HTTP request is received and checked.
- The new v8 manual read-only request is `{"assets":["BTC"],"manual_context":"volume_atr_structure"}`. Bybit BTC Spot selected data only, with 4H and 1D bounded preview. OKX fallback yields BLOCKED for structure; no provider mismatch is disguised. The original BTC Legacy and `volume_atr` requests remain supported. No chart operations or orders inside Sidecar.

## 3. E8.8–E8.10 code-only writer and scheduler gate

- GitHub PR #174 squash-merged into main at `1810779f9885119cb5d13d21b17d55965416e767`, PR CI **4/4 PASS**. Offline Node tests reported **50/50 PASS** (some plan fixtures are imported in multiple test runners; this is a test-run count, not 50 independent integration proofs).
- `research/technical_analysis_sidecar/drawing_automation/plan.mjs`: strict allowlisted OpenMarket workspace `Bff6ymmQ`, BTCUSDT `BYBIT_SPOT` 4H and 1D, latest confirmed-close only, stable event key (without mutable rolling Analysis ID), no historical backfill, no interaction with protected human or unknown drawings, cap 4 HorizontalLines per pane, at most one candidate per pane, collisions and disagreements require review.
- `writer.mjs`: deliberately **disabled by default**, all ports injected. Requires external Cloud-owned OAuth client with `mcp:chart` but **not** `mcp:trade`; durable unique event journal with atomic fenced lease and explicitly verified Concurrency/Recovery before even one add. Recheck chart state and version immediately before writing, never update/remove, send at most **one ADD** per invocation, read back exact drawingId/anchor/author, and quarantine unknown results rather than retry.
- `schedule_gate.mjs`: UTC 4H bar close + 5–15-minute inspection window; 1D close at midnight UTC. **No Cron registered, no timer, no background job or writer invocation.**
- Current OpenMarket chart evidence at last read: workspace `Bff6ymmQ`, version **40**, permanent (not temporary/scratch), 2 panes: pane 0 BTCUSDT BYBIT_SPOT 4h and pane 1 BTCUSDT BYBIT_SPOT 1d, with **2 preexisting 4H FWIOS HorizontalLines**. Both remain untouched; no chart mutation was attempted in E8.7–E8.10.
- User-facing OpenMarket MCP tools connected to ChatGPT **do not prove** that Supabase Cloud has an independent OAuth identity/refresh and `mcp:chart` scope. The actual `chart_drawing_add` tool does not accept an atomic `expected_workspace_version` compare-and-swap; strict single-writer durable fenced journal and unknown-outcome recovery are therefore **mandatory** and remain **NOT VERIFIED**. There is no deployed Cloud drawing adapter, actual drawing or automation.
- No unverified OAuth access tokens were copied from ChatGPT or fabricated. No Supabase tables/functions/triggers or Cron jobs were added; do not create them without separate production release authorization and complete technical evidence.

## 4. Next unblock and operator action

1. **Live E8.7 manual smoke** in Supabase Dashboard Test with the user's securely held authorized JWT and `x-fwios-probe-token`, POST `{"assets":["BTC"],"manual_context":"volume_atr_structure"}`. Expect status 200 and `structure_preview.status=PREVIEW_READY` with matching original Analysis ID, Bybit BTC Spot, eligible 1D/4H last-close evidence; share redacted response body only. This is not an automated writer.
2. Establish a **separate Cloud-owned OpenMarket OAuth** session with chart-only scope and exact workspace permission (no trading), and prove unattended invocation and readback from the actual scheduled Cloud identity.
3. Test durable atomic event claim/fencing, lease expiration, restart recovery, ambiguous add timeouts, rate limits, unknown outcome reconciliation and dedup across two concurrent invocations. Do not treat no-offline-race tests as sufficient.
4. Confirm production permission for any new writable journal resources and Cron. Only then deploy an allowlisted writer and one-time live canary add/readback on an eligible newly confirmed event (not synthetic event prices), with ability to disable instantly and no automatic deletion.
5. Only after live canary and recovery gates pass, consider a single UTC 4H close + 5m recurring scheduler, with explicit no-retry on uncertain outcomes. No auto trading, no capital-lineage writes.

## 5. Final statuses
- `E8_7_DEPLOYED_ACTIVE_MANUAL_BOS_CHOCH_LIVE_SMOKE_NOT_VERIFIED`.
- `E8_8_DRAWING_PLANNER_CODE_ONLY_TESTED`.
- `E8_9_CLOUD_WRITER_BLOCKED_NOT_DEPLOYED`.
- `E8_10_SCHEDULE_GATE_CODE_ONLY_CRON_NOT_CREATED`.
- `auto_trade=false`, `portfolio_mutation=false`; the technical read-only Sidecar still reports `chart_annotations_allowed=false`. This is not contradictory: writing charts, once separately released, belongs only to the scoped Chart Writer, not the indicator engine.
- Shadow Automation=OFF; Capital Lineage Production Activation=BLOCKED.
