# Capital Lineage & Rebalance Attribution v1.1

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

The live Production recovery drill was **explicitly skipped by the user**, recorded as `SKIPPED_BY_USER_NOT_VERIFIED`. Real Google Sheets two-tab concurrency/atomicity/backup/recovery is not implemented or certified. See `docs/CAPITAL_LINEAGE_PHASE6_RUNBOOK.md` for the detailed manual read-only procedure and gates for any future narrowly authorized live write. No automated trigger or live adapter is added; `auto_trade=false`, `portfolio_mutation=false`.
