# FWIOS E8.16 — Cloud Chart Scope Review and Controlled Drawing Writer Gate Plan

**Date:** 2026-12-08 (Asia/Bangkok)  
**Disposition:** `READ_ONLY_SCOPE_REVIEW_COMPLETE / WRITER_RELEASE_BLOCKED`. **Documentation-only proposal** — not deployed, no OpenMarket mutation, no Supabase DDL/Cron, no trading, no automatic writer activation.

## 1. Purpose and pinned authority

Continue from E8.15 Cloud MCP **readback** and the user's official OpenMarket Agent Tokens screenshot showing **Chart control** access. Define precisely what this proves and the remaining, ordered release gates for a strictly isolated, **BOS/CHoCH ADD-ONLY BTC Bybit Spot Cloud Drawing Writer**. No Paper Demo, Adaptive Strategy or broker trading in this phase.

Review pinned GitHub `main` at `87ca94fc15f18939293b538be9ecd4408ce5e86e`:
- `docs/CURRENT_STATUS.md`
- `research/technical_analysis_sidecar/cloud_auth_probe/E8_15_READONLY_CLOUD_AUTH_RELEASE_GATES.md` and `probe.mjs`
- `research/technical_analysis_sidecar/drawing_automation/E8_13_FULL_LOOP_PRODUCTION_RELEASE_GATES.md`, `writer.mjs`, `full_loop.mjs`
- `research/technical_analysis_sidecar/release/E8_11_CLOUD_WRITER_AUTH_AND_PRODUCTION_READBACK.md`
- PR #180 **Draft** at review: E8.14 durable journal/recovery **offline, not production**
- `research/technical_analysis_sidecar/recovery/E7_8_OPERATION_ID_TIMEOUT_EVIDENCE_AUDIT.md`.

These are source-controlled evidence and design contracts, **not** automatic production release approval.

## 2. Evidence classes and scope decision

| Evidence | Observed result | What it does **not** establish |
| --- | --- | --- |
| **USER_SUPPLIED_CLOUD_RESPONSE** | E8.15 response: `status=CLOUD_MCP_READ_VERIFIED_SCOPE_REVIEW_REQUIRED`, `reason=READBACK_OK_BUT_PROVIDER_SCOPE_ATTESTATION_NOT_AVAILABLE`, `workspace_version=40`, `drawing_count=2`, chart_show/list available, advertised trade tool count 0 | No provider-issued OAuth scope introspection, no live chart WRITE permission, no provider operation receipt |
| **PROVIDER_UI_SCREENSHOT** | User-supplied OpenMarket Agent Tokens page displays an Agent token with `Access = Chart control`, created 2026-12-08 | Without provider-confirmed identity/fingerprint binding, this screenshot by itself does not cryptographically establish that the exact server-side Supabase secret uses this Agent record; it also does not prove all hidden authorization paths |
| **USER_REPORTED_SECRET_UPDATE** | User reported replacing `FWIOS_E815_OPENMARKET_AGENT_TOKEN` in Supabase and subsequently provided successful E8.15 Cloud readback | Tool access cannot reveal or independently attest the Supabase secret value; do not reproduce or log it |
| **LIVE_READ_ONLY_OPENMARKET** | Named workspace `Bff6ymmQ` version **40**, BYBIT_SPOT BTCUSDT 4h/1d, original two `HorizontalLine` IDs unchanged | Chart listing is document-state evidence, not a durable server-side operation ledger or proof of future write safety |
| **SUPABASE_CODE_READBACK** | `fwios-e815-openmarket-auth-probe` ACTIVE, `verify_jwt=true`, same diagnostic-only bundle hash `7b40f0489535eaba5ea5d3dcdbdd75067d0eaa56c2d2e4d926a5ee1c5a961e78`; `technical-analysis-sidecar-v1` ACTIVE with unchanged E8.11 bundle hash | Version counters may increment independently and are not proof of scope or of live source integration |
| **LIVE_DB_METADATA_NAME_FILTERS** | No matching `drawing/chart/journal/lease/writer/lock` tables, no matching chart/OpenMarket/BOS/CHoCH Cron names in the inspected production queries | Filters are not exhaustive absence proofs; in particular there is no verified production atomic journal |
| **GITHUB E8.14 PR #180** | Draft, code-only in-memory journal and read-only recovery candidate | No durable PostgreSQL lock, fencing transaction or authenticated timeout reconciliation |

**Judgment:** `CLOUD_CHART_READBACK_VERIFIED` on user-supplied, runtime-correlated output; `PROVIDER_UI_CHART_CONTROL_OBSERVED`; `SUPABASE_TOKEN_BINDING_NOT_INDEPENDENTLY_ATTESTED`; `CLOUD_CHART_SCOPE_CERTIFIED=false`; `CLOUD_TRADE_SCOPE_EXCLUDED_CERTIFIED=false`.

The reported zero advertised trading tools is encouraging, **not** formal proof of absence of `mcp:trade` entitlement. The advertised `chart_drawing_add` proves *visibility*, not WRITE authorization, safe idempotency or successful drawing.

## 3. Guardrails unchanged

- `auto_trade=false`, `portfolio_mutation=false`, `chart_mutation=false` for the current probe; separate chart writer **disabled**. No broker APIs, account/portfolio/price mutations, Shadow Automation `OFF`, Capital Lineage Production `BLOCKED`.
- `FWIOS_E815_PROBE_ENABLED=false` was operator-reported **before the most recent successful Cloud Probe**, not confirmed after that run. The active Secret value cannot be independently read via connected tools. Operator must return/verify it to `false`; do not run the probe again merely for paperwork.
- Preserve existing drawing IDs `976c16e352544ff49c156c5a60684c9d` and `565194a3873c435e964517d4bb448ada`, and all human/unknown marks. No update/delete/rollback by automation.
- No Production DDL, migration, Edge Writer deployment, Cron creation, auto drawing or manual live canary is authorized by this review. Do not change v9 Sidecar source/indicators or pin a synthetic signal.

## 4. Ordered production release gates — all must be independent

| Gate | Required positive proof | Current status |
| --- | --- | --- |
| **G1. Cloud chart-only identity** | Provider-authoritative `Chart control` / `mcp:read` + `mcp:chart`, **no** `mcp:trade`, and an auditable binding from *the Supabase service credential* to the official Agent record, without revealing the secret in docs/chat; tested revocation and secret rotation policy | **PARTIAL**: screenshot + cloud readback, identity/scope binding not attested |
| **G2. Live source** | One explicitly authorized **read-only** `technical-analysis-sidecar-v1` call, `POST {"assets":["BTC"],"manual_context":"volume_atr_structure"}`, with valid JWT and independently held probe token; verify current 1d/4h close timestamps, provider, preview status, `analysis_id`, closed-candle consistency | **NOT VERIFIED** for deployed v9 equivalent bundle; no assumption from older screenshots |
| **G3. Immutable event proposal** | E8.8/E8.13 planner accepts only a new genuine **last-closed-bar confirmed BOS or CHOCH** from BYBIT_SPOT BTCUSDT 4h/1d; exact idempotency event key, one proposal per timeframe, existing drawings membership and label duplicate-check, max 4 HorizontalLines per pane | **CODE ONLY**, no eligible new event evidenced |
| **G4. Durable journal and recovery** | Separate approved private Postgres schema with unique event claim, workspace-wide atomic lease/fence, persistent PENDING/UNKNOWN quarantine, least-privilege authorizations, operator reconciliation ledger; **two-session concurrency**, restart, lease expiry, ambiguous add timeout and duplicate NOOP proven on a COPY/isolation environment first | **BLOCKED**: PR #180 draft offline only; no DDL authorization |
| **G5. Cloud Writer candidate** | Separate isolated service identity, explicit release flags and JWT/operator authorization, allowlist `chart_show`, `chart_drawing_list`, `chart_drawing_add` **only**, manual invocation, no chart update/remove or trade tool; pre-write fresh snapshot/version/membership and durable claim | **NOT DEPLOYED / BLOCKED** |
| **G6. Controlled LIVE canary** | Separate **explicit authorization** after G1–G5 and only on an authentic new event; **one ADD max** (no blind retry); verify exact resulting drawing ID, author, anchor/time/price, workspace version and committed durable journal record; rerun with same idempotency key must return DUPLICATE_NOOP. Missing eligible event ⇒ `NOOP` (never invent prices) | **BLOCKED / NOT EXECUTED** |
| **G7. Scheduler release** | Only after isolated canary, recovery drill and audit: separate release approval for tightly controlled UTC 4h-close +5m single-writer Cron with kill switch and reliable monitoring; no trade ordering | **BLOCKED / NO CHART CRON** |

**Important architecture limit:** OpenMarket's currently visible `chart_drawing_add` schema exposes no provider-side `expectedVersion` CAS, durable command receipt or explicit idempotency key. DB fencing guards **cooperating FWIOS workers only**; external human/agent edits can race between preflight and ADD. No amount of fake/offline test success eliminates this cross-system ambiguity. If provider receipt/reconciliation is unavailable, keep automatic production writer **BLOCKED** and limit any proposed canary to a separately approved manually observed operation.

## 5. Proposed no-write work sequence (authorized by this review)

1. Preserve provider UI screenshot and successful sanitized E8.15 response as **different** evidence classes. Reconcile Agent token ID / granted scopes with a provider-authoritative source if available, **without** pasting secret values or JWTs into ChatGPT or GitHub. If unsupported, record `SCOPE_IDENTITY_BINDING_UNVERIFIED` and halt promotion to G5.
2. Review PR #180 against E8.9 `writer.mjs` journal contract, add offline concurrency/recovery tests on an isolated COPY-only test environment after separate approval where persistence is involved. Never mistake in-memory tests for durable crash recovery.
3. Obtain a v9-authenticated live **READ-ONLY** source payload with real 1d/4h close provenance. If closed event absent, `NOOP` is the expected safe result.
4. Write/review a separate, least-privilege private-schema design and one-shot cloud-writer implementation proposal. Do not deploy, modify secrets, create schema/cron or perform OpenMarket ADD until separately approved and prior gates PASS.
5. Before an eventual canary, snapshot complete live workspace and drawing membership, acquire a durable unique/fenced claim, re-read and compare, authorize **one** permitted ADD under distinct Cloud Agent, then read back exact identity. Any timeout/unknown outcome ⇒ `UNKNOWN_OUTCOME_REVIEW_REQUIRED`, stop, quarantine; **never retry or auto-delete**.
6. After canary success, verify idempotent rerun `DUPLICATE_NOOP`; only then consider a separately approved Cron release. No automatic rollback of historical or unknown drawings.

## 6. Incident handling, isolation and minimum rollback

- **Stop switch:** disable any separately released Cloud Chart Writer invocation; keep Cloud Probe OFF. Never shut down unrelated price workers or mutate portfolio or trading state.
- **Unknown ADD outcome:** quarantine journal key and workspace for new writer requests until human review; inspect `chart_show` and full `chart_drawing_list` read-only; do not infer absence or success from a timeout or version change alone.
- **Identity mismatch, unexpected trade tool, permission ambiguity, older human mark, drawing version drift:** `STOP_FOR_REVIEW`, no add, no update/remove.
- **Actual reversible change:** automatic deletion is forbidden; recovery must preserve existing drawings and seek provider-authenticated reconciliation. Any cleanup requires independent authorization for precisely known service-owned IDs.
- **Operator safety:** Store token/JWT in provider/Supabase secrets only; never paste them into code/docs/chat. The test/prod deployment itself is not consent for drawing or Cron.

## 7. Final status and release decision

```
E8_15_CLOUD_MCP_READBACK = VERIFIED_BY_USER_RESPONSE_AND_LIVE_READ_ONLY_CORRELATION
E8_16_PROVIDER_UI_CHART_CONTROL = OBSERVED
E8_16_SERVER_TOKEN_SCOPE_BINDING = NOT_ATTESTED
E8_16_CLOUD_CHART_SCOPE_CERTIFIED = false
E8_16_CLOUD_TRADE_SCOPE_EXCLUDED_CERTIFIED = false
E8_14_DURABLE_CHART_JOURNAL = CODE_ONLY_DRAFT
E8_16_CONTROLLED_LIVE_CANARY = NOT_AUTHORIZED_NOT_EXECUTED
E8_16_PRODUCTION_CHART_WRITER = BLOCKED
E8_16_SCHEDULER = BLOCKED
AUTO_TRADE = false
PORTFOLIO_MUTATION = false
SHADOW_AUTOMATION = OFF
CAPITAL_LINEAGE_PRODUCTION_ACTIVATION = BLOCKED
```

This plan itself changes no Production runtime state. The next meaningful work is **scope identity attestation** and **offline durable-journal recovery evaluation**, not another OpenMarket chart write or MCP readback probe.
