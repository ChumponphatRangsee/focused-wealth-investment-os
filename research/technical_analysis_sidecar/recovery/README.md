# FWIOS E7.4 — Recovery-only Research Candidate

## Scope

A **read-only, standalone JavaScript reconciliation function** for future chart drawing operation outcomes.
**This is not a deployed adapter or authorization to mutate charts.** It does not call OpenMarket or any network API, schedule work, write a ledger, trade, retry, roll back, or persist data.

User direction: skip implementing Concurrency for now; implement Recovery only. Recovery is a detection/triage component, **not a substitute for atomic concurrency protection**. Automatic chart mutations remain blocked.

## Exact reference used

- Repository: `ChumponphatRangsee/focused-wealth-investment-os`
- PR: `#158` (open, draft, unmerged at inspection)
- Pinned commit: `5fd1213a453a948585c1eee7bc9f6bec3e2f9e51`
- Market structure module: `research/technical_analysis_sidecar/market_structure.mjs`
- Blob SHA: `4a04ce7017b3f89e707f4ff28d6fe07e290b6e57`
- Original current workspace inspected: `Bff6ymmQ`, version `39`, `BYBIT_SPOT BTCUSDT`, panes `4h` / `1d`, 2 original drawings, 3 indicators.

This is an offline-only code candidate. Its GitHub Draft PR does not deploy the module or load anything on a live chart.

## Files

- `recovery_preview.mjs` — pure `reconcileDrawingOutcome(input)` and `RECOVERY_VERSION` exports.
- `recovery_preview_test.mjs` — Node.js built-in test runner with 18 synthetic cases (including fail-closed guards).

Run with `node --test recovery_preview_test.mjs` (Node.js 22 used for this test).

## Inputs

```
reconcileDrawingOutcome({
  operation,          // one planned ADD_PREVIEW or UPDATE_PREVIEW only
  before: {workspace, drawingList},
  after:  {workspace, drawingList},
  receipt,            // normalized hypothetical adapter outcome
  registry,           // explicit known bindings for prior drawings
  expectedAuthorId    // exact agent identity, not merely authorKind='self'
})
```

Operation must have `level_id`, `pane`, exactly one `anchors` point, and a namespaced text label. For `UPDATE_PREVIEW`, also include `drawing_id`, and the registry must match. Receipt normalization supports `ACKNOWLEDGED`, `TIMEOUT`, `UNKNOWN`, or `REJECTED` as a proposed future interface: **the existing OpenMarket tools have not been proven to supply these exact statuses**, and no adapter has been implemented.

## Output semantics

- `VERIFIED_DOCUMENT_STATE`: acknowledgment ID, expected author and precise drawing state match the saved document; **not independent proof of live chart rendering, exchange authenticity, or causal attribution beyond a receipt and document**.
- `UNKNOWN_OUTCOME`: target not observed following uncertain outcome; **NEVER automatically retry**.
- `REVIEW_REQUIRED`: duplicates, unrelated changes, missing registered target, or observed operation without matching acknowledgment; **NEVER automatically repair/delete**.
- `PROTECTED`: human/unknown/mismatched owner, changed anchor, or pre-existing level; **do not touch**.
- `BLOCKED`: invalid/inconsistent workspace, wrong market/pane, or missing evidence.

All outputs explicitly carry `automatic_retry:false`, `automatic_rollback:false`, `write_authorized:false`, `auto_trade:false`, `chart_annotations_allowed:false`, `production_activation:false`, `portfolio_mutation:false`, `shadow_automation:'OFF'`, `capital_lineage_production_activation:'BLOCKED'`.

## Limitations & no-go

1. The module consumes provided snapshots and does not authenticate receipts, ensure freshness, or read live session rendering.
2. It only does best-effort document reconciliation and cannot distinguish a delayed write from one that will never appear. No blind retry.
3. No server-side atomic version precondition, no locking, no concurrency safety. Even correct recovery cannot prevent simultaneous writers from overwriting each other.
4. No persistent operation journal, cross-session operation IDs, server receipt proof, rollback provider, or chart-write integration.
5. Tests are synthetic and offline: **18/18 passing does not establish production readiness**.
6. `auto_trade=false`, no chart writes, no deployed adapter, no production mutations, no scheduled runtime. A Draft code-only PR is not activation.

## Suggested phase outcome

- Recovery-only pure-function module & local unit tests: **COMPLETE (offline candidate)**.
- Real timeout recovery behavior: **NOT TESTED**.
- Chart mutation / schedule / production: **NOT AUTHORIZED**.

## GitHub integration boundary

Isolated under `research/technical_analysis_sidecar/recovery/` as a standalone Code-only PR against `main`. It is independent of PR #158 (still Draft/Unmerged), with no imports from the Phase 5.8 branch. The module is not imported by the market-structure planner or any chart command adapter. Passing synthetic offline tests, and examining live workspace snapshots read-only, do not authorize live command execution.

## Additional offline controls

- Malformed or null anchor: BLOCKED; ambiguous/duplicate registry identity: BLOCKED.
- Acknowledged changes without increasing document version: REVIEW_REQUIRED, not VERIFIED_DOCUMENT_STATE.
- `.github/workflows/fwios-e74-recovery-offline.yml` runs Node.js 22 synthetic Recovery tests on PRs only; it never deploys or schedules a chart adapter.
