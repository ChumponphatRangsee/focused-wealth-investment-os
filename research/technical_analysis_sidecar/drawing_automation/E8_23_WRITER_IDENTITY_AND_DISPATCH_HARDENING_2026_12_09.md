# FWIOS E8.23 — Production Chart Writer pre-release hardening (CODE ONLY)

**Date:** 2026-12-09, Asia/Bangkok.  
**Disposition:** `WRITER_CODE_HARDENED / PROVIDER_SCOPE_NOT_ATTESTED / CLOUD_WRITER_NOT_DEPLOYED`.

User approved continuing development toward BOS/CHoCH automatic drawing after E8.22 real read-only Cloud monitoring and ChatGPT Alert scheduling. This work is **only** a source-level safety change and read-only Production audit. It is not consent to create drawings, approve a canary, deploy a write-enabled Edge function or authorize production SQL schema/privilege changes.

## Live audit (before code change)

- GitHub `main` pinned at `557f94bf1ddd1945812f2db0ada2b48b2ff79dbc` (E8.22 status). E8.21 read-only Cron job 21 remains active; E8.19/E8.20 Cloud read-only chain already verified 200 on real schedules. Never reuse that task as a Chart Writer.
- Supabase Production project `ysjbmeukwbfnxnwqchuq`: six existing Edge functions, **no deployed chart writer**, 0 live journal rows and 0 live lease rows for real `Bff6ymmQ`, 0 writer-named DB functions and 0 writer Cron. The sole `fwios_chart_internal.e818_test_transition` is intentionally operator-only and synthetic, **cannot** be repurposed for real drawings.
- OpenMarket `chart_show` and `chart_drawing_list` agree on real workspace `Bff6ymmQ`, version **40**, BYBIT_SPOT BTCUSDT 4h + 1d and two original HorizontalLines `976c16e352544ff49c156c5a60684c9d` and `565194a3873c435e964517d4bb448ada`, unchanged. ChatGPT's `chart_status` lists peer `agent:93b13870-1ed2-443e-b2d1-cdaf1e2a3e43`, **but that is the ChatGPT chart connector identity, NOT an independent binding to Supabase's secret-held OpenMarket Agent Token**.
- OpenMarket official tool schema for `HorizontalLine`: exactly one anchor, role `point`, epoch milliseconds `time`, positive price, and optional label/style. The schema exposes **no provider-side expectedWorkspaceVersion CAS** or durable idempotency key. `chart_drawing_add` tool visibility is **not** proof of effective chart entitlement or isolation from `mcp:trade`. A provider UI screenshot and a successful Cloud MCP chart read prove less than independently verified token-to-agent scope binding.
- PR #180 E8.14 `journal_model.mjs` and `recovery.mjs` remain an unmerged **offline** design. Existing E8.18 test-only DB function has synthetic successes and failed-to-prove true overlapping multi-backend concurrency, actual restart and receipt safety.
- Authenticated live read-only `NOOP` means **no eligible latest confirmed break at the last candle**, so no sample price or fabricated test drawing will be created.

## Security fix in existing E8.9 / E8.13 candidates

1. The future E8.9 `executeBoundedOnce` now rejects a release unless **independent provider scope binding**, **Cloud Agent identity match**, **trade-scope exclusion**, a **durable dispatch barrier** and **single-writer release approval** are explicitly recorded as positive, trusted server-side release evidence. The existing `client.scopes`/tool discovery properties remain necessary but **are not authority**; booleans in a client request or an adapter's own words cannot substitute for a provider-issued attestation or an independently audited release record. No production code supplies those release values today.
2. Future journal port **must** expose `markDispatched`, not just `reserve/markUnknown/markCommitted/markAborted`. The writer passes the exact expected action into reserve and dispatch for the DB to compare and persist immutably. After a fresh chart snapshot check, a **fenced, durable `DISPATCHED` ACK with matching fence token is mandatory BEFORE any `client.add`**. Missing/false/timeout/mismatched ACK → `UNKNOWN_OUTCOME_REVIEW_REQUIRED`, no chart ADD, no retry, quarantine. There is a renewed lease-time margin check immediately before dispatch.
3. E8.13 Full Loop now reports `writer_enabled=false` when the conditional Writer **blocks** despite a hypothetical release object, rather than incorrectly advertising enabled status. The real read-only E8.19 never passes a release object, so existing Production behavior remains unchanged.
4. Offline fake-port regression tests cover missing scope proof, no dispatch port, correct immutable action, rejecting/throwing dispatch, mismatched fence and release disable. These are **code tests**, not provider identity certification or race/recovery proof.

## E8.24/25 remaining independent release conditions

- **G1 — Provider identity:** Obtain official OpenMarket Agent record showing the *specific* Supabase-held Agent Token identifier (masked, not token bytes), `mcp:read`+`mcp:chart`, **not** `mcp:trade`; validate an auditable binding from the deployed secret to that Agent record by a trusted provider-authoritative method. A display name or the ChatGPT connector peer ID is not sufficient. Confirm supported token revocation/rotation. If no introspection/binding API is available, **BLOCK**; never send token into chat or diagnostics.
- **G2 — Production DB journal:** Create a separate approved, durable production SQL claim/dispatch/commit interface, without allowing anon/authenticated/PUBLIC access; immutable event key and payload hash, workspace-wide lease/fence monotonic claim, confirmed DISPATCHED before provider request, quarantine UNKNOWN even after expiry, strict state-dependent COMMITTED, no blind retries. E8.18 is synthetic-only. Test with actual two overlapping PostgreSQL sessions, real restart/timeout and outcome reconciliation. **No Production DDL in E8.23**.
- **G3 — Real Cloud adapter:** Isolate service-owned OpenMarket MCP credential and allowlist only `chart_show`, `chart_drawing_list`, `chart_drawing_add`; never permit Trading, chart update/remove or arbitrary tools/URLs. Independently attest token/agent and audit the effective granted scopes; do not reuse the user-facing ChatGPT connection.
- **G4 — Provider cross-system caveat:** Because OpenMarket's current chart add lacks provider CAS / durable idempotency, DB fencing cannot exclude human/other-agent edits between read and ADD. Even when G1–G3 pass, consider only one separately approved **manually observed controlled live canary** on a **real latest close-confirmed event**. No event means NOOP. Unknown provider result means persistent UNKNOWN and stop, not retry or automatic delete.
- **G5 — Recurring writer:** Only after canary, provider-authenticated drawing ID/author/anchor and journal commit, real recovery verification and separate written user release. Existing job 21 stays READ-ONLY forever unless separately approved architecture revision.

## Unchanged Production boundaries

```
auto_trade=false
portfolio_mutation=false
automatic_drawing=false
writer_enabled=false (Production)
chart_mutation=false (Production)
FWIOS E8.21 jobid 21=READONLY_ONLY
Shadow Automation=OFF
Capital Lineage Production Activation=BLOCKED
PRODUCTION_REAL_PROVIDER_ADD=NOT_EXECUTED
PROVIDER_SCOPE_BINDING=NOT_ATTESTED
DURABLE_REAL_JOURNAL=NOT_DEPLOYED
RECOVERY_READY_FOR_CONTROLLED_CANARY=false
```

**Next safe step:** independently establish an OpenMarket provider-authoritative Agent Token scope/identity binding (without revealing tokens) and review an E8.24 database/Cloud adapter design; do not deploy it until user approves actual DDL/release boundaries.
