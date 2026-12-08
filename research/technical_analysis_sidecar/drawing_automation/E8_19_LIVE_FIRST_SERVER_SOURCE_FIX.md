# FWIOS E8.19 — Live-first Sidecar + OpenMarket Cloud Read-only integration

**Date:** 2026-12-08, Asia/Bangkok. Related: [Issue #191](https://github.com/ChumponphatRangsee/focused-wealth-investment-os/issues/191).  
**Intent:** Resolve the misplaced chart-tab dependency and make an actual authenticated **read-only** Cloud preflight callable without a human OpenMarket browser tab. **No chart writer release**.

## Verified root cause

- OpenMarket `chart_read` returned `no_tab`, because that API requires a connected chart browser tab.
- OpenMarket `chart_show` + `chart_drawing_list` **already work without a tab** and show live `Bff6ymmQ` version 40, BTCUSDT BYBIT_SPOT 4h/1d, original two HorizontalLines unchanged.
- OpenMarket `points` 7d returns only 42 4H and 7 1D bars (including a forming bar), insufficient for the **200+ closed bars** required by `plan.mjs`. **Do not** lower the 200-bar threshold or use interpolated/fabricated BOS/CHoCH.
- Protected Supabase `technical-analysis-sidecar-v1` v9 bundle hash `f0dd07f3fba30fa250f9e4a3075d2187f06f5aa8a22494bad4014b6e75a6195a` is already ACTIVE and obtains selected Bybit closed-bar history independently of the browser. It requires a gateway-verified JWT plus `x-fwios-probe-token` kept server-side.
- Existing E8.15 Cloud MCP readback succeeded independently of ChatGPT for show/list. The exact Cloud token's provider-issued scope-to-identity binding is **still not fully attested** and **does not authorize chart writes**.

## Implementation

- `live_source_reader.mjs`: HTTPS fixed exclusively to `https://ysjbmeukwbfnxnwqchuq.supabase.co/functions/v1/technical-analysis-sidecar-v1`, POST body exactly `{"assets":["BTC"],"manual_context":"volume_atr_structure"}`, bearer JWT validated by the **Sidecar's existing verify_jwt=true gateway**, server-held `FWIOS_TA_PROBE_TOKEN` as second factor; 16s timeout, no redirects, no retries, bounded 1MiB JSON response; returns no token in result or logs. It composes the existing `runFullLoopCandidate` read-only path and **never supplies a release object**.
- `cloud_chart_reader.mjs`: server-owned OpenMarket Agent token from existing Supabase Secret; HTTPS pinned to `https://mcp.openmarket.xyz/`; bounded MCP tool discovery (8 pages / 250 tools) and fixed `chart_show` / `chart_drawing_list` only; refuses trade/broker tool visibility or invalid workspace snapshot. No tab data path.
- `live_preview_index.ts`: **new** Supabase Edge function candidate `fwios-e819-live-first-readonly` which should deploy only with `verify_jwt=true`. POST JSON `{}`, existing operator-secret header `x-fwios-e815-probe-secret` plus verified bearer JWT. The JWT forwarded by this trusted Edge code is the same caller credential verified at its gateway **and verified again by Sidecar**, never accepted from body. Uses existing Supabase server Secrets `FWIOS_E815_PROBE_ACCESS_SECRET`, `FWIOS_TA_PROBE_TOKEN`, `FWIOS_E815_OPENMARKET_AGENT_TOKEN`; no token provisioning or new secret values in repo.
- Outputs sanitized summary: `NOOP` if no eligible last-closed-candle BOS/CHoCH; `READY_BUT_WRITER_DISABLED` for authentic proposals (not chart changes); `BLOCKED` if credentials, response provenance, closed-bar count, chart membership, or any other gate fails. **Never** accepts arbitrary URL, ticker, tool name, chart ID, drawing ID, or write request from body.
- Uses existing `full_loop.mjs` + pure `plan.mjs`. It does NOT call `executeBoundedOnce` because no `release` flag or journal port is supplied. No Chart ADD/UPDATE/REMOVE, no Cron, no price/portfolio mutations, no broker API. The E8.18 synthetic journal RPC remains untouched and cannot target real `Bff6ymmQ`.

## Operator one-shot live request (only after deployment is independently verified)

Use Supabase Edge Functions console Test with:

- Function `fwios-e819-live-first-readonly`, `POST`, body `{}`.
- `Authorization: Bearer <valid verified user JWT>` (never disclose it to ChatGPT).
- `x-fwios-e815-probe-secret` from Supabase existing E8.15 operator secret, supplied **only** in the Supabase console.
- No request body keys, no credentials/URLs in the body.
- Preserve only sanitized status/summary and metadata; **do not** publish the operator token or JWT.

A 200 response with `NOOP` or `READY_BUT_WRITER_DISABLED` is a useful **actual live readback** but **not** a Writer/Recovery release. HTTP 503 `BLOCKED` means fail-closed; investigate status from allowed reason and logs without exposing secrets. If the client JWT is rejected, verify that the user's JWT is valid for the gateway, not a publishable key. Avoid disabling verify_jwt.

## Release boundaries

- No chart line is to be added in this phase without a separate real durable Journal/Lease adapter and source-backed new BOS/CHoCH. Do not count a backtest or research preview as a confirmed new event.
- Issue #191 remains OPEN until an actual authenticated **runtime** response has been read and a full chart writer's source/auth/storage gates are addressed.
- Provider-side idempotency/CAS, chart-only service identity, ambiguous ADD timeout recovery and actual 2-session concurrency remain unverified; automatic drawing/cron **BLOCKED**.
- `auto_trade=false`, `portfolio_mutation=false`, Shadow Automation=OFF, Capital Lineage Production Activation=BLOCKED. No broker orders.

**Evidence classification:** GitHub CI proves only source syntax/regressions; successful Supabase deployment readback proves code exists and verify_jwt is on; only a real authenticated runtime POST can prove end-to-end Sidecar+MCP live readback. Do not claim `SOURCE_AUTH_VERIFIED` on code tests alone.
