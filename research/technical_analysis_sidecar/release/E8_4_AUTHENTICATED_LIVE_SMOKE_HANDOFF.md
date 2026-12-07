# FWIOS E8.4 — Authenticated Live Read-only Smoke Gate

**Date: 2026-12-07 Asia/Bangkok. Release state: BLOCKED / NOT DEPLOYED / NOT ENABLED.**

## Why this exists
The user has explicitly approved proceeding toward **Manual Read-only Indicator Production** without Backtest. This approval does **not** remove technical source-verification, authorization, audit or runtime readiness requirements. It does not authorize any broker trading, portfolio changes, automatic chart writes, Capital Lineage activation or Cron.

The existing GitHub E8.2 candidate is **not** deployed or enabled. Actual Supabase Production `technical-analysis-sidecar-v1` is **ACTIVE v6**, `verify_jwt=true`, bundle hash `295b133578bde7dca31f73bd6072a6eb387b936821ae0fcef0b4e0d96eb2095d` at the E8.4 check. The integrated v6 code and staged E8.2 candidate source differ; GitHub merge never deploys it.

The Live Supabase connector **cannot invoke** this function with the necessary combination of an authorized JWT **plus** the existing secret `x-fwios-probe-token`. Reading function metadata and logs is not invocation, and synthetic 12/12 handler and 17/17 preflight tests do not establish actual authenticated live functionality.

## What E8.4 provides
- A **manual-only** executable `authenticated_readonly_smoke.mjs`, which refuses to contact an arbitrary URL and requires the **exact pinned HTTPS Supabase Sidecar endpoint**.
- Requires a caller-authorized user JWT, existing private probe token and optionally a `sb_publishable_` API key in **the operator's secured environment**, never entered in a GitHub repo or ChatGPT conversation. Do not expose a Supabase service-role or secret key to this process.
- Explicit CLI flags required to send any request; without them, it exits without network access. No cron, workflow dispatch, background job or autonomous retries.
- Makes exactly **two read-only POSTs**: first the existing legacy `{"assets":["BTC"]}` response, then the candidate manual context `{"assets":["BTC"],"manual_context":"volume_atr"}`. Fails closed for unauthorized responses, incomplete source/provenance, unsupported manual mode, unverified original selected provider, and any mismatch of source `analysis_id` or venue between calls. The separate requests must refer to the same analysis identity; run in a stable candle interval.
- Verifies 1W/1D/4H legacy input quality remains **minimum 200 closed bars** and that manual 1D/4H return descriptive ATR14 and previous-20 volume with BOS/CHoCH **UNAVAILABLE**. Does not infer reliability of trading results.
- Prints **only safe diagnostic status, venue and timeframe names**. It does not print JWTs, probe tokens, original numerical result payloads, or raw OHLCV; no file persistence.
- Outputs `LIVE_READONLY_SMOKE_PASS` only upon authenticated, eligible live responses; **even PASS is NOT deployment authorization**. All safety booleans remain false.
- Runs **16 offline synthetic tests** using injected `fetch`, no real HTTP or production credentials, in PR-only GitHub CI.

## Private operator invocation (after source/dependency and release gates resolved)
From a trusted, private operator environment where secrets have already been securely injected:
```sh
node research/technical_analysis_sidecar/release/authenticated_readonly_smoke.mjs \
  --run-readonly-live-smoke --ack-existing-production-sidecar
```
Environment variables (do not echo them):
- `FWIOS_TA_USER_JWT` — authorized Supabase Auth JWT (not a publishable or secret API key).
- `FWIOS_TA_PROBE_TOKEN` — the existing separately provisioned application-level probe token.
- `FWIOS_TA_PUBLISHABLE_KEY` (optional) — optional standard public `sb_publishable_` key as `apikey`, never Authorization.

This task **does not run** the above command. These credentials are **not exposed by connected tools** and must never be pasted into this conversation, GitHub issues/PRs, logs or CI artifacts. The command currently cannot PASS because Production is still v6 and has no manual route; its intended execution is **only after a separately verified, authorized release process**. A 400/503 result is expected until the handler is deployed/enabled, not a reason to disable JWT or force a replacement.

## Non-negotiable Production gate / handoff
1. Independently verify the source and complete dependency list for deployed v6: `visualization_layer.ts` references `openmarket_consistency.ts` that the Supabase `get_edge_function` result does not list. A copy from **unmerged Draft PR #158** compiles a code candidate but **is not proof of deployment provenance**.
2. Re-check exact current deployed bundle SHA, function version, `verify_jwt=true`, unchanged legacy source contract, and a deterministic/reproducible full Edge Function bundle before replacing it. No blind retry.
3. Execute an authorized, guarded live **legacy** request with real identity (separate release actor); ensure no API regression and that all 3 frames pass actual provider checks.
4. Complete a controlled release verification path that can legitimately test **manual** mode against a deployed candidate before activating general Production usage, without reusing unrelated keys or disabling authentication. E8.3 remains `RELEASE_BLOCKED` until direct evidence is available.
5. After explicit separate technical release approval is reflected in a reviewed change, verify deployed exact file hashes and the authorized manual response; prove rollback path without automated rollback or production chart mutation. Record exact version, dependency provenance, trace evidence and readback.

**Not done:** no Supabase deploy, no function invocation, no auth bypass, no price worker/portfolio/Capital Lineage mutation, no chart drawing, no strategy trading, no automatic job.

**User-directed skips preserved:** Backtest `SKIPPED_BY_USER`; OpenMarket Operation ID and Timeout `SKIPPED_BY_USER_NOT_VERIFIED`; Concurrency `SKIPPED_BY_USER_UNRESOLVED`. `auto_trade=false`, `portfolio_mutation=false`, `chart_annotations_allowed=false`, `production_activation=false`, Shadow Automation OFF, Capital Lineage Production Activation BLOCKED.
