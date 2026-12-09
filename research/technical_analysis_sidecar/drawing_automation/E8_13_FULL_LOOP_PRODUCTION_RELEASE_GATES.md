# FWIOS E8.13 — Full Loop Source → Structure → Planner → Guarded Writer

**Date:** 2026-12-07 Asia/Bangkok. **Status:** E8.13 code-only read-only integration candidate. No Supabase Cloud Writer or Cron deployed; no OpenMarket production draw. Adaptive Strategy and Paper Demo are out of scope by user request.

## Purpose and limits

User authorized proceeding toward an unattended Production Full Loop for *BTC Bybit Spot BOS/CHoCH drawing only*; explicit production release safety constraints remain:
`auto_trade=false`, `portfolio_mutation=false`, `shadow_automation=OFF`, `capital_lineage_production_activation=BLOCKED`. Never infer auth credentials, new chart events, an order, or permission to create new database objects.

## Current Production evidence

- GitHub baseline `main` before candidate: `5d51dc8bdac42ae49f3b0f59a5e8c5ec75accf89`.
- Supabase project `ysjbmeukwbfnxnwqchuq`, existing Sidecar `technical-analysis-sidecar-v1` **v9 ACTIVE**, `verify_jwt=true`, bundle SHA-256 `f0dd07f3fba30fa250f9e4a3075d2187f06f5aa8a22494bad4014b6e75a6195a`; `volume_atr_structure` route active in code. The user earlier supplied a real v8 `PREVIEW_READY` response; an independent live v9 JWT + probe request has **not** been proven through connector tools.
- OpenMarket named permanent workspace `Bff6ymmQ`, version 40, 4H/1D BTCUSDT BYBIT_SPOT, exactly two existing HorizontalLines (4H support/resistance). No authorized current new BOS/CHoCH event supplied, and no chart modification was attempted.
- Read-only database metadata queries returned **no named chart/drawing/journal/lease tables or chart/BOS/CHoCH Cron jobs** matching the queried patterns. They are not exhaustive authorization/absence proofs.
- OpenMarket connected ChatGPT MCP supports read/list/drawing, but is **not** an independently authenticated Supabase Cloud OAuth client. Independent data from provider integration descriptions suggests an OAuth Streamable HTTP MCP endpoint may exist at `https://mcp.openmarket.xyz/`, and an agent-token flow may exist in Agents. **This has not been authenticated or verified for an unattended Supabase service identity**. Do not invent or harvest tokens; only provision scoped OAuth/agent access through official provider and Supabase Secrets after separate authorization.

## E8.13 integrated source and decision gates

`full_loop.mjs` composes:
1. Require an injected **PINNED_V9_AUTHENTICATED_SUPABASE_READER** port pinned to the exact project/function and authenticated JWT + probe path. The port's booleans are adapter claims, **not cryptographic attestation**. A real independently authorized Cloud implementation is still required; the code refuses absent adapters and cannot fetch from user-supplied text directly.
2. Request exactly `{assets:['BTC'],manual_context:'volume_atr_structure'}`; never silently fall back to unauthenticated, stale or unsupported providers.
3. Validate Sidecar v9 root and structure contract, top-level `analysis_id` equality, Bybit-only BTC, 1D/4H matching close timestamp/counts, original read-only safety and explicit Research Preview vs Native Engine status.
4. Read named OpenMarket workspace and ALL existing drawings, then run the untouched E8.8 pure `planConfirmedStructureDrawings`. Only fresh confirmed last-closed 4H/1D BOS/CHoCH can produce bounded ADD_ONLY proposals, with no backfill, limited lines, no modifying user lines.
5. Default has no `release`; return **NOOP** or **READY_BUT_WRITER_DISABLED** with sanitized candidates, **no chart write**. When all future writer release controls are explicitly present, pass through the existing E8.9 `executeBoundedOnce`, which separately guards Cloud OAuth, durable journal/lease, no trade scope, one ADD max, readback and unknown-outcome quarantine. Fake-success CI is an *offline simulation*, not live chart verification.
6. E8.10 schedule gate is *still advisory-only* and always says `should_invoke_writer=false`. Nothing schedules this orchestrator in Production.

## Verification and stop gates

- CI runs Node syntax and test files for original E8.8/E8.9/E8.10 and new integrated E8.13 scenarios: missing auth port, source timeouts/invalid JWT HTTP statuses, source ID/provenance mismatch, chart outage/stale or conflicting drawing, NOOP on no new event, duplicate label NOOP, future real source readiness, mock-only one ADD readback and timeout quarantine, and forbidden `mcp:trade` escalation. **No real network calls or persistent writes from tests**.
- Before Production deployment of the Cloud orchestrator: (a) official provider-documented server-side OAuth and exact MCP tool names/transport with scoped credentials in Supabase Secrets, (b) successful live authenticated v9 readback, (c) authorized private-schema durable idempotency/fenced lease, (d) verified restart/double-worker race, ambiguous add response recovery and chart version collision behavior, (e) an eligible new genuine close-confirmed BOS/CHoCH canary, (f) per-release explicit approval for new Supabase Edge Function/DB schema/Cron and a kill switch.
- User intent to allow future Paper Demo is **not** an authorization to place demo/live orders. No strategy retuning, trading, chart annotations automatically enabled by this PR.

**Release decision:** Production Full Loop `BLOCKED_CLOUD_AUTH_AND_DURABLE_JOURNAL` until gates are independently verified. No silent loop activation.


## Operator direction — simplify release prerequisites (2026-12-09)

**Status: PROPOSED CONTRACT REVISION / ON HOLD, not an effective Production release.**
The operator requests removing release prerequisites that delay the chart-only main feature. Record the requested simplification here in the existing draft PR, without treating skipped verification as passed or superseding the active release contract before a valid revision is adopted.

Proposed deferred verification work:
- Extended offline/lab regression campaigns beyond the focused integration checks.
- Separate simultaneous-session contention demonstration (G3) before the first bounded chart-only integration attempt.
- Separate crash/restart and recovery drill before the first bounded chart-only integration attempt.
- Repetitive phase-specific readiness signoffs that do not add new live evidence.

These items are ON HOLD / NOT VERIFIED, not PASS. The proposal does not remove runtime atomic locking, unique event keys, fencing, durable pre-ADD dispatch, UNKNOWN quarantine, no blind retries, provider readback or durable COMMIT. It does not establish that any skipped tests are unnecessary for unattended operation.

Required functional and authorization boundaries remain: genuine authenticated chart-only provider identity with trade scope excluded; exact workspace Bff6ymmQ and Bybit BTCUSDT 4H/1D confirmed closed-candle source; live restricted-role authentication and durable Journal/COMMIT; bounded one-operation ADD-only with preservation of existing drawings; independent observation and fail-closed behavior; explicit operator authorization for deployment and automatic activation. No fabricated release flags, arbitrary provider identity, broker access, new database objects, price worker changes, portfolio mutations, or automatic trading.

Database roles and both password settings have been observed configured; DSN Secrets are user-reported provisioned, not live-authenticated. E841 COMMIT database API is deployed; verifier connection code remains in this draft PR. The remaining runtime assembly and provider-authoritative binding are implementation dependencies, not optional paperwork.

Until the revised contract is validly adopted and the actual functional and authorization dependencies are met, the existing active gates remain enforced, both native roles remain NOLOGIN, automatic drawing remains disabled, and E8.21 read-only scheduling remains unchanged. No activation or positive live receipt is claimed by this proposal.

## Simplified MVP V1 — operator direction and candidate contract (2026-12-09)

Operator requests one Supabase runtime for BTC Bybit Spot 4H/1D Analyze → Draw → Verify → Commit, using existing infrastructure. This draft records the requested contract revision and code path; it is not an activation receipt or a claim that authentication succeeded.

- Reuse current Sidecar source and planner, existing E836 ADD transport, E839 journal and E841 COMMIT, and existing E8.21 schedule after controlled cutover. One server invocation; separate least-privilege native writer/verifier DB connections, independent provider readback in the same runtime. No separate verifier service or new database objects required. No duplicate cron. Existing price jobs untouched.
- MVP release profile `SIMPLIFIED_MVP_V1` explicitly requires `mvp_release_adopted=true` in trusted server deployment config, with `concurrency_status`, `recovery_status`, and `extended_testing_status` each `DEFERRED_NOT_VERIFIED`. This replaces the separate test signoff gates only for this profile; legacy behavior remains unchanged. Never fabricate concurrency/recovery PASS.
- Required release prerequisites: actual provider credential-to-agent binding, effective mcp:read + mcp:chart excluding mcp:trade, fresh authorization, exact workspace Bff6ymmQ/Bybit BTCUSDT 4H/1D source, live TLS authentication of both native DB roles with restricted privileges, existing durable pre-dispatch/commit APIs and confirmed event dedupe, trusted explicit operator release, one ADD max with exact provider readback and durable COMMIT. Keep atomic claims/fencing/UNKNOWN quarantine and zero blind retries. Only a genuine new closed-bar event may draw; NOOP is valid, not proof of ADD.
- Existing E841 verifier reads provider independently and connects with its own DB role even in the same invocation. The same runtime has access to both secrets, so this is not separate-process security isolation. Operator accepts a simpler runtime design; no claim of process isolation or restart recovery proof.
- Production activation remains blocked until real auth, focused integration/type checks, deployment and actual scheduled evidence. No arbitrary or caller-supplied provider attestation, no secret output, no trading or portfolio mutation. Existing E8.21 read-only remains active until safe cutover. `auto_trade=false`, `portfolio_mutation=false`, `automatic_drawing=false` until release; Shadow OFF, Capital Lineage BLOCKED.

## Operator authorization — separate LOGIN from drawing release (2026-12-09)
Operator explicitly directs enabling both existing native database roles' LOGIN and activating chart-only automatic drawing. This supersedes the prior hold on LOGIN specifically: enable only LOGIN for fwios_chart_writer and fwios_chart_receipt_verifier, using existing credentials, retaining all existing least-privilege grants and role restrictions. Verify actual authenticated identities and role separation. No new role, credential rotation, database object or price/portfolio mutation authorized. Drawing activation is separately authorized, not proof that functional prerequisites passed; no invented provider binding, release attestation, or positive ADD/COMMIT. Continue to enforce actual provider identity/scope, durable dispatch and receipt verification, and automatic drawing remains disabled until the existing runtime can satisfy those prerequisites. Existing cron21 read-only remains unchanged until safe cutover. Record actual login and activation results.
