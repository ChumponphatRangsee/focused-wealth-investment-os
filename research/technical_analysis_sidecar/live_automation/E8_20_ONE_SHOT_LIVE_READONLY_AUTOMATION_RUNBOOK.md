# FWIOS E8.20 — Automated One-shot **LIVE READ-ONLY** E8.19 Call

**2026-12-08 (Asia/Bangkok)**. User requested automating the previously manual E8.19 Supabase Edge Test. Execute **once** from Production PostgreSQL using `pg_net`, with a dedicated strong token in existing Supabase Vault. **No scheduled Cron, no broker/trading, no chart writer, no Price/Portfolio/Capital Lineage writes.**

## Auth model and source of truth

- E8.19 is already ACTIVE with `verify_jwt=true` and requires an operator-secret second factor. Do **not** disable or weaken E8.19's existing checks.
- New E8.20 is a thin service-to-service runner, isolated Edge Function slug `fwios-e820-live-readonly-once`, **`verify_jwt=false` only for this new endpoint**, and MUST compare `x-fwios-e820-runner-token` against a dedicated 256-bit random value stored at `vault.secrets.name='fwios_e820_runner_token'`. This follows official Supabase documentation: custom strong service keys are checked in the handler when the platform's JWT-only gateway is disabled for that handler. The new endpoint does not accept raw end-user JWTs or OpenMarket credentials.
- Exactly `POST {"mode":"LIVE_READONLY_ONCE"}` is accepted; caller cannot specify symbol, source, workspace, tool, chart line, URL, mode or schedule.
- E8.20 calls only the **pinned existing E8.19** `/functions/v1/fwios-e819-live-first-readonly` with `POST {}`, using the already-enabled **legacy anon JWT stored under the dedicated `fwios_e820_gateway_legacy_anon_jwt` Vault entry** as the least-privilege gateway credential, plus the existing server-side `FWIOS_E815_PROBE_ACCESS_SECRET`. It never outputs or logs either credential and cannot access a broker or chart writer. The first actual one-shot receipt `net._http_response.id=12209` returned HTTP 503 `INTERNAL_GATEWAY_CREDENTIAL_NOT_CONFIGURED` **before upstream E8.19 was called**; a compatible server-side service-role JWT was not established. This patch uses the independently verified **enabled legacy anon JWT** for the protected read-only gateway instead. If it is unavailable in the Edge runtime or the E8.15 operator secret is missing, **return BLOCKED**; do not disable E8.19 JWT gateway.
- The E8.19 function itself invokes the existing Sidecar selected Bybit source and Cloud OpenMarket **show/list only**, not `chart_read`, not 7-day partial-market `points` and never `chart_drawing_add`. E8.20 exposes only sanitized status, analysis identifier when verified, count of proposals/skips, and fixed safety flags. No raw JWT/probe/MCP token/source body or provider error stack is returned.
- Underlying runner uses `SUPABASE_DB_URL` and the existing vetted `npm:postgres@3.4.3` adapter to read its own token from Vault, without new database objects.

## Bounded release and runtime flow

1. Pin latest GitHub `main`, E8.19 production Edge source bundle, contracts, Vault name inventory and immutable `Bff6ymmQ` drawing IDs. The original two lines must remain unchanged. Do not touch E8.18 test-only Journal.
2. Review and merge E8.20 source after **Deno typecheck, no-network tests and unchanged Price Service CI**. GitHub tests are necessary, not runtime proof.
3. On Production, verify that `vault.secrets` **does not** already contain `fwios_e820_runner_token`; create it **once** using `vault.create_secret(encode(gen_random_bytes(32),'hex'), 'fwios_e820_runner_token', ...)` directly in PostgreSQL with the output limited to an existence flag/UUID. **Do not echo or copy secret contents into ChatGPT, GitHub, terminal logs or SQL query results**. No new tables/functions/triggers/Cron are authorized or needed.
4. Deploy **only the new E8.20 function**, with exact pinned GitHub `index.ts` and `e820_runner_core.mjs`, `verify_jwt=false` for the dedicated Vault-token guard. Separate readback must verify exact source bytes and function identity, without modifying E8.19.
5. Dispatch precisely **one** `pg_net` HTTP POST (not `cron.schedule`):
   - URL: `https://ysjbmeukwbfnxnwqchuq.supabase.co/functions/v1/fwios-e820-live-readonly-once`.
   - Body: `{"mode":"LIVE_READONLY_ONCE"}`.
   - Header: `x-fwios-e820-runner-token` generated **inside PostgreSQL from** `vault.decrypted_secrets`, not copied into the query response. Also `content-type: application/json`; no caller-supplied Authorization needed for this dedicated custom-auth endpoint.
   - Timeout: 60 seconds. Capture **only** the `net.http_post` request ID.
6. Read the **one** HTTP receipt from `net._http_response` by that exact ID (or log metadata), sanitize and report status, upstream status, reason, and charts/source reason, with **no network retries if receipt missing or ambiguous**. This is an actual live Cloud check only if E8.19 responds authenticated with `200 NOOP` or `200 READY_BUT_WRITER_DISABLED`; otherwise classify precisely the HTTP failure and stop.
7. Postflight: OpenMarket `Bff6ymmQ` still version 40 with its original two HorizontalLines; chart journal/lease entries remain zero; chart Cron remains zero; existing Price/Portfolio services unchanged. Production market observation count can change under its own independent price worker, so it is **not** frozen for this test.
8. Record actual live results in `docs/CURRENT_STATUS.md` and the Issue #191 thread. Do not claim that one live read-only success authorizes Writer/Canary, Trading, or automatic schedule.

### Operational controls

```
E820_RUN_MODE: ONE_SHOT_ONLY
E819_GATEWAY_VERIFY_JWT: true (UNCHANGED)
E820_CUSTOM_VAULT_TOKEN_AUTH: REQUIRED
E820_VERIFY_JWT: false (new custom-token endpoint ONLY)
TRIGGER: ONE net.http_post call from privileged Postgres
CRON: NOT_CREATED
NEW_PRIVATE_TABLES: NONE
OPENMARKET_WRITE_TOOLS: NOT_CALLED
auto_trade: false
portfolio_mutation: false
automatic_drawing: false
shadow_automation: OFF
capital_lineage_production_activation: BLOCKED
```

**Kill switch:** Do not schedule recurring calls. Revocation is possible by deleting/rotating **only** the new dedicated Vault secret in a separately reviewed operation; never change existing Price Automation token or E8.15/E8.19 operator secrets. If a request produces `UPSTREAM_AUTH_BLOCKED`, do not weaken JWT or operator checks. Inspect the specific documented result before any code fix, with a new approved bounded patch.

## E8.20 v3 — deterministic missing JWT Environment failure (2026-12-08)

- First real production HTTP receipt `pg_net #12209`: 503 `INTERNAL_GATEWAY_CREDENTIAL_NOT_CONFIGURED` **before** calling E8.19. A first fail-closed patch switched from service_role to the public legacy anon JWT. GitHub PR #195 merged and E8.20 v2 deployed.
- Second real receipt `pg_net #12210`: 503 `INTERNAL_ANON_JWT_NOT_CONFIGURED` **before** calling E8.19. Supabase Project public API-key metadata independently confirms `name=anon,type=legacy,disabled=false,jwtShape=true`, but the Edge Environment Variable `SUPABASE_ANON_KEY` is not available in that legacy JWT format. Never weaken `verify_jwt=true` on the existing E8.19.
- Safe fix: store a **copy of the enabled public legacy anon JWT** in a **separate** Supabase Vault secret named `fwios_e820_gateway_legacy_anon_jwt`. The JWT must be retrieved from the official Supabase `get_publishable_keys` API securely by server-side orchestration and passed into `vault.create_secret` without emitting the JWT in ChatGPT output, GitHub source, or runtime logs. This is an **anon role** API key (not service_role, not OpenMarket secret), for the E8.19 gateway only. The Runner reads it from Vault *only after* authenticating its own dedicated 256-bit service token.
- No new DDL/SQL functions, tables, triggers or Cron. Existing E8.19 `verify_jwt=true` and operator-secret checks are unchanged; Sidecar remains independently JWT+probe protected. No chart Writer is deployed.
- Both prior E8.20 responses are unequivocal failures **before external E8.19 invocation**; after this narrow patch passes CI, one more controlled one-shot invocation is allowed by user direction to fix actual Production failure. If E8.19 rejects credentials or there is an ambiguous timeout, **STOP rather than blind retry**. Neither `HTTP 200` nor `NOOP` enables chart writes or Trading.
