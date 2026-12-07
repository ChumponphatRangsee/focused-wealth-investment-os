# FWIOS E7.8 — Provider Operation ID & Timeout Evidence Audit

**Date:** 2026-12-07 (Asia/Bangkok).  
**Scope:** Live OpenMarket **read-only** inquiry for named workspace `Bff6ymmQ`, plus review of provider-facing tool definitions, first-party connected skill descriptions, E7.4–E7.7 merged research, and the public Model Context Protocol specification.  
**Verdict:** **RESEARCH / READ-ONLY EVIDENCE REVIEW COMPLETE; AUTHENTICATED TIMEOUT RESOLUTION NOT VERIFIED; CONTROLLED MUTATION NO-GO; PRODUCTION ACTIVATION BLOCKED.**

No drawing command, workspace write, chart select, trading order, Google Sheets/Supabase mutation, automation, or scheduled job was executed during this audit.

## 1. Exact source baseline and trust classes

- GitHub `main` pinned at `f148705632136ad504c92a3d5a0075d471974d5a` (E7.7 PR #162 merged). E7.4 and E7.5 pure research functions are unchanged; E7.6 and E7.7 are documentation-only audits.
- Provider-specific source: current **connected OpenMarket tool descriptions and their full exposed input schemas** for `chart_drawing_add`, `chart_drawing_update`, `chart_drawing_remove`, `chart_drawing_list`, `chart_events`, `chart_show`, `chart_refresh`, `chart_status`, and `chart_drawing_schema`. The connected provider's `chart-actions` and `chart-actions-tool-drawing` skill markdown were inspected in E7.7. They describe behavior; they do not substitute for a new authenticated operation receipt.
- Third-party standard, **not an OpenMarket provider guarantee**: Model Context Protocol specification, *Overview / Base Protocol*, revision 2026-07-28: https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/docs/specification/2026-07-28/basic/index.mdx . The spec requires JSON-RPC request IDs to correlate requests and responses, and notes that SDK-local timeout exceptions are not assigned standardized server error codes. Neither statement establishes a persistent business-operation ID or a durable chart-commit receipt.
- Additional public web searches for OpenMarket-specific tool command idempotency/receipt/timeout interfaces produced **no independently authenticated, applicable formal response contract** for these named connected drawing tools. General MCP patterns, similarly named services and unofficial third-party articles **must not** be treated as an OpenMarket API guarantee.

**Evidence classes:** `DOCUMENTED_PROVIDER_BEHAVIOR`, `LIVE_READ_ONLY_SNAPSHOT`, `GENERAL_PROTOCOL_STANDARD`, `SYNTHETIC_TEST`, `ACTUAL_MUTATION_RECEIPT`, `INDEPENDENT_SERVER_AUDIT`. The last two **were not acquired** by E7.8. Do not silently promote an earlier class to an authenticated server commit.

## 2. Identity and correlation semantics

| Identifier | What this review establishes | What it DOES NOT establish |
|---|---|---|
| JSON-RPC / MCP request `id` | General protocol correlates one outstanding request with its response. It is a message transport correlation identifier. | Permanent provider operation identity; duplicate-suppression key; proof that a timeout reached or committed in the chart service. It is **not** the same as an application Operation ID. |
| `drawingId` | Document and drawing-list handle for an existing mark; an add is documented to return an ID when a line lands. | Identity of the request that originally added/updated/removed that mark; authenticated sequence of attempts; one-write-per-request guarantee. |
| Workspace `version` | Observed persisted document revision, and provider docs describe version increasing after chart changes. | Which operation caused a revision, who initiated it, whether multiple writers raced, or why old v39 became v40. |
| `authorKind`, `authorId`, `addedAt` | Endpoint-reported attribution and locally observed addition timestamp when that endpoint saw an add. | Authenticated, independent audit ledger or evidence that **this** timeout caused the mark. |
| `narration` | Optional human-readable input field available in connected add/update/remove schemas. | Provider-guaranteed immutable, unique operation receipt or idempotency key. |
| `sinceMs` | Filtering for drawing adds observed by the drawing-list endpoint, and recent edit events in the event endpoint. | Complete, durable, gap-free event history or operation result lookup by ID. |
| Idempotency key / durable operation ID | **No corresponding input or lookup action appears in the currently exposed drawing tool schemas/capabilities**; no authenticated server audit endpoint was established. | **Do not** claim the entire OpenMarket backend cannot support one. This is a scoped connector-level visibility finding only. |

For the currently exposed **add/update/remove input schemas**, E7.8 found **no explicit** `idempotencyKey`, `expectedVersion`/CAS precondition, `operationId`, or `receipt` argument. The mutating tool return type is generically `{data:any}`; descriptions document some response features without providing a reliable persisted operation-query contract. An application may have internal state or diagnostics not exposed here; these were **not verified**.

## 3. Live read-only observation (no new operation)

Named workspace `Bff6ymmQ`:
- `chart_show` and `chart_refresh`: both returned **version 40**, BYBIT_SPOT/BTCUSDT, panes 4h and 1d, original two drawing IDs unchanged.
- `chart_drawing_list(includeRemoved:true)` reported:
  - `976c16e352544ff49c156c5a60684c9d`, `addedAt=1796610483119`, pane 0, 41,858, support.
  - `565194a3873c435e964517d4bb448ada`, `addedAt=1796610487603`, pane 0, 60,745.8, resistance.
  - Both marks were reported `presence=live`, `authorKind=self` and an endpoint-known agent ID. This is not independent attribution.
- Controlled **read-only time-filter probe**:
  - `chart_drawing_list(sinceMs=1796610400000,includeRemoved:true)`: **both marks returned**, matching `addedAt` greater than the watermark.
  - `chart_drawing_list(sinceMs=1796610500000,includeRemoved:true)`: **zero marks returned**, matching `addedAt` below the watermark. An empty filtered list does **not** mean the drawings were deleted; unfiltered membership remained two.
  - `chart_events()`, `chart_events(sinceMs=1796610400000)`, and `chart_events(sinceMs=1796610500000)`: zero human/peer event rows and zero interruption rows in these responses.
- `chart_status`: session open, `pendingIntents=0`, `stateStale=false`, `hasStateSync=true`; last pane load evidence supplied **pane 1 only**. This is neither an authenticated operation receipt nor proof of loaded data on pane 0.

**Interpretation:** The drawing-list endpoint exposes two observed `addedAt` timestamps and filters those marks by `sinceMs`. The event endpoint did **not** return corresponding historical edit records. These APIs therefore provide **different evidence**, and the event response is **not established as a complete replayable operation journal**. This does not independently prove data was lost, that events were ever recorded there, or that any past action timed out.

**Historical ambiguity:** The earlier workspace transition from v39 to v40 remains **UNATTRIBUTED**; no provider operation receipt or causal log was identified.

## 4. Timeout / response-failure distinction

| Scenario | Evidence classification | Allowed action |
|---|---|---|
| `ok:true`, `drawingId`, `version` described in connected drawing skill | `DOCUMENTED_POSSIBLE_SUCCESS`; **not a new captured receipt** | No chart action. |
| Hypothetical received real success response but no independently authenticated server history | `REPORTED_SUCCESS_UNCORROBORATED` until separate readback; readback only proves observed document state | No automatic release. |
| Source-described `CLIENT_VALIDATION` pre-send error, **if actually received** | `CLIENT_REPORTED_NOT_SENT` bounded to that specific tool invocation | No blind retry or auto-repair. |
| Server `VALIDATION` error, **if actually received** | `SERVER_REPORTED_REJECTION`; preserve raw reason | No automatic retry. |
| Client/SDK-local timeout, broken transport, tool response missing or ambiguous | `UNKNOWN_OUTCOME`, irrespective of whether the drawing appears later | **STOP**; never replay automatically. |
| Server-response receipt unavailable but drawing present | `DOCUMENT_STATE_OBSERVED_CAUSALITY_UNKNOWN` | **REVIEW_REQUIRED**; do not claim that requested operation succeeded. |
| Drawing not visible after timeout | `NOT_OBSERVED_NOT_PROVEN_ABSENT` | **STOP**; delayed application may still occur. |
| Version changed or `authorKind` changed | `UNATTRIBUTED_CHANGE` | Preserve existing drawings; **REVIEW_REQUIRED**. |
| Events empty and pending intents zero | `NO_EVENTS_REPORTED_IN_QUERY_WINDOW` | Cannot upgrade to transaction success, cancellation, or no writes. |

No native timeout exception or authentic, scoped OpenMarket mutation receipt was generated or read as part of E7.8. In particular, the generic MCP request `id` must **not** be re-labeled `provider_operation_id`.

## 5. Readiness gate and decision

| Release precondition | E7.8 status |
|---|---|
| Provider drawing schemas, first-party descriptions and tool inventory reviewed | **PASS — DOCUMENTATION ONLY** |
| Time-filter behavior compared with actual existing `addedAt` values | **PASS — READ-ONLY OBSERVATION** |
| Saved-document state consistent, two existing drawing IDs | **PASS — BOUNDED READ-ONLY** |
| Server-issued unique and durable operation ID or server lookup | **NOT VERIFIED** |
| Idempotent command retry semantics, including response lost after commit | **NOT VERIFIED** |
| Authenticated, immutable, queryable command receipt / event sequence | **NOT VERIFIED** |
| Actual timeout followed by independent provider operation reconciliation | **NOT TESTED** |
| Atomic version/CAS or concurrent-writer safety | **SKIPPED BY USER — UNRESOLVED** |
| Disposable-workspace recovery drill + independent restoration | **NOT TESTED** |
| One-time manual Controlled Mutation on any workspace | **NO-GO; NO SEPARATE ACTION APPROVAL** |
| Production/automatic chart annotations | **BLOCKED** |

**Stop rule:** Read-only review has exhausted the currently available connector-level operation ID surfaces. A further repeat of the same workspace reads cannot create a missing authenticated server receipt. **The next meaningful dependency is provider-authored documentation or a directly exposed, authenticated operation-receipt/history endpoint.** Until that evidence is supplied, retain `UNKNOWN_OUTCOME` for timeouts and do not carry out any live drawing mutation as an experiment.

A future isolated, disposable-workspace single-command test would require **separate explicit authorization** after its safety prerequisites are independently met; no such permission is implied by documentation or GitHub merge.

## 6. Invariant safety gates

`auto_trade=false`; `chart_annotations_allowed=false`; `portfolio_mutation=false`; `production_activation=false`; `shadow_automation=OFF`; `capital_lineage_production_activation=BLOCKED`; `automatic_retry=false`; `automatic_rollback=false`; `write_authorized=false`.

This audit is limited to TA chart Recovery and does not alter pricing workers, production accounting, Dime screenshot handling, Capital Lineage testing/activation (Production Recovery remains `SKIPPED_BY_USER_NOT_VERIFIED`), GitHub deployment behavior or any historical transactions.
