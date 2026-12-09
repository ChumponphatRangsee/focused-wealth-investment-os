# FWIOS E8.25 — Cloud Chart Writer Integration PREPARATION, Not Production Activation

Date: **2026-12-09 (Asia/Bangkok)**  
Scope: **unreleased Writer error-state hardening + COPY-only Journal port contract**. No Production mutation or OpenMarket ADD.

## 1. Actual authoritative preflight

- GitHub `main` pinned at `23741b44bb1677add25623735ca6791cbd8e39a7`, E8.24 [#204](https://github.com/ChumponphatRangsee/focused-wealth-investment-os/pull/204)/[#205](https://github.com/ChumponphatRangsee/focused-wealth-investment-os/pull/205) merged, nine real isolated PostgreSQL integration tests PASS. E8.23 previous Writer [#201](https://github.com/ChumponphatRangsee/focused-wealth-investment-os/pull/201) remains un-deployed; its `release` properties are adapter assumptions, not a substitute for provider-issued attestation.
- Supabase Production `ysjbmeukwbfnxnwqchuq` still has the **single existing** E8.17 private `fwios_chart_internal.drawing_journal` and `workspace_lease` storage. Production real workspace rows 0/0, no real Writer RPC, no Writer Cron, and no deployed Writer Edge. `fwios_chart_internal.e818_test_transition` is **test-only** and rejects the real workspace; E8.21 Read-only job 21 remains ACTIVE. **Never create a second Production ledger.**
- OpenMarket `Bff6ymmQ` BYBIT_SPOT BTCUSDT 4h+1d chart version **40**, original drawing IDs `976c16e352544ff49c156c5a60684c9d` and `565194a3873c435e964517d4bb448ada`. No drawing changed. OpenMarket connector's `chart_status.peerId` is the connected ChatGPT Agent identity, **not** the secret-held Supabase Cloud Agent Token identity.
- The relevant OpenMarket **Agent Token** is an Edge secret `FWIOS_E815_OPENMARKET_AGENT_TOKEN` (per the E8.15 source), not a Supabase `vault.secrets` entry. A read-only query of Vault names returned **zero** OpenMarket/Writer names, which **does not prove the Edge secret is absent**. No raw secret value was fetched, emitted or copied. Official Agent token-to-Agent/scopes introspection cannot be exercised by the available OpenMarket connector. Attempts to read the public `mcp.openmarket.xyz/llms.txt` and Agent console externally were inconclusive; do NOT replace provider-attested identity proof with a third-party article or with `tools/list` absence of trade tools.

**G1 status: `PROVIDER_SCOPE_BINDING_NOT_ATTESTED`.** Require independently verifiable **masked token ID**, issuing Agent ID, exact effective scopes (`mcp:read` + `mcp:chart`, explicitly no `mcp:trade`), revocation/rotation and server-to-provider identity linkage. Avoid exposing any token or JWT. A screenshot by itself does not prove the token currently stored by Supabase is the same token. Until proven, chart writer must stay blocked.

## 2. Important E8.17 schema mismatch fixed in unreleased Writer

The E8.17 `drawing_journal` constraint states:
`status NOT IN ('ADD_DISPATCHED','UNKNOWN','COMMITTED') OR dispatched_at IS NOT NULL`.

Previous E8.23 `writer.mjs` called `journal.markUnknown()` for both:
- **before provider call**: short/corrupt lease, second chart-read failure, abort-ack uncertainty, or `markDispatched` RPC timeout/invalid ack
- **after provider call**: `client.add()` ambiguous result, mismatched chart readback, failed commit

This could try to record `UNKNOWN` **without** a provider request, contrary to the canonical E8.17 constraint. It might fail to persist a quarantine or falsely imply an external side effect.

E8.25 changes:

1. New required `journal.holdPending` port for errors **before** a confirmed durable DISPATCH; only positive `{ok:true,status:'PENDING'}` is reported as verified PENDING hold. Absent/failed response → `STOP_FOR_REVIEW / PRE_DISPATCH_PENDING_HOLD_NOT_VERIFIED_NO_ADD`; no chart ADD and no false success.
2. A **timeout from `markDispatched`** may mean the DB committed the DISPATCH state but the reply was lost. Because **no OpenMarket ADD has been attempted**, no `markUnknown()` call is permitted. Return `STOP_FOR_REVIEW`, phase `DISPATCH_ACK_AMBIGUOUS_PROVIDER_NOT_CALLED`; PENDING/ADD_DISPATCHED (whichever actually persisted) are durable non-replayable unresolved E8.17 states. No blind retry.
3. Validate **`markAborted().ok === true`** before stating that the claim was aborted. Otherwise hold PENDING / STOP. A false ack is not a confirmed abort.
4. After an acknowledged DISPATCH and an attempted OpenMarket ADD, `markUnknown()` is appropriate for timeout/ambiguous add/readback/commit. The result carries `unknown_journal_verified` rather than silently claiming the DB accepted the transition.
5. No Chart Writer deployment. Existing E8.19/E8.20/E8.21 read-only chain does not provide any `release` object; Writer default is still disabled.

**No automatic replay of expired leases or UNKNOWN/PENDING**, no automatic delete/update, no broker methods.

## 3. E8.25 Journal Adapter: strict COPY-only bridge, not a Production connector

The file `e825_journal_port_candidate.mjs` is an **unreleased, intentionally incompatible port** that exercises the intended Journal transport contract in offline tests:

- Factory requires exactly `database='e824_lab_ci'` and `agentId='agent:e825-copy-test'`, with one injected `transition` callback. It does not import `fetch`, `@supabase/supabase-js`, OpenMarket, secrets or credentials. Any Production database, agent or missing transport returns `BLOCKED`.
- Port reports `kind='E825_COPY_ONLY_UNRELEASED_JOURNAL_PORT'`, `durable=false`, `atomicUniqueClaim=false`, `fenceEnforcedByWriter=false`; it **cannot pass the E8.23 Writer journal gate**, even if a malicious caller sets release booleans to true.
- Validates exact `Bff6ymmQ|BYBIT_SPOT|BTCUSDT|(4H|1D)|...:BREAK` event key, single `HorizontalLine`, chart pane match, text, anchor (13-digit ms and positive price) and style key allowlist, expected chart version and canonical numeric fence before invoking one injected lab transition.
- Maps one lab `RESERVE`/fence/expiry into a safe candidate port result; maps one lab `DISPATCH` with matching fence token only on exact ACK; maps only a positively confirmed **pre-provider `ABORT`**. Any malformed/dropped/mismatched response fails closed with no retry.
- `holdPending`, `markUnknown` and `markCommitted` **deliberately return BLOCKED** because E8.24 SQL has no independently released hold RPC or actual provider receipt/author readback. Never treat a synthetic lab COMMIT as a real OpenMarket drawing.
- This is contract development only. It **is not a deployable Production adapter** or a real live chart writer.

## 4. Outstanding gates before any Production Chart Writer

1. **Provider-attested token identity** and effective scope excluding all trading (G1).
2. **Operator-approved, least-privilege production private RPC** using existing E8.17 tables (NOT a new ledger); implement `holdPending`/reserve/dispatch/abort/unknown/commit with verified action/canonical payload hashing, restricted roles and no RLS bypass exposed to PUBLIC. A canonical durable payload or immutable evidence reference is still needed, as E8.17 currently stores the SHA256 hash but not full drawing intent.
3. **True independent Production source/agent** and real `chart_show/chart_drawing_list/chart_drawing_add` scope-bound tool transport. Current ChatGPT connector cannot certify Supabase's Agent Token. No arbitrary MCP tool calls, trading, update/remove or dynamic provider URLs.
4. Test actual multiple DB connections, backend death, **whole DB restart/failover** and provider-side ambiguous ADD readback/idempotency; provider chart add lacks visible CAS/idempotency receipt, which limits guarantees against outside human/agent edits.
5. Only after gate results PASS and separate user approval: **one authentic last-close eligible BOS/CHoCH canary**, at most one ADD, exact drawing ID/agent/anchor/version readback, durable journal COMMIT. An absence of fresh eligible events means NOOP.
6. Only later with separate written approval: optional automatic Writer scheduling and kill switch. **Existing E8.21 Cron job 21 remains permanently read-only** unless separately released by scope change.

## Release decision

```
E825_SOURCE_PRE_DISPATCH_PHASE_SPLIT = CODE_TEST_REQUIRED
E825_UNRELEASED_JOURNAL_PORT = COPY_ONLY
E825_REAL_PRODUCTION_JOURNAL_RPC = NOT_DEPLOYED
E825_PROVIDER_TOKEN_SCOPE_BINDING = NOT_ATTESTED
E825_CLOUD_CHART_WRITER = BLOCKED
E825_LIVE_CANARY = NOT_AUTHORIZED_NOT_EXECUTED
auto_trade = false
portfolio_mutation = false
automatic_drawing = false
Shadow Automation = OFF
Capital Lineage Production Activation = BLOCKED
```

**Track unresolved release gates in [Issue #202](https://github.com/ChumponphatRangsee/focused-wealth-investment-os/issues/202).**
