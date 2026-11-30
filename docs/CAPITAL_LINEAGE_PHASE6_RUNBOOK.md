# Capital Lineage Phase 6 — Manual Activation Gate (personal use)

**Date:** 2026-11-30 (Asia/Bangkok)
**Current decision:** **NO-GO for any live Google Sheets lineage mutation.** Read-only preflight is implemented and can run on separately supplied rows, but there is no Production adapter, authenticated broker evidence, or verified real-Sheets two-tab recovery. The user's prior instruction was to **skip the live Production recovery test**, not to claim the system passed that test.

## Authoritative boundaries

- Canonical `Transactions` is the primary Dime ingestion input; `Holdings`, P&L, Cost Basis, `Performance` and market pricing remain separately authoritative and never modified by Capital Lineage.
- Shadow storage uses only existing `_Capital Lots` and `_Capital Allocations`. Display surfaces stay `Holdings` and `Dashboard`, with checks in existing `Checks`.
- No new Cron, Edge, Supabase tables, dashboard or broker orders. `auto_trade=false`, `portfolio_mutation=false`.
- The two internal Capital tabs were **visible** in live metadata as of 2026-11-30 despite the intended hidden design. Their visibility is not changed by this PR.

## Actual read-only source inventory

Read-only Investment Portfolio Tracker preflight on 2026-11-30:

| Input | Observed |
| --- | --- |
| `Transactions` | 31 entries, 31 unique Source IDs, latest `SRC-0031`, all Data Checks OK |
| `_Capital Lots` | 27 lots, **0 AVAILABLE**, 4 `QUARANTINED_UNRESOLVED` |
| `_Capital Allocations` | 24 allocations, no duplicate allocation IDs |
| `Performance` external flow | Best +฿10,000 on 2026-09-03; `ALL` is the same reporting rollup, not a second contribution |
| `Checks` | Core Overall Operational Status OK, Capital Lineage Shadow Status OK |
| Live supported **new** trade with broker proofs | **None supplied** in this workflow |

**Consequence:** a valid real-time live activation would require a newer canonical Dime trade plus independent broker execution, settlement, cash/FX and chronology proof. Nothing in the current daily Performance flow certifies spendable broker USD; Phase 2 SELL cash is also never automatically `AVAILABLE`.

## Read-only operator procedure now available

1. Confirm an already-posted new trade appears **exactly once** in canonical `Transactions`, and core Checks / independent Shadow Checks are both OK.
2. Take a read-only, bounded snapshot of canonical Transactions and both existing lineage sheets. Compare protected accounting inputs against a known baseline; preserve the exact tab names, rows and notes. Do not obtain prices through lineage.
3. Run `assess_activation_read_only(snapshot, checks, event=..., proven_cash_lots=..., broker_cash=...)` from `capital_lineage/activation_preflight.py`. No new `event` means inventory only, not a trade mutation.
4. Review the minimal deterministic audit receipt from `audit_receipt_json(report)` (Source ID, result, blockers, counts and SHA-256). It contains no full broker receipts or raw personal transaction detail and creates no new log/table.
5. A simulated `ISOLATED_SHADOW_APPLIED` or `ISOLATED_IDEMPOTENT_NOOP` result is **only a MemoryShadowStore dry-run**. The returned gate stays `PRODUCTION_ACTIVATION_BLOCKED`; never interpret it as permission to call the Google Sheets write API.
6. On `SHADOW_UPDATE_PENDING` or `STOP_FOR_REVIEW`, leave the posted transaction and all accounting/pricing as they are. Never substitute `LEGACY_UNKNOWN` or synthetic deposits to force readiness.

## Production release blockers (not waived)

- **No two-tab Google Sheets Production write adapter** has been implemented or reviewed.
- **No verified concurrency guard / backup / atomic update / error recovery path** exists for the actual workbook. Google Sheets operations are not the same as an in-memory transaction.
- **No independent Dime/broker receipt, settle-date/currency-conversion validation** is implemented. The pure math functions accept asserted fixtures and cannot authenticate data provenance.
- **No supported new, independently funded transaction** is currently available for a certified end-to-end live run; 0 AVAILABLE cash lots.
- **Real Production recovery test waived:** `SKIPPED_BY_USER_NOT_VERIFIED`. Never display `PASS`, `DEPLOYED`, or `ACTIVATED` for this waived test. A *copy-workbook* recovery drill and a code-reviewed rollback design can be pursued without touching Production, but these have not yet happened.

## Required gates before any live manual write

1. Verify an independent broker trade receipt, exact timezone-aware execution time and account/currency; confirm `Source ID` idempotency and correct post-transaction ledger formulas. Handle Google Sheet date serials explicitly, never guess intraday order.
2. Design a **scoped, independently tested** two-lineage-sheet backup and recovery procedure on a **copy of the workbook**, respecting the user-waived actual Production recovery drill.
3. Implement a narrow, opt-in Google Sheets adapter whose permissions and write ranges are limited to the two lineage sheets; protect all formulas and canonical history. Prove readback and compare against protected immutable tabs. Fail closed on concurrent revisions, changed row order or partial update; do not assume Sheets provides multi-tab atomicity without verification.
4. Run isolated copy-workbook acceptance tests, including stale snapshot, simulated interrupted write, rollback from backup, duplicate Source ID and date-correction conflict.
5. Independently reconcile a **real, newly posted** Dime trade in read-only mode using broker documents and exact native currency. No fabricated available cash or unknown-origin upgrades.
6. Obtain a **fresh explicit operator approval for the specific first live mutation**, with a bounded rollback plan, before making that write. User's current broad "continue" does not resolve missing evidence or technical safety checks.
7. After a successful scoped write, verify only the two hidden lineage tables changed as expected and repeat-run idempotency. Trading and automatic triggers remain disabled until separately approved.

**No trigger or automated execution is established by merging this file.**

## Offline tests

```bash
PYTHONPATH=. python -m unittest discover -s tests/capital_lineage -p 'test_*.py' -v
```

Phase 6 preflight tests enforce: no new trade → NO-GO, 0 AVAILABLE cash → pending for BUY, independently evidenced synthetic BUY → fixture preview succeeds but Production gate stays blocked, missing/ambiguous cash → pending, failed core/Shadow checks → no calculation, duplicate IDs/negative balances → fail closed, identical input → stable audit hash, replay → in-memory no-op, changed source → review, and the live recovery waiver never converts to PASS.

## User decision receipt

- **Approved:** continue implementation and read-only checks toward controlled manual activation.
- **Skipped by user:** running a data-recovery test against the *actual Production workbook*.
- **Not approved/possible yet:** treating a code-only PR merge or fixture PASS as a live Cash Lot write or transaction-triggered automation.
- **Current release state:** `PRODUCTION_ACTIVATION_BLOCKED` with a read-only manual preflight and minimal audit receipt. Preserve `auto_trade=false`, `portfolio_mutation=false`.
