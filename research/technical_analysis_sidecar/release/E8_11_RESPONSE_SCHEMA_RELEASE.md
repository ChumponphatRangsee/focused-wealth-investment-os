# E8.11 — Read-only BOS/CHoCH Schema Clarity Release

**Date:** 2026-12-07. **Status:** Candidate awaiting offline CI and production readback.

## User intent and scope

After supplying a real Supabase manual BOS/CHoCH `structure_preview.status=PREVIEW_READY` response, the user authorized continuing Cloud Drawing Writer preparation and fixing the stale top-level `structure_deployment` field. This is an **indicator response-only schema fix**, not permission to write chart drawings or make trading/accounting changes.

## Source

- Supabase Production Sidecar baseline expected `technical-analysis-sidecar-v1` **v8 ACTIVE**, SHA-256 `69e8748cfca5124c2fd4469c3a3613ae0b6634522d270e656157ed221de57632`, `verify_jwt=true`.
- New bundle `e8_11_schema_prod/` pins 17 unchanged source/type/test files byte-for-byte to E8.7 v8 release; **only one exact response branch** in `sidecar.ts` changes.
- `volume_atr_structure`: top-level `structure_deployment` is updated to `MANUAL_READ_ONLY_PREVIEW_READY_V6_NATIVE_UNAVAILABLE` if the existing `structure_preview.status=PREVIEW_READY` and ATR validation passed, or `MANUAL_READ_ONLY_PREVIEW_BLOCKED_V6_NATIVE_UNAVAILABLE` otherwise. `structure_native_engine_status=UNAVAILABLE_V6_NATIVE_ENGINE` explicitly retains the old underlying V6 native engine status.
- The original `frames[].structure.status=UNAVAILABLE` remains accurate because the V6 *native* frame engine was never implemented; the independent E8.6 `structure_preview` research engine is available on the read-only manual route.
- The original `volume_atr` endpoint continues to report its exact legacy field and the original Legacy endpoint's response is unchanged. JWT platform auth, probe token, Bybit/OKX provider validation and all safety flags remain unchanged. No new secret, permissions, chart API/DB/Cron calls or auto-trading. This is not a prediction/backtest or AI graphing activation.

## Gates
1. PR CI: byte-exact source parity, strict Deno typecheck and retained v8 regression fixtures + new schema tests.
2. Immediately before optional Production overwrite, recheck live Sidecar version 8, expected old SHA, JWT and project health, GitHub main merge SHA and exact bundle source; STOP on unexpected drift.
3. Deploy only `technical-analysis-sidecar-v1`, preserving `verify_jwt=true` and original secret path; read back new version/SHA and all surfaced file bytes. Do not invent a live authenticated smoke. No automatic retry/rollback.
4. OpenMarket Cloud OAuth and durable idempotency/recovery remain **BLOCKED**; do not start Cron or drawings from this release.

## Relevant external verification

Supabase supports Edge Function Secrets through the Dashboard without exposing credentials in source. Supabase pg_cron/pg_net are an option for future scheduling but **do not establish a server-owned OpenMarket OAuth token**, chart-only scope or an idempotent drawing writer.
