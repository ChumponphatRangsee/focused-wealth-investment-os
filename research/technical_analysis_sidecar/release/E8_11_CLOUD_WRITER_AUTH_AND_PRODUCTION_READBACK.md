# FWIOS E8.11 — Actual Sidecar v9 Release, Cloud Writer OAuth/Recovery Blockers

**Date:** 2026-12-07 (Asia/Bangkok). **Status:** E8.11 response schema hotfix **DEPLOYED_ACTIVE**; independent Cloud OpenMarket Chart Writer and Scheduler **NOT DEPLOYED**. No trading and no chart mutation performed.

## 1. User direction and scope

The user authorized proceeding from a real v8 manual BOS/CHoCH read-only test toward independent OpenMarket Cloud Writer, safe lock/recovery and then scheduling, and to correct the stale outer `structure_deployment` schema. The user's existing ChatGPT OAuth-connected OpenMarket tool is usable inside ChatGPT but is **not** an exportable or independently verified service-to-service credential for Supabase Cloud.

Do not misinterpret that authorization as an instruction to bypass independent OAuth consent, create credentials in chat, make arbitrary DB/cron changes or draw without verified event provenance.

## 2. Actual Production write — v8 → v9

- Supabase project `ysjbmeukwbfnxnwqchuq`, existing function `technical-analysis-sidecar-v1`.
- Previous baseline v8 `ACTIVE`, `verify_jwt=true`, SHA-256 `69e8748cfca5124c2fd4469c3a3613ae0b6634522d270e656157ed221de57632`.
- GitHub PR #176 merged at `c078f5e51e0e470e827c6286586499829cdad35b` after 5/5 CI successful. Offline source parity **3/3**, retained original Deno tests **39/39** (12 legacy + 19 pure BOS/CHoCH + 8 structure handler), new response-schema tests **5/5**, strict Deno typecheck PASS. Total Deno **44/44** (offline).
- Exactly 14 pinned source/declaration files uploaded with one `deploy_edge_function` invocation, `verify_jwt=true`, no change to secrets and no trading/price/portfolio/DB/cron calls.
- Supabase responded **v9 ACTIVE**, SHA-256 `f0dd07f3fba30fa250f9e4a3075d2187f06f5aa8a22494bad4014b6e75a6195a`.
- Post-write separate `get_edge_function` returned v9 `ACTIVE`, `verify_jwt=true`, exact SHA; **all 11 files surfaced** by connector byte-identical to pinned GitHub source. The connector omitted `openmarket_consistency.ts`, `v6_bridge.d.mts`, and `structure_bridge.d.mts`; their inclusion in the deployed runtime cannot be independently source-attested from the returned file list, as in previous versions.
- Only one exact response branch in `sidecar.ts` changed: `{"assets":["BTC"],"manual_context":"volume_atr_structure"}` now explicitly reports `structure_deployment=MANUAL_READ_ONLY_PREVIEW_READY_V6_NATIVE_UNAVAILABLE` when the independent read-only preview succeeds, otherwise `...PREVIEW_BLOCKED_V6_NATIVE_UNAVAILABLE`; `structure_native_engine_status=UNAVAILABLE_V6_NATIVE_ENGINE` preserves the old native V6 truth. `frames[].structure.status=UNAVAILABLE` remains meaningful for V6 native, while `structure_preview.status=PREVIEW_READY` indicates E8.6 research preview. Legacy and `volume_atr` bodies are unchanged in code.
- **No real JWT + probe authenticated v9 HTTP smoke was performed** by the connected tools. A real v8 JSON supplied by the user on 2026-12-07 showed `structure_preview.status=PREVIEW_READY`, matching analysis IDs and 1D/4H 999 closed bars. It proves previous v8 response-body behavior, not independent v9 runtime HTTP correctness.

## 3. Cloud Writer OAuth feasibility — STOP / UNVERIFIED

- Live OpenMarket workspace `Bff6ymmQ` observed as version 40, pane 0 BYBIT_SPOT BTCUSDT 4h, pane 1 BYBIT_SPOT BTCUSDT 1d; **two original FWIOS HorizontalLines were untouched** before and after this task. Tool `chart_drawing_list` readback confirmed same two IDs.
- ChatGPT's OpenMarket connector can read/show/add/update/remove drawings as a user-authorized agent. However, these tools **do not advertise an operation to provision a separate Supabase Cloud OAuth client, hand over access/refresh tokens, verify server-to-server Streamable HTTP MCP endpoint reachability, or grant scopes**. Such credentials **cannot and must not be inferred or copied** from the connected user session.
- A real Cloud-owned client needs a provider-documented MCP URL, verified OAuth authorization server/resource metadata, registered callback, direct user consent for `mcp:chart` and `mcp:read` but NOT `mcp:trade`, an unattended-refresh mechanism, explicit writer identity and revocation/kill switch. Until the provider supports and authorizes that mechanism, **CLOUD_CHART_WRITE_UNAVAILABLE**.
- Supabase's official docs describe Edge Function Secrets and `pg_cron` plus `pg_net` for scheduling, but those features do not independently grant access to the unrelated OpenMarket provider. Never disable `verify_jwt` on the existing Sidecar to make a future Cron easier.

## 4. Durable atomic idempotency and recovery — NOT VERIFIED

- Read-only `pg_catalog.pg_tables` inspection for table names matching drawing/chart/lock/journal/lease in non-system schemas returned **zero** matching names. `cron.job` inspection for names matching drawing/chart/BOS/CHoCH/technical analysis returned **zero** rows. This does NOT prove arbitrary historical tables or jobs never existed; it indicates no obvious deployed production journal/recurring chart job under those names.
- The code-only E8.8/E8.9/E8.10 planner, guarded writer prototype and UTC window validator remain in GitHub `main` from PR #174, with **50/50 Node offline test executions PASS**, but no production durable `unique(workspace,event_key)` claim + fencing, no verified lease/restart races, no independently certified ambiguous result reconciliation, and no `chart_drawing_add` native expected-workspace-version CAS.
- Before production chart mutation, obtain explicit permission for any **new** durable journal SQL objects, identify their ownership and RLS/privilege rules, test simultaneous calls and lease fencing with real storage, recover unknown outcomes by OpenMarket `drawingId` list (never blind retry), verify only drawings authored by the FWIOS service identity are candidates for cleanup. Do NOT create chart writer SQL objects, new Edge Functions or Cron based solely on offline tests.
- A correct latest-confirmed-event planner may output **NOOP** with no recent BOS/CHoCH event; do not invent a signal merely to demonstrate drawing. The user's v8 Preview had no BOS/CHoCH confirmed on the most recent 2026-12-07 4H/1D closed candle.

## 5. Production activation gates (strict order)

1. Provider-confirmed **Cloud OpenMarket OAuth** with chart-only scopes and explicit user consent; independently demonstrate read-only `chart_show` from Supabase Cloud, with no credentials visible in GitHub/this chat.
2. Manually run v9 read-only `volume_atr_structure` via Supabase Dashboard, confirm authenticated response `200`, correct new structure fields, current Bybit-selected 1D/4H closed-bar provenance and matching original `analysis_id`; if data is stale, return blocked.
3. Implement production durable single-writer journal with separately authorized schema, unique idempotency key, lease/fencing, tested uncertain add-result recovery, readback and disable switch. Do not read unrelated portfolio tables.
4. Only after gates 1–3, test one **new, genuine, confirmed** BOS/CHoCH add to workspace `Bff6ymmQ` under actual Cloud writer identity; verify OpenMarket live `drawingId`, price, time, author, chart pane, exact event key and no duplicates across rerun. No edits to either original 4H support/resistance line.
5. Finally and **only after an explicit Production scheduler release**, create a bounded Cloud-only UTC 4H close + 5-minute Cron and independently verify operations. Uncertain outcomes require manual review; no implicit retry or auto order.

## 6. Safety and honest statuses

- `E8_11_V9_SCHEMA_DEPLOYED_ACTIVE / LIVE_AUTHENTICATED_SMOKE_UNVERIFIED`
- `CLOUD_OPENMARKET_OAUTH_NOT_VERIFIED`
- `DURABLE_CHART_JOURNAL_CONCURRENCY_RECOVERY_NOT_VERIFIED`
- `AUTOMATED_DRAWINGS_NOT_ENABLED`
- `SUPABASE_CHART_CRON_NOT_CREATED`
- `auto_trade=false`; `portfolio_mutation=false`; `chart_annotations_allowed=false` remains correct for the read-only Sidecar (separate future scoped writer). Shadow Automation OFF; Capital Lineage Production Activation BLOCKED.
- Backtest `SKIPPED_BY_USER`; historical OpenMarket Recovery `SKIPPED_BY_USER_NOT_VERIFIED`; live chart writer recovery remains a **mandatory independent release blocker**.
