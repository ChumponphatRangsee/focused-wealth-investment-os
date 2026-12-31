# E8.26 — Provider attestation and durable journal readiness (DESIGN ONLY)

2026-12-09 Asia/Bangkok. Based on main 9216b3e6575eae7bff001b42ccadeaa9c295d8b5, PR #206 and open Issue #202. No Production DDL, RPC, deployment, chart mutation or canary authorized by this document.

## Independent read-only preflight

- Cron 21 active, schedule `7 0,4,8,12,16,20 * * *` UTC. Four succeeded enqueue runs 19547, 19548, 19549, 19556; latest 00:07 UTC / 07:07 Bangkok. HTTP outcome is not inferred from enqueue success. Earlier E8.22 records HTTP 200/NOOP for latest slot.
- OpenMarket workspace Bff6ymmQ v40, BTCUSDT BYBIT_SPOT panes 4h and 1d, original drawing IDs 976c16e352544ff49c156c5a60684c9d and 565194a3873c435e964517d4bb448ada unchanged.
- Private schema fwios_chart_internal contains exactly drawing_journal and workspace_lease, both RLS and FORCE RLS. All four journal rows and three lease rows are synthetic workspaces; real Bff6ymmQ counts 0/0. Only schema function e818_test_transition (not a Writer). Six existing Edge functions, no Chart Writer.
- No trustworthy provider metadata for the actual Supabase-held E8.15 token was available. Public metadata lookup did not yield an accessible authoritative introspection contract. Connected ChatGPT chart read is not evidence of that credential's scope. G1 NOT_ATTESTED.

## G1 acceptance protocol (not executed)

Provider must attest the exact server-held credential's non-secret ID, owning account/agent ID, effective mcp:read and mcp:chart and absence of mcp:trade, expiry/revocation status and intended workspace permission. Evidence must bind the deployed secret to the attested token, e.g. supported provider identity endpoint called with that secret inside an independently approved read-only cloud probe; return sanitized metadata only. Do not invent an endpoint, export a token, use a trading call as a negative test, infer permission from tool visibility, or accept a screenshot alone. If provider lacks supported identity/scope proof, STOP. New credential setup/rotation requires separately approved private operation. G1 cannot be satisfied by this document.

## G2 observed schema gap

The existing journal stores event_key, workspace_id, is_test, status, fence_token, expected_workspace_version, lease_expires_at, chart_index, agent_id, payload_sha256, dispatched_at, drawing_id, confirmed_workspace_version, incident_reason and timestamps. It has no full canonical action or authenticated receipt payload. A hash alone cannot reconstruct the intended anchor, price, tool, text, engine/data fingerprint or provider outcome after process loss. Do not claim durable full lineage from the existing hash or lab-only bridge.

Proposed for separate review: extend only the existing private journal, no duplicate ledger. Store a versioned immutable canonical action (JSONB or canonical UTF-8 bytes with a versioned deterministic encoding), provenance of closed candle/event and pinned engine, and sanitized provider receipt evidence or its durable reference. Bind all to the hash and authenticated agent/workspace. Never store credentials. No fabricated backfill; existing synthetic rows remain isolated. New live rows require complete evidence. Define migration and permissions only after explicit approval. Validate encoding/hash consistency across JS and SQL with golden vectors; JSONB reserialization alone is not a canonical hashing specification.

## Proposed RPC contract, not implemented

All transitions use server-authenticated fixed workspace/pane/agent policy, unique event key, workspace row lock before journal row lock, database clock, monotonic fence and atomic status/lease update. No client-provided arbitrary schema, URL or SQL. No exposed public/anon/authenticated EXECUTE; design a least-privilege private invoker path, review role grants and forced RLS, verify access before release. Never reuse synthetic RPC. Each call returns explicit ACK with matching event_key, fence, action hash and status after transaction commit; ambiguous transport ACK is not success.

| Operation | Preconditions | Durable result | Failure |
|---|---|---|---|
| RESERVE | G1–G4 release configuration, approved one-event intent, no unresolved workspace claim; exact immutable event/action | PENDING; lease/fence created atomically | duplicate COMMITTED exact match NOOP; unresolved or mismatched STOP |
| HOLD | PENDING, matching fence and hash; pre-dispatch failure | PENDING remains quarantined, reason recorded | STOP without claim of persisted hold |
| DISPATCH | PENDING, sufficient DB-time lease margin, matching identity/fence/hash, fresh chart check | ADD_DISPATCHED + dispatched_at before provider ADD | unknown ACK: STOP; no ADD and no fabricated UNKNOWN |
| ABORT | PENDING and positively no dispatch | ABORTED + lease IDLE | STOP; do not say abort confirmed |
| UNKNOWN | acknowledged DISPATCH plus attempted provider ADD, uncertain outcome | UNKNOWN; workspace stays quarantined even after lease expiry | STOP; no retries or fake persistence claims |
| COMMIT | acknowledged dispatch, provider-authenticated receipt + independent exact drawing/agent/anchor/price/text/pane readback, higher confirmed version | COMMITTED + lease IDLE atomically | quarantine; no duplicate ADD |

A failed or lost DISPATCH ACK can leave PENDING or ADD_DISPATCHED; reconcile by private read only, never automatically send ADD. A crashed process after DISPATCH but before ADD is indistinguishable from lost provider response without independent evidence; retain unresolved claim. No automatic expiry takeover of unresolved claims. A chart version check is not provider CAS. If human edits or provider receipt attribution is ambiguous, STOP; no update/remove, no compensating delete, no retry. Full restart/WAL/failover and provider ambiguous-response recovery still need independent evidence. The user's prior decision to skip the production recovery drill remains SKIPPED_BY_USER_NOT_VERIFIED; do not claim release readiness.

## Acceptance matrix

- G1 provider scope/identity/revocation: BLOCKED.
- G2 design: proposed; implementation, full payload schema, real privileges, RPC deployment: BLOCKED pending separate approval.
- G3 two-session isolated PostgreSQL contention + backend termination: prior E8.24 lab PASS only; full server restart/failover and actual provider ambiguity: NOT VERIFIED.
- G4 isolated allowlisted Cloud adapter (chart_show, chart_drawing_list, chart_drawing_add only): NOT DEPLOYED; provider CAS/receipt contract not established.
- G5 separate one genuine latest-close event authorization: NOT GRANTED; if no new event NOOP; no synthetic event.
- G6 automatic writer: BLOCKED.

No production change or test call to provider ADD in E8.26. No new tests executed by this documentation-only proposal. Keep Issue #202 open. Read-only Cron 21 continues without changes. auto_trade=false; portfolio_mutation=false; automatic_drawing=false; Shadow Automation OFF; Capital Lineage Production Activation BLOCKED.
