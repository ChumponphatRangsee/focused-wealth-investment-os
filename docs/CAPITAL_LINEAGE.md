# Capital Lineage & Rebalance Attribution v1.2

## 2026-12-28 — v1.2.0: Manual vs Automatic Production writes (policy only)

The current policy is `contracts/capital-lineage-contract.yaml#production_write_policy`. It supersedes the former **blanket interpretation** of the phase-specific `production_write_allowed: false` flags for a narrow, human-operated manual SELL reconciliation. Those flags remain false for the existing integrated engines, copy-only adapters, scheduled jobs and unattended pipelines. Nothing in this policy deploys an adapter, activates an automatic writer, or grants an individual trade permission by merging code.

| Mode | Policy |
| --- | --- |
| Manual, operator-approved | Conditionally permitted for one explicitly approved, already-posted SELL reconciliation (one account, asset and enumerated canonical Source IDs). |
| Automatic / transaction-triggered | OFF / BLOCKED. Existing Phase 5–7 release gates remain unchanged. |
| Broker cash availability, BUY allocation, deposits/withdrawals | Outside initial manual scope. Require separate scope approval and independently supported cash/source evidence; never promote a SELL screenshot to spendable cash. |

### Lean manual runbook

1. Confirm the exact Production workbook and two lineage tab identities. Match the authorized account, asset, explicit Source IDs and the user-provided broker receipt(s) against canonical Transactions. Check uniqueness, valid Data Check, and exact amounts; preserve reporting FX provenance. A matched or completed screenshot proves the user-supplied execution evidence for closing already-posted attribution, not independent cash authentication.
2. Compute a deterministic proportional SELL preview, separate returned principal by original origin class and asset from new realized profit, check native and THB conservation, and place all newly returned lots in `QUARANTINED_UNRESOLVED`. A target attribution discrepancy caused by the approved canonical sale is expected if the preview explains it exactly; report independent price-feed freshness failures separately. Stop for unrelated accounting or lineage integrity failures. No AVAILABLE balance, funding allocation, or external contribution is created.
3. Obtain case-specific human approval; establish a single-writer window (no concurrent lineage editor or automation). Capture the private typed preimage and restore plan. Immediately re-read target data, uniqueness and canonical evidence. Stop for change/conflict. Send exactly one atomic Sheets batch limited to lineage data cells with `userEnteredValue`; never change formulas, sheet identities, or other tabs.
4. Read back exact planned values and verify source-ID replay protection using deterministic fingerprints in existing Notes and the private audit receipt, conservation, target attribution reconciliation, and the existing formula-derived Dashboard result. Check protected accounting/price input and formula parity (derived Dashboard, Holdings and Checks values may recalculate). On timeout, ambiguous outcome or mismatch, stop and inspect; do not blindly retry or restore over another editor's changes. A rollback requires the expected written postimage and operator authorization. Retain private audit evidence; no private transaction rows or credentials in GitHub.

**Limit:** Google Sheets server-side CAS and real Production recovery drill remain unverified. The manual policy is a human runbook using the existing authorized connector, not a deployed reliable multi-writer service. The older sections' offline test counts and release blockers are retained as historical evidence for the automated/integrated path. Git merge is not a live write or blanket release. `auto_trade=false`, `portfolio_mutation=false`, Shadow Automation OFF; the price service, canonical accounting and scheduled tasks remain unchanged.

## Design principle: reuse existing tabs first

Capital Lineage is a Shadow Mode analytical layer. It answers one user question:

> Where did the money currently invested in this position come from?

It must not create a second portfolio UI or a second accounting system.

The user-facing model is intentionally limited to three existing tabs:

1. **Dashboard** — quick summary.
2. **Holdings** — funding mix for each position.
3. **Performance** — explicit external money entering or leaving the portfolio.

The only dedicated Capital Lineage sheets are two hidden engine tables:

- `_Capital Lots`
- `_Capital Allocations`

The temporary `Capital Events` and `Capital Dashboard` tabs were removed after UX review because they duplicated existing information and increased cognitive load.

## Authority boundaries

- `Transactions` remains the canonical transaction ledger.
- `Holdings` remains authoritative for quantity and Cost Basis.
- `Performance` is the external-capital-flow source; positive values mean contribution and negative values mean withdrawal.
- BUY/SELL activity must never be interpreted as external capital.
- Supabase/FWIOS remains the market-price infrastructure.
- Capital Lineage never feeds back into Cost Basis, P&L, or trading.

## What the user sees

### Dashboard

Two compact metrics were added to the existing summary:

- **Invested from New Money**
- **Invested from Profit**

These are current cost-basis attribution metrics, not portfolio value or realized-return metrics.

### Holdings

Two columns were added:

- **Capital Mix**
- **Profit From**

Examples:

- `Legacy / Unknown`
- `38% Profit · 62% Old/Unknown`
- `22% New · 33% Profit · 46% Old/Unknown`

`Profit From` identifies the asset whose realized gain generated the profit capital, such as NVDA.

The UI intentionally says **Old/Unknown** instead of the internal enum `LEGACY_UNKNOWN`.

### Performance

The existing contribution field is reused and renamed conceptually as **External Capital Flow THB**:

- positive = money added from outside the portfolio;
- negative = money withdrawn;
- zero = no external capital event.

No separate Capital Events sheet is required for the current MVP.

## Why two hidden engine tables remain

### _Capital Lots

Represents a source of capital or returned cash. Examples:

- Fresh Capital
- Realized Profit
- inherited/recycled principal
- older money whose historical source cannot be proven

### _Capital Allocations

Maps those capital lots to investments. It is separate from Lots because one BUY can be funded by multiple sources, and one capital lot can later fund multiple BUYs.

Keeping Lots and Allocations separate is the minimum useful structure for future mixed-origin partial SELL handling. They remain hidden because the user should not need to read them during normal use.

## Reference case

The current Shadow Mode migration proves the intended behavior for:

- NVDA → TLN on 2026-08-31
- NVDA → TTWO on 2026-09-03
- NVDA → TTWO on 2026-10-07
- Best external contribution of ฿10,000 on 2026-09-03 from `Performance!D18`

Current visible interpretation:

- TLN: approximately 38% profit-funded and 62% Old/Unknown.
- TTWO: approximately 22% New, 33% Profit, and 46% Old/Unknown.
- Profit origin for both traced profit-funded exposures: NVDA.

## Checks

Capital Lineage validation is reused inside the existing hidden `Checks` sheet under a separate **Capital Lineage Shadow Checks** block.

It verifies:

- TLN attribution reconciliation;
- TTWO attribution reconciliation;
- no negative lot balances;
- no duplicate allocation IDs;
- no cross-account/currency contamination;
- the verified 2026-09-03 Best external contribution remains ฿10,000.

These checks are deliberately independent from the core `Overall Operational Status`. A Shadow Mode attribution issue must not block portfolio valuation.

## Accounting behavior

### BUY

A BUY may consume multiple same-account, same-currency capital lots. Native-currency amounts must reconcile to the broker cash requirement. THB attribution is reporting metadata only.

### SELL with profit

The existing transaction ledger determines disposed Cost Basis and Realized P&L.

A profitable SELL produces:

1. returned capital preserving the origin mix of the disposed investment; and
2. a new Realized Profit lot whose origin asset is the asset sold.

### SELL with loss

Only actual proceeds return as capital. The lost portion is not recreated.

### Unknown history

Unknown history is a valid result. It must remain Old/Unknown until evidence exists. It must never be relabeled as New Money merely to make the model look complete.

## Automation gate

Future transaction-triggered lineage remains disabled.

Before enabling it:

1. implement deterministic lot consumption;
2. implement proportional mixed-origin partial SELL behavior;
3. consume explicit Performance external-capital events;
4. fail closed when source lineage is ambiguous;
5. verify native-currency and THB reconciliation;
6. prove no mutation of existing accounting or pricing.

`auto_trade=false` and `portfolio_mutation=false` remain unchanged.

---

## Lean implementation plan (Phases 1–6)

**Status:** Phases 1–5 implemented/verified in isolated code, Phase 2–5 merged (#139–#142). Phase 6 **read-only preflight and audit receipt** proposed in a separate PR; real Production recovery drill skipped by user (NOT VERIFIED). There is no live write adapter, no verified new cash-funded trade, and no automatic/Production activation.

**Goal:** after a completed Dime trade is entered in canonical `Transactions`, separately and safely calculate its capital source and update the existing `Holdings` / `Dashboard` attribution views. Do not build another accounting system.

**Use what exists:**
- Inputs: `Transactions` for trades; `Performance` for *explicit*, account-specific external money movement.
- Internal output only: hidden `_Capital Lots` and `_Capital Allocations`.
- Display/checks: existing `Holdings`, `Dashboard`, and hidden `Checks`.
- Prefer one small on-demand processing path already compatible with the Dime ingestion workflow; **no** new Supabase table, Edge Function, Cron, service, or dashboard.
- `auto_trade=false`; no automatic broker orders; no writes to canonical accounting formulas, prices, or historical Performance snapshots.

### Phase 1 — Baseline and input readiness

**Do:** read current Google Sheets and repo contract; back up the workbook; record core quantities, cost basis, P&L, existing attribution, checks, and current known processed Source IDs. Verify what trade timestamps, fee units, account/currency information, and *explicit* funding evidence are actually available. Check that daily `Performance` snapshots do not double-count `ALL` plus account rows or falsely provide intraday deposit order.

**Done when:** a read-only before/after comparison and a short list of supported vs ambiguous inputs exist. No Sheet writes needed to complete this phase.

### Phase 2 — Partial-SELL calculations (isolated)

**Do:** implement a small, testable calculation for a partial SELL that reduces each existing invested origin in proportion to **disposed cost basis**, preserves the surviving holding's origin mix, and separates the *actual* net sale proceeds into returned inherited capital and newly realized profit (or realizes the loss without manufacturing cash). Use canonical ledger calculations; respect fees and quantity precision.

**Done when:** full SELL, partial SELL, gain, loss, and mixed-origin examples all conserve native cash and match the ledger's disposed basis and remaining position. No production Sheet mutation.

### Phase 3 — Funding allocation policy (one documented rule)

**Do:** decide a deterministic consumption order for **verified available** cash lots within the same account and native currency, with stable ordering for ties (e.g. event time then unique ID). Prefer explicit evidenced trade-to-trade funding links where supported; otherwise use one consistent FIFO convention **only when available cash is independently evidenced**. A rule for attribution is not proof of the broker's actual cash selection. Require explicit conversion evidence for THB→USD, etc. Never treat an unverified BUY shortfall as a new deposit or fabricate available cash.

**Done when:** a repeat run gives the exact same allocations, no lot goes negative or is used twice, and missing/ambiguous cash gives `Shadow update pending` instead of invented money.

### Phase 4 — Minimal Shadow processor (on demand first)

**Do:** after a Dime transaction has been correctly posted to `Transactions`, run one read → calculate → validate → write/readback cycle against only the two hidden lineage sheets. Read explicit `Performance` flows by account/date only when their identity and currency conversion can be safely reconciled. Use existing `Source ID` and stable lot/allocation IDs for idempotency; on repeats, do nothing. On changed or backdated trades, stop for review rather than silently replay history. Existing `Holdings` and `Dashboard` formulas consume successful allocations automatically.

**Done when:** a supported new BUY/SELL updates Capital Mix exactly once, while a source ambiguity marks lineage pending and leaves the posted trade, portfolio calculations, and price pipeline untouched. No scheduled trigger yet.

### Phase 5 — Small acceptance suite

Run these scenarios against an isolated workbook copy / fixtures before any live write:

1. Explicit contribution + BUY; **no** inference from BUY alone.
2. Profitable SELL → returned principal + profit → later BUY.
3. Mixed-origin partial SELL and full SELL.
4. Loss-making SELL; no negative or invented principal.
5. Same screenshot/Source ID twice; idempotent result.
6. Account or currency mismatch / missing FX evidence; fail closed.
7. Withdrawal without sufficient verified available cash; pending, no invented balance.
8. Backdated correction or inconsistent quantity; stop for review.

**Done when:** all pass, native-currency cash totals and THB cost-basis attribution reconcile within documented rounding tolerances, no duplicate IDs/negative lots appear, core Operational Checks remain OK, and original Transactions, Holdings, P&L, and Performance history compare unchanged.

### Phase 6 — Controlled activation (separate approval)

**Do:** keep manual/on-demand Shadow runs until Phase 5 passes and a real trade has been dry-run and independently reconciled. Record a minimal audit receipt (processed Source ID, outcome, reason on pending/failure), retain a backup/rollback for the **two hidden** sheets, and confirm any re-run is idempotent. Then separately decide whether to invoke the processor as part of the existing Dime ingestion procedure; **do not add a new schedule**. Do not enable it by merely merging this document.

**Done when:** explicitly approved activation completes one real supported transaction with successful write/readback, and a simulated failure leaves accounting untouched and Shadow status clearly pending. `auto_trade=false` and `portfolio_mutation=false` remain invariant.

### Stop/go guardrails

- Complete phases **in order**; Phase 4 depends on both Phase 2 and Phase 3.
- Prior migration (NVDA → TLN/TTWO) remains a regression fixture, **not** a reason to rebuild all `Old/Unknown` historical funding.
- No separate `Capital Events`, `Capital Dashboard`, or new source-of-truth ledger.
- If the existing `Performance` record cannot prove the timing or currency of an external flow, do not silently add a funding lot.
- A Capital Lineage issue must never invalidate an otherwise correct Dime transaction or core portfolio valuation.
- This draft documents future work; **implementation, production writes, and automated processing remain disabled**.

### Phase 1 baseline receipt — 2026-11-30 (READ-ONLY PASS)

- **Snapshot:** copied the live workbook to a dated Drive backup before Phase 1 review: `1J7CqYb-JNP8ckAEdi9pCKsPZ35Xl2jwFws0vECtBaVE`. No modifications to the production workbook.
- **Canonical ledger:** 31 `Transactions` rows, 31 unique `Source ID` values (through `SRC-0031`), all existing row Data Checks OK; types present: `BUY`, `SELL`, `TRANSFER_IN`; native currencies include **USD and USDT** (do not mix).
- **Existing positions:** 15 Open and 1 Closed in `Holdings`; total Open Cost Basis **฿342,660.85599**. Formula-derived accounting remained unchanged from the backup. Market value is price-driven and is not a lineage baseline.
- **Shadow engine:** 27 unique capital lots and 24 unique allocations; 0 verified `AVAILABLE` lots, 4 quarantined unresolved CRWD lots, 0 negative lot balances.
- **External cash:** `Performance` records one confirmed Best-account **+฿10,000 on 2026-09-03**. Its `ALL` row repeats the same contribution for reporting; never count both rows. `Performance` holds daily dates, not a certified intraday deposit order or a USD-conversion receipt.
- **Existing checks:** core `Overall Operational Status=OK`, `Failed Checks=0`, `Capital Lineage Shadow Status=OK`. Canonical realized P&L total from recorded trades: **฿28,926.831196**.
- **Readback comparison:** backup vs live was identical for `Transactions!A4:V35`, `Holdings!A4:F20`, `Performance!A8:E64`, `_Capital Lots!A4:Q31`, and `_Capital Allocations!A4:P28`.
- **Input limitations for phases 2–4:** trade date cells use mixed date representations; precise execution timestamps are mostly in free-text Notes or absent; `Performance` does not establish within-day ordering; a BUY cannot create verified cash; historic `QUARANTINED_UNRESOLVED` CRWD funds are not available for allocation. Limit initial Phase 4 support to inputs with explicit, same-account/native-currency proof.
- **UI note:** the two engine sheets currently report as *visible* in workbook metadata despite the hidden-surface design. No change was made during this read-only Phase 1 review; resolve separately if normal UI should keep them hidden.

**Phase 1 exit:** PASS for baseline capture and architecture/input readiness. **Next:** Phase 2 isolated partial-SELL calculations, then Phase 3 deterministic verified-cash funding rules. No production processing enabled.

### Phase 2 implementation receipt — 2026-11-30 (ISOLATED / OFFLINE PASS)

**Scope:** `capital_lineage/partial_sell.py` is a pure standard-library `Decimal` calculation. It has no Google Sheets/Supabase/broker adapters, no production writes, no usable cash-balance state, and no transaction-triggered execution. Only a `SHADOW_PREVIEW_ONLY` result is returned; it is **not** permission to mark any lot `AVAILABLE`.

**Inputs (all pre-SELL, same account/asset/native currency):**

- Authoritative `Transactions` values: sold quantity, disposed Cost Basis THB, net cash flow THB, Realized P&L THB, execution FX; plus confirmed pre-SELL quantity and Cost Basis THB.
- Explicit native net proceeds, after any fees. When the fee is explicitly native-denominated, an optional gross/fee pair is checked against net; THB or differently denominated fees stay handled by the canonical net cash flow, not guessed or converted by this module.
- Existing invested `_Capital Allocations` remaining native and THB attribution by origin class and original source asset. Legacy/Unknown is preserved, never upgraded into Fresh Capital.

**Rule:** use ledger disposed-basis fraction (consistent with weighted-average quantity disposal) to reduce each invested origin's THB attribution and native invested exposure. Distribute returned principal across the disposed origin mix in proportion to disposed **THB basis**, retaining each original origin class and source asset. A positive **ledger-reconciled THB** realized P&L becomes a distinct profit preview attributed to the sold asset. Under losses, only net proceeds are returned and they haircut each origin proportionally; the lost basis is not recreated.

**FX treatment:** convert principal and profit to **SELL native currency** at that transaction's verified FX. The canonical ledger's THB Realized P&L may include currency movement; do not substitute a naive native cost difference for the ledger result. Verify `net_native × sell_fx ≈ net_cash_flow_thb` and `net_cash_flow_thb - disposed_basis_thb ≈ realized_pnl_thb` before calculating. The exact reconciliation difference `net_cash_flow_thb - disposed_basis_thb` determines the split, avoiding artificial tiny profit within the allowed rounding tolerance. Inputs from different accounts or native currencies, quantity/basis mismatches, duplicate allocation IDs, missing origin exposure, negative balances, invalid fee pairs, and small basis overdraws all fail closed.

**Rounding:** `Decimal` with 36-digit local precision; THB equality checks allow **฿0.05** and native conservation / optional native gross-fee reconciliation allow **0.00001 native units**. The final origin receives arithmetic residuals rather than rounding each slice independently. A tolerated discrepancy does not authorize negative invested balances or fabricated cash.

**Offline verification:**

```bash
PYTHONPATH=. python -m unittest discover -s tests/capital_lineage -p 'test_*.py' -v
```

- **13/13 PASS** against exact branch-source files, including mixed-origin partial SELL, profitable full SELL, loss and zero proceeds, native fees, FX-only THB gain, USD/USDT isolation, deterministic order, overdraw and invalid-input rejection.
- Synthetic mixed-origin example: pre-basis ฿3,000 (20% New / 60% NVDA Profit / 20% Old), SELL 25/100 units, disposed basis ฿750, net USD 29.50 after USD 0.50 fee at FX 30 → returned principal **USD 25** (USD 5 New / 15 Profit-origin / 5 Old), **USD 4.50 new TTWO profit**, remaining invested basis **฿2,250**. No external contribution is inferred.
- Frozen canonical `SRC-0030` check: net USD 481.30, disposed basis ฿9,051.649328406555, Realized P&L ฿7,132.785121593446, pre-quantity 12.3056061 → remaining quantity 10.3056061, remaining basis ฿46,641.36626694375; source attribution for the test is explicitly synthetic `LEGACY_UNKNOWN`, not a claim of new cash.

**Preflight:** live Tracker read-only verification confirms the Phase 1 structure (31 canonical transactions, 27 lots, 24 allocations, core and Shadow checks OK, Best ฿10,000 confirmed external event counted once rather than as a second `ALL` contribution). The two internal engine sheets still appear visible in live metadata; Phase 2 intentionally does not alter their visibility.

**Postflight (live read-only):** compared live workbook against the actual Phase 1 backup; exact cell-value equality confirmed for `Transactions!A4:V35`, `Holdings!A4:F20`, `Performance!A8:E64`, `_Capital Lots!A4:Q31` and `_Capital Allocations!A4:P28`. All five comparisons PASS. No production Sheet writes were performed.

**Exit:** Phase 2 isolated-calculation acceptance PASS. Phase 3 allocation policy, Phase 4 on-demand processing/write-readback, Phase 5 acceptance suite and Phase 6 controlled activation **remain NOT IMPLEMENTED**. No canonical Transactions, Holdings quantities/Cost Basis/P&L, Performance, prices, Supabase, Cron, execution settings or Shadow Automation are modified. `auto_trade=false` and `portfolio_mutation=false`.

### Phase 3 implementation — evidence-gated funding allocation (ISOLATED PREVIEW ONLY)

**Scope:** `capital_lineage/funding_allocation.py` is a pure standard-library `Decimal` BUY funding preview, stacked on Phase 2 PR #139. No live Sheet, broker, database, Supabase or scheduled calls. It does **not** produce or persist `AVAILABLE` lots and does not prove a broker's actual cash-selection choice.

**One consumption rule:** for a single canonical BUY, prefer independently evidenced **exact-amount trade-to-trade links**. For any remaining BUY requirement, allocate independently verified, non-quarantined available lots **FIFO by precise UTC availability timestamp, then ascending Lot ID**. A replay with identical inputs deterministically gives the same preview. Allocations are all-or-nothing: any shortfall or uncertain proof returns `SHADOW_UPDATE_PENDING` with **zero** funding allocations.

**Preconditions for a successful `SHADOW_PREVIEW_ONLY`:**
1. The canonical BUY source ID, account, asset, native currency, **net native amount including fees**, Cost Basis Change THB, BUY execution FX and precise timezone-aware trade timestamp are known; native cost × FX must reconcile to the workbook's Cost Basis Change within ฿0.05.
2. A *separately verified broker cash position*, matched to the same account and native currency, proves sufficient usable funds **immediately before the BUY**. The cash activity chain must be independently reconciled through the BUY time; a stale cash balance alone does not qualify. The module consumes a trusted `PreBuyCashEvidence` receipt **but cannot authenticate it itself**. Phase 4 must verify it against source documents and external evidence before calling the calculator; setting `verified=True` in a fixture is not proof.
3. Each consumed lot must have `AVAILABLE` status **plus** independent source provenance (settled sale, confirmed deposit, confirmed income, or verified legacy broker cash), available timestamp, nonnegative native remaining balance and a valid origin class. An invested or `QUARANTINED_UNRESOLVED` lot is ineligible. New/Fresh Capital cannot be inferred from a BUY or merely from a historical positive daily `Performance` value.
4. Converted source cash (e.g. THB → USD) requires a verified currency-conversion receipt; never assume the native denomination from a THB `Performance` row. Other accounts' lots and USD vs USDT do not mix.
5. The confirmed pre-BUY cash amount and the independently evidenced eligible lot balances must **each** cover the entire BUY requirement. Any explicit link with missing evidence, bad amount or unavailable lot fails closed rather than being silently replaced by FIFO.

**Consumption semantics:** exact linked allocations first; FIFO the remainder; cap each lot at its available native remaining amount, never exceed the independently verified account cash balance, and allocate canonical BUY THB Cost Basis proportionally for **reporting only** (final slice takes the arithmetic residual). Input values are never mutated. New remaining-lot numbers are preview data, **not** independently verified available cash and not persisted idempotent balances. Persisted Source ID replays, intervening activity checks, same-day chronological conflicts, withdrawal handling and atomic write/readback remain the work of Phase 4/5.

**Live evidence gate on 2026-11-30:** the Tracker contains 31 Transactions, 27 lots, 24 allocations, **zero existing AVAILABLE lots** and 4 quarantined unresolved CRWD lots. The Best ฿10,000 `Performance` event is dated but does not by itself establish a timestamped broker USD conversion or current spendable cash. No Phase 3 live BUY can therefore be declared fundable from this snapshot. All actual live Shadow mutations remain disabled.

**Offline verification:**
```bash
PYTHONPATH=. python -m unittest discover -s tests/capital_lineage -p 'test_*.py' -v
```
The test suite includes at least 22 Phase 3 cases covering deterministic FIFO, linked-funding precedence, account/currency boundaries, USD/USDT isolation, source/FX conversion proof, stale/ambiguous date-only inputs, quarantined lots, withdrawal-caused shortfall, duplicate IDs, negative balances, atomic failure, deterministic repeats and future replay limits. GitHub Actions runs these **with** the Phase 2 regression tests and no external dependencies.

**Exit gate:** Phase 3 pure calculation policy is implemented in isolated code; GitHub checks must pass and the PR must be reviewed before considering Phase 3 merged. Phase 4–6 are not implemented, and none of this is Production automation approval.

### Phase 4 isolated on-demand processor — 2026-11-30 (TEST-DOUBLE ONLY)

**Scope:** new `capital_lineage/shadow_processor.py` connects the already tested Phase 2 SELL and Phase 3 BUY calculators to an injected `MemoryShadowStore` for deterministic **read → validate → calculate → atomic two-sheet fixture write → readback**. It intentionally includes **NO** Google Sheets production write adapter, manual CLI that can touch live Sheets, Supabase/Edge/Cron work, or broker API calls. The fixture-only store refuses non-memory adapters by exact type. No production Sheet writes are authorized by this PR.

**Input contract:**
- A canonical `Transactions` row must appear exactly once for the `Source ID`, have `Data Check=OK`, and match supplied Action, account, asset, native currency, FX and ledger-generated cash/basis/P&L values. SELL additionally must match the ledger's post-SELL quantity and running Cost Basis. BUY must reconcile native cash and Cost Basis through Phase 3.
- A separately supplied timezone-aware broker execution timestamp/receipt must identify the transaction. **Mixed date representations discovered in Phase 1, including Google Sheet serial dates, fail closed** until an independent canonical date normalization/receipt verification step exists. Do not infer ordering from a dated `Performance` row.
- BUY funding requires separately evidenced pre-BUY cash/activity chain, plus independently evidenced `AVAILABLE` cash lots matching the existing two lineage sheets. Phase 3 returns `SHADOW_UPDATE_PENDING` with no writes when funds or evidence are incomplete. The fixture does **not** authenticate broker receipts; this remains a production integration gate.
- SELL uses current same-account/asset/currency invested allocations, validates each parent lot, invokes Phase 2 and atomically reduces invested attribution. Returned principal retains original origin classes/assets; new realized profit is attributed to the asset sold. **Every generated returned/profit lot is `QUARANTINED_UNRESOLVED`**, not `AVAILABLE`; it must not fund a subsequent BUY until settled/available broker cash is separately proved.

**Idempotency and corrections:** uses existing Source ID, deterministic SHA-256 allocation/lot IDs, and a digest/timestamp marker stored only in the **existing Notes** fields of the lineage sheets. A repeated request with the same evidence is a no-op. Any conflicting Source ID, changed/bad evidence, ambiguous pre-existing migration row or backdated event after newer managed activity stops for review instead of replaying history. No new source-of-truth ledger or user-facing tab is created.

**Fixture-only write safety:** `MemoryShadowStore` performs guarded revision equality, one two-sheet state replacement and exact post-write readback. Injected commit failure leaves both sheets unchanged; injected readback corruption is rolled back in memory. This demonstrates logic only: Google Sheets has different concurrency and atomicity guarantees, and the future live adapter must independently prove its backup, write/readback, partial failure recovery and protected-tab parity before any production use.

**Verification:** Phase 4 fixture tests in `tests/capital_lineage/test_shadow_processor.py` cover BUY, SELL, mixed-origin partial reduction, losses/zero proceeds, unavailable funding, duplicate Source IDs, deterministic noop, changed/backdated events, account/currency/ledger mismatch, failed write and readback tamper recovery. The offline CI workflow also continues to run Phase 2 and 3 regressions, with no network providers or Sheet credentials.

**Remaining gates:** Phase 4 is implemented only as an **isolated processor prototype**. Real Google Sheets read/write wiring, trusted evidence parsing, account/currency cash activity validation, timestamp normalization, and production persistence are **not implemented or activated**. Continue Phase 5 isolated acceptance/fixture coverage and a separately authorized end-to-end dry run before any production on-demand write. Phase 6 requires explicit activation approval. `auto_trade=false`; `portfolio_mutation=false`.

### Phase 5 — Isolated end-to-end acceptance and explicit Production recovery waiver (2026-11-30)

**User scope decision:** skip **testing recovery of actual data on the live Production workbook**. This is a waiver of the **live recovery drill only**, **not** evidence that actual Google Sheets rollback/concurrency safeguards have been verified and **not** permission to activate Production writes. The live workbook stays strictly read-only in Phase 5.

**Offline acceptance suite:** `tests/capital_lineage/test_phase5_acceptance.py` exercises the already merged Phase 2–4 pure math and on-demand `MemoryShadowStore`. Ten independent end-to-end fixture checks cover the eight acceptance requirements from the original plan:

1. Independently evidenced deposit + BUY; an otherwise identical BUY without cash-lot proof returns `SHADOW_UPDATE_PENDING`.
2. Profitable mixed-origin SELL returns quarantined principal/profit; a later BUY remains pending until a **separately evidenced broker settlement is simulated in memory**; only then can the fixture allocate with the original source classes and source assets intact.
3. Partial SELL then full SELL closes the position's invested THB/native exposure without creating spendable cash.
4. Loss and zero-proceeds SELL cannot create fictitious principal or profit.
5. Same Dime source/Source ID replay is an exact no-op; changed source evidence stops for review.
6. Account and USD/USDT mismatch, FX mismatch or inconsistent ledger stops or remains pending, with no shadow writes.
7. Insufficient independently verified cash after a simulated withdrawal leaves the Shadow tables unchanged.
8. Backdated or inconsistent-quantity corrections stop for review.
9. Fixture-only injected write failure and corrupted readback both leave the **memory snapshot** unchanged; this **does not** certify actual Google Sheets rollback.
10. Phase 5 confirms native and THB attribution conservation and no mutation of canonical accounting fields in the fixture.

**Critical safety distinction:** the isolated MemoryShadowStore is a simulation; the system still has **no live Google Sheets write adapter**, no authenticated broker settlement/FX ingestion, no independently verified Google Sheets two-tab transactional writes, no tested live Production rollback, and no approved transaction-triggered automation. The absence of a Production recovery drill increases residual risk and remains explicitly logged as `SKIPPED_BY_USER_NOT_VERIFIED`.

**Phase 5 exit scope:** isolated acceptance may pass, but **Production activation acceptance remains BLOCKED** until a separately approved implementation verifies how live writes, backup/readback and failure recovery can be executed safely without modifying canonical accounting. The user skipped the live recovery *drill*, not the requirement to design safe rollback and auditability. No Production writes may be attempted without separate approval. `auto_trade=false`; `portfolio_mutation=false`; Shadow automation remains disabled.

### Phase 6 read-only activation preflight (no Production write)

`capital_lineage/activation_preflight.py` inspects operator-supplied **read-only** snapshots, verifies existing canonical Source ID uniqueness and Data Checks, the independently reported core + Shadow Operational Status, lineage lot/allocation IDs and nonnegative balances. It can optionally invoke Phase 4 on a **cloned in-memory snapshot only** to preview a separately broker-evidenced Dime trade, but always returns `PRODUCTION_ACTIVATION_BLOCKED` with a deterministic minimal SHA-256 audit receipt.

On 2026-11-30, live read-only preflight found **31 unique transactions through SRC-0031, 27 capital lots (0 AVAILABLE, 4 QUARANTINED_UNRESOLVED), 24 allocations, core/Shadow status OK**, and no new qualifying trade/settled-cash evidence. This is a **NO-GO for Production write**, irrespective of whether a synthetic fixture dry-run succeeds.

The live Production recovery drill was **explicitly skipped by the user**, recorded as `SKIPPED_BY_USER_NOT_VERIFIED`. Real Google Sheets two-tab concurrency/atomicity/backup/recovery is not implemented or certified. See the detailed manual read-only release checklist below for any future narrowly authorized live write. No automated trigger or live adapter is added; `auto_trade=false`, `portfolio_mutation=false`.


## Phase 6 detailed manual operation and release gate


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

### Copy-workbook-only Sheets adapter and recovery drill — 2026-11-30

**Operator approval scope:** build a narrowly scoped Google Sheets lineage writer and rehearse backup/readback/recovery on a **separate private copy**, not the Production Investment Portfolio Tracker. The user previously skipped the **actual Production recovery drill**. The waiver remains `SKIPPED_BY_USER_NOT_VERIFIED` (never `PASS`).

**Implemented:** `capital_lineage/copy_only_sheet_writer.py` is a standard-library, dependency-injected **copy-only** two-tab writer. It rejects a destination workbook ID equal to Production; requires a workbook title beginning `Capital Lineage COPY-ONLY`; verifies canonical sheet names and unique IDs; permits `updateCells` with field mask `userEnteredValue` **only** within data rows of `_Capital Lots` and `_Capital Allocations`. Formulas/chips, headers, other tabs, row/column structural edits, duplicate cell targets and stale preimages are forbidden. It reads exact typed `userEnteredValue` preimages twice before requesting writes, checks the protected-data fingerprint and target readback, and on known partial failure restores only values still matching either its expected before/after snapshot. Unknown third-party edits cause a hard manual-review stop, not blind rollback.

**Security limitations:** this is a *code-level copy allowlist*, not a Google OAuth permission boundary; the transport is injected and has no credentials or production initialization. It has no guaranteed Google Sheets server-side compare-and-swap, account-wide lock, or global multi-tab atomicity. **It is not wired to Phase 4 Production processing**. Concurrent writes between separate API calls remain a blocker for real activation.

**Real connected COPY-only rehearsal (no Production mutation):**
- Took a new private Google Drive copy named `Capital Lineage COPY-ONLY Recovery Drill 2026-11-30 — NOT PRODUCTION`. Drive metadata confirmed the copy was not shared (owner only); target copy ID was confirmed distinct from the live workbook ID and the two lineage tab sheet IDs were resolved from metadata.
- Confirmed baseline parity (copy vs Production) in six bounded regions: `Transactions!A4:V35`, `Holdings!A4:F20`, `Performance!A8:E64`, `_Capital Lots!A4:Q31`, `_Capital Allocations!A4:P28`, and `Checks!A4:G22`.
- Verified `_Capital Lots!Q40` and `_Capital Allocations!P40` were unpopulated `Notes` cells, inspected their existing `userEnteredValue`, format and validation. Performed an **interrupted-write simulation**: update only `Q40`, verify `P40` untouched, restore `Q40` from its preimage and verify exact blank readback.
- Performed a two-request Google Sheets `batchUpdate` on **the copy only** for those two Notes cells, verified both test sentinels, restored both with exact `userEnteredValue` clear requests, and verified both were blank with original cell formats intact.
- This is **two-cell and Notes-only copy recovery evidence**: it does **not** prove a full ledger migration, arbitrary partial batch-write failure recovery, or Production backup restore. Subsequent workbook parity readback should remain verified before any future live activity.

**Automated offline regression:** `tests/capital_lineage/test_copy_only_sheet_writer.py` includes 17 negative/positive cases: both-tab write/readback, exact typed-value restore, injected first-target interrupted write and safe rollback, Production ID rejection, non-copy title rejection, foreign tabs/headers/formulas, bad types/duplicate IDs, stale or concurrently changed preimages, refusal to overwrite unexpected postwrite changes, failed recovery escalation, protected-tab mismatch and stable no-op. The Google service transport is faked for CI; these tests never touch Production or the connected copy.

**Broker evidence status:** the last observed canonical transaction is still `SRC-0031`, 31 entries total. There are 27 capital lots, **zero AVAILABLE** lots and 4 quarantined, 24 allocations; core and Shadow checks are `OK`. The Best +฿10,000 Performance contribution is not evidence of exact native-currency settlement and cash. **No new independently broker-certified BUY/SELL is eligible to activate live writes**.

**Release decision:** `COPY_ONLY_REHEARSAL_PASS` for the two Notes cells tested; `PRODUCTION_ACTIVATION_BLOCKED` persists. Before any actual new-trade lineage processing: independently authenticate exact broker execution/settlement/FX, handle mixed Google Sheet date encodings, implement a real connector transport with server-side permission constraints and concurrency/backup recovery guarantees or explicit safe stop, demonstrate a fuller copy-workbook migration roundtrip, then request **specific first-live-write approval**. Never infer `AVAILABLE` cash from a SELL or skip an actual reconciliation.

### Full-row copy-workbook roundtrip and conflict simulation — 2026-11-30

**Scope and source:** re-used the existing private `Capital Lineage COPY-ONLY Recovery Drill 2026-11-30 — NOT PRODUCTION` workbook (owner-only; ID independently confirmed different from Production). This is a *synthetic*, explicit **COPY_ONLY_FIXTURE_NOT_REAL_BROKER_EVIDENCE** lineage rehearsal. No canonical Dime `Transactions` rows were added, and this is **not** real-broker ingestion or automatic Shadow activation.

**Before edit:** read fresh tab metadata for actual `_Capital Lots` and `_Capital Allocations` sheet IDs; checked strict dropdown validation in Currency, Origin Class, Status and Confidence. Confirmed `_Capital Lots!A40:Q44` (5 rows) and `_Capital Allocations!A40:P41` (2 rows) had **zero existing user-entered values or formulas**. Baseline copy-vs-Production exact-match verified in six bounded ranges, including target blank rows. No user-owned cells were overwritten.

**Live Google Sheets COPY-only drill completed:**
1. **BUY fixture** wrote **two complete 17-column Capital Lot rows and two 16-column Allocation rows**, with native USD funding of 40 (Fresh Capital) plus 50 (Realized Profit), totaling **90 USD** and **฿3,150** canonical-style synthetic investment attribution. Read back each typed cell and verified both sums. These are unverified synthetic test origins, not claims about actual funds.
2. **Proportional 25%-basis SELL fixture:** reduced each allocation's invested-native and THB remaining amounts (40→30 USD, 50→37.5 USD; ฿1,400→฿1,050, ฿1,750→฿1,312.50). Created **three complete Capital Lot rows** representing returned Fresh Capital 10 USD (฿350), returned NVDA-derived Realized Profit 12.5 USD (฿437.50), and newly realized asset profit 5 USD (฿175). All three were explicitly `QUARANTINED_UNRESOLVED`, **not `AVAILABLE`**. Readback: surviving 67.5 USD / ฿2,362.50; total newly returned 27.5 USD / ฿962.50.
3. **Sequential stale-preimage simulation:** independently modified the copy-only first allocation's Notes cell after reading the old value; detected the mismatch and **issued no stale follow-on write**. This tests the operator's read-before-write decision and is **not** a real server-side compare-and-swap or proof against true simultaneous writers.
4. **Restore and parity:** all **5 Capital Lot rows plus 2 Allocation rows** were cleared back to their exact initially empty typed values. Readback verified exact preimages. Postflight copy/Production matched **6/6** bounded ranges: `Transactions!A4:V35`, `Holdings!A4:F20`, `Performance!A8:E64`, `_Capital Lots!A4:Q45`, `_Capital Allocations!A4:P42`, `Checks!A4:G22`. Copy target rows had zero populated cells and zero formulas; existing formatting and dropdown validations remained (Lots: 30 formatted/20 validated cells, Allocations: 10 formatted/8 validated cells in inspected ranges).

**Repeatable offline regression:** new `tests/capital_lineage/test_copy_full_row_acceptance.py` covers full-row BUY/SELL creation, native/THB conservation, origin retention, 3 quarantined returned lots, 7-row typed restoration, partial-update injection, no-op replay, stale snapshot refusal, unexpected post-write edits requiring manual recovery, and non-finite value rejection. Uses a fake transport and makes no Google API calls.

**Remaining blockers:** Phase 4 `MemoryShadowStore` is **not wired** into a real Google Sheets adapter; these are preconstructed synthetic row writes, **not** full connected Dime screenshot-to-lineage processing. The copy-only writer relies on code-level scope checks, not server-enforced least-privilege OAuth or atomic CAS. No real broker authentication/settlement or new eligible canonical trade was supplied (last observed `SRC-0031`; 0 independently verified `AVAILABLE` lots). Full actual Production recovery drill remains **`SKIPPED_BY_USER_NOT_VERIFIED`** per user instruction. **`PRODUCTION_ACTIVATION_BLOCKED`** remains in force; `auto_trade=false`, `portfolio_mutation=false` and Shadow Automation OFF.

### Phase 7 — Copy-only screenshot / canonical / shadow E2E bridge (2026-11-30)

**Canonical operating rule:** `DIME_SCREENSHOT_TRANSACTION_WORKFLOW_Update_11-20-2026.md`, held as the Investment project's screenshot-to-ledger operating source. The correct sequence remains: **completed Dime screenshot → parse → validate → canonical `Transactions` insert + Source ID protection → verify `Holdings` and `Dashboard` → non-blocking Shadow review → FWIOS autonomous downstream sync**. Phase 7 **does not add or substitute** a screenshot OCR parser, canonical transaction writer, or FWIOS scheduler. It begins only after a trade was already correctly posted and its derived accounting independently verified.

**Code:** `capital_lineage/copy_only_e2e.py` implements a minimal manual/on-demand bridge for separately parsed screenshot fields and a bounded read-only export of the existing three tabs plus checks:
- Accepts exact spreadsheet row-4 schemas for 22-column `Transactions`, 17-column `_Capital Lots`, and 16-column `_Capital Allocations`; normalizes date-only Sheets numeric serial using the documented calendar epoch (**never** reconstructs intraday execution time). Requires a separately evidenced timezone-aware exact execution timestamp.
- Confirms a unique completed canonical Source ID, existing `Data Check=OK` rows, both core and Capital Lineage `Checks=OK`, screenshot/trade/account/asset/action/qty/optional displayed price+fee+fee-unit consistency, and matching receipt IDs. No guesses about missing screenshot data.
- **Independent broker execution receipt verifier injection mandatory** for any actionable preview; there is **no shipped trusted verifier or provider connection**. No raw screenshot or operator assertion is automatically treated as proof. BUY funding is independently checked by the existing Phase 3 policy using account+native-currency evidence, reconciled cash/FX and exact chronology; a SELL itself does not certify spendable settled cash.
- Runs the existing Phase 4 engine against `MemoryShadowStore`, then translates only valid lot/allocation differences into typed, column-scoped `CellChange` instances. Existing IDs/order/immutable fields must be unchanged; new rows must contain required keys; no formulas, price/portfolio rows or historical accounting are touched.
- Optional explicit `apply_prepared_copy_plan` passes only `COPY_ONLY_CHANGES_PREPARED` results to `CopyOnlyLineageWriter`, which enforces a distinct titled COPY-only Workbook, target exact typed-preimage double-read, copy-only updateCells, readback and scoped recovery. There is **no auto-trigger or Production adapter**. Repeated Source ID returns an idempotent no-op; ambiguous/unsupported or missing evidence remains pending or stops for manual review.
- Workflow status for users remains `Not affected`, `Shadow update pending`, or `Verified external capital evidence available` as supported by actual evidence. These E2E fixture previews do **not** certify that last status for a live trade.

**Offline synthetic acceptance:** `tests/capital_lineage/test_phase7_copy_only_e2e.py` covers 16 cases: Google serial calendar conversion vs exact execution receipt, missing/negative external verifier, normalized canonical BUY with verified fixture cash, insufficient funded cash, mismatched screenshot account/quantity/fee/receipt ID, duplicate canonical Source ID, bad operational Checks, Source-ID no-op, stale copy cell and unexpected concurrent edit rejection, invalid fractional serial, partial SELL with preserved origin and three quarantined returned-profit lots, absent event, stale protected canonical accounting fingerprint refusal, and Production Workbook ID hard rejection. The injected verifier is **fake and test-only**; no broker API and no authenticated real screenshot are accessed.

**Release boundary:** Phase 7 is **COPY-ONLY END-TO-END CODE INTEGRATION**, not complete real-world screenshot automation. This feature deliberately still requires an existing canonical screenshot ingestion path, independently trusted broker execution/settlement/FX evidence, full source reconciliation, actual connector-backed execution review, authenticated cell-level Google access and conflict control, plus specific first Production mutation approval. Google Sheets server-side compare-and-swap and multi-tab recovery under true simultaneous edits have NOT been established. User-waived **actual Production** data-recovery test remains `SKIPPED_BY_USER_NOT_VERIFIED`, not PASS. **Production activation remains blocked**, `auto_trade=false`, `portfolio_mutation=false`, Shadow Automation OFF.

---

### Phase 7 remaining integration — image bytes, broker proof and COPY-only API transport (2026-11-30)

Implemented in a feature branch for on-demand synthetic acceptance only: capital_lineage/dime_screenshot_intake.py takes PNG/JPEG bytes and delegates extraction to an injected image_reader.parse port. A separate trusted_broker.read_execution/read_buy_funding port must supply an authenticated account-specific execution receipt and independently reconciled BUY funding evidence. No Dime OCR, broker API credentials, or real verifier are shipped. A screenshot or user-provided verified flag never independently establishes spendable cash.

After a unique Source ID is POSTED via the existing canonical Dime screenshot workflow and Holdings/Dashboard independently reconcile, the gateway checks account ID mapping, exact timezone-aware execution, ticker, action, quantity, price, fees, quote-currency gross/net cash, FX and canonical trade formulas. Unposted trades return CANONICAL_POSTING_REQUIRED; missing evidence is SHADOW_UPDATE_PENDING; contradictions STOP_FOR_REVIEW. Phase 7 continues in MemoryShadowStore only. SELL-created returned-profit/principal lots stay QUARANTINED_UNRESOLVED.

The new google_sheets_copy_transport.py wraps a separately injected authorized Google Sheets v4 service. It verifies the private copy title/ID, expected lineage sheet IDs, typed preimages and bounded protected SHA256, then delegates solely to the existing CopyOnlyLineageWriter. No new Production connector, server-side atomic CAS, simultaneous multi-writer recovery, scheduled trigger or production release is implemented. New tests are fixture-only until independently confirmed by CI. Seven bounded Production vs COPY ranges were read-only equal on 2026-11-30; the last canonical Source ID is SRC-0031. No actual new broker-supported trade was available.

**NO-GO:** Production Activation BLOCKED, auto_trade=false, portfolio_mutation=false, Shadow Automation OFF. Actual Production recovery test retains SKIPPED_BY_USER_NOT_VERIFIED, not PASS. Specific live write approval is still required even after merge.


**Phase 7 integration verification (2026-11-30):** PR #147 merged as code only at main commit 255ea2c1ec2e6a8aad9702e0dda598fbf6b13f26 following three successful PR CI workflows, including 148/148 Capital Lineage offline/synthetic tests. Production and the owner COPY still matched in four bounded post-merge read-only spot-checks. This proves neither native Dime image recognition nor authenticated live broker cash, settlement, FX, real Google Sheets adapter execution, server-side CAS or a live Production recovery drill. PRODUCTION_ACTIVATION_BLOCKED; SKIPPED_BY_USER_NOT_VERIFIED remains the Production recovery waiver.
