# FWIOS E8.15 — Supabase → OpenMarket Cloud Authentication READ-ONLY Probe

**7 Dec 2026 (Asia/Bangkok) · Status: scoped Cloud probe, default OFF.**
This is NOT a Cloud Drawing Writer, a Proof of mcp:chart entitlement, or approval for Automatic Drawing/Cron.

## Production baseline read before change

- GitHub main E8.13 pinned: 81f332254861f50172730b01ffde82b2552589f8.
- Supabase project ysjbmeukwbfnxnwqchuq ACTIVE_HEALTHY; existing technical-analysis-sidecar-v1 v9 ACTIVE, verify_jwt=true. Do not replace that function.
- Named OpenMarket Bff6ymmQ was live version 40; BTCUSDT BYBIT_SPOT 4h/1d and 2 prior HorizontalLines. Do not alter them.
- E8.14 PR #180 Draft code-only, durable database recovery not deployed. Writer, Cron and Capital Lineage Production stay BLOCKED.

## What E8.15 can prove

A separately deployed Supabase Edge Function with a server-owned credential can:
1. POST JSON-RPC MCP **initialize** to the allowlisted host https://mcp.openmarket.xyz/ using Bearer authentication.
2. Send initialized notification, run **tools/list** (one unpaginated page), reject any visible trade/broker/order tool and require chart_show + chart_drawing_list.
3. Read only chart_show and chart_drawing_list on **Bff6ymmQ**; compare Bybit BTCUSDT Spot 4H/1D, version and exact drawing membership.
4. Return sanitized classification only. No tool metadata prose, credentials, raw provider errors or JWTs are returned.

A successful chart read is NOT provider-attested scope verification. In particular, absence of a trading tool in tools/list is NOT proof that the token cannot access mcp:trade elsewhere. A scoped token must be verified in the official OpenMarket Agents console or via vendor-authoritative token introspection before any chart writer release. Tool-list visibility of chart_drawing_add is NOT an authorization or attempt to write.

The exact vendor OAuth/Agent Token transport is not authoritatively documented in sources accessible to this session; the probe assumes a Bearer token at a Streamable HTTP endpoint and **fails closed** if this path is unsupported. It never falls back to a broad browser OAuth session or another endpoint.

## Safety and secrets (must be configured outside chat)

Independent, isolated Edge Function name: **fwios-e815-openmarket-auth-probe**; verification gateway **verify_jwt=true**. Runtime also requires a separately generated operator secret; no token/secret was provided to chat or put in GitHub.

Set via Supabase Edge Function Secrets, never in source/GitHub/chat:
- FWIOS_E815_OPENMARKET_AGENT_TOKEN: chart-only server credential created in OpenMarket Agents with mcp:read + mcp:chart and NO mcp:trade.
- FWIOS_E815_PROBE_ACCESS_SECRET: random strong operator-gating value of 24+ characters.
- FWIOS_E815_PROBE_ENABLED: explicit string "true" only for a manual controlled read-only probe; default absent/false is inert.

When deployed but disabled, the function responds **PROBE_DISABLED** and does not call OpenMarket. Never turn it on based on offline tests alone. No cron invocation.

To invoke after provisioning securely, send an HTTPS POST with a valid caller authorization JWT and the independently provisioned X-FWIOS-E815-PROBE-SECRET header. Do not paste JWT/token/header values into the conversation. Restrict the caller/secret distribution; rotate after testing. This probe is **not** a production service authorization component for unattended writer operations.

## Release gates

- E8.15 code syntax/Node offline tests PASS; then isolated Edge deploy metadata readback and JWT true.
- For actual Cloud MCP read PASS, must run an authenticated invocation from the Edge runtime with the token actually provisioned and inspect sanitized result, verify OpenMarket workspace still unchanged.
- Provider-authoritative chart-only/no-trade scope check is mandatory separately.
- E8.14 durable journal, concurrency, recovery, Live Canary and Cron remain separate BLOCKED gates.
- No Trading; auto_trade=false, portfolio_mutation=false, Shadow Automation OFF, Capital Lineage Production BLOCKED.

## No write operations by probe

Never creates database tables/triggers/functions, never writes to holdings or pricing, never changes existing Sidecar, chart, drawers, indicators, account/portfolio, trading or Supabase Cron. Deployment of **this isolated Edge Function**, if separately approved, is a deployment only: it does NOT prove external authentication and is inoperative until its manually provisioned enable flag and secrets are present.

**Expected blocking status until configured: CLOUD_AUTH_NOT_VERIFIED.**

## Production deployment readback — 2026-12-07

- PR #181 merged at `da0c4a22e0ac575a44583a1d368c20e8dc67c89f`; CI 4/4 PASS, 16/16 offline tests PASS, Deno typecheck PASS.
- Isolated function `fwios-e815-openmarket-auth-probe` v1 is ACTIVE with `verify_jwt=true` and SHA-256 `7109730fa252979e43aa3c20633ce755dced5ee427251100353542e37f2585fd`. Both `index.ts` and `probe.mjs` surfaced on deployment readback.
- Existing Sidecar v9 remains ACTIVE. Workspace `Bff6ymmQ` version 40 / original 2 drawings unchanged. No chart Cron found by name filters.
- **Not executed:** an authenticated HTTP request from the Edge Function to OpenMarket. Secret values, Agent Token presence, and the actual enabling environment state are not readable through the available connector. The code defaults to disabled; do not claim that runtime env is certified OFF or that Cloud OAuth is already operational.
- **Cloud auth state: CLOUD_AUTH_NOT_VERIFIED.** Provider-signed/authoritative scope confirmation and a controlled read-only Cloud MCP smoke must occur before moving any E8.13 drawing gate.


## Failure triage — tools/list, reported from a real Cloud probe

- A user-supplied read-only Probe result was `NOT_VERIFIED` / `CLOUD_MCP_TOOL_DISCOVERY_FAILED_NO_RETRY`. This proves no successful tool discovery/readback, **not** that the Token is wrong or that a chart write occurred.
- The then-deployed v6 source caught every `listTools()` exception and erased the underlying reason. Available Supabase function logs show Edge invocations, but no outbound OpenMarket HTTP status or distinguishable transport error. Candidate causes include `tools/list` HTTP 401/403, 404/5xx, a timeout, JSON-RPC error, network failure, or full tool schema list exceeding the 160KB response cap. None has been independently verified.
- This code-only candidate changes **ONLY diagnostics**, keeps the same fail-closed `NOT_VERIFIED` / `CLOUD_MCP_TOOL_DISCOVERY_FAILED_NO_RETRY`, and adds one `tool_discovery_error_class` from a fixed allowlist. Never return a raw provider error, URL, token, Authorization header, full tool listing or response body.
- **No automatic retries**, no response-size threshold increase, no tool discovery bypass, no Chart Writer, no Cron. Offline mocked transport tests are not an authenticated Cloud proof.
- **DO NOT deploy from this PR without separate Production change approval and live source review.** After rollout, one separately authorized operator-invoked read-only test may return a safe failure class; immediately turn `FWIOS_E815_PROBE_ENABLED=false` again. Never provide credentials in chat.
- Until cause determined and official provider-scope audit performed, decision stays `CLOUD_AUTH_NOT_VERIFIED` and Full Loop Writer `BLOCKED`.
