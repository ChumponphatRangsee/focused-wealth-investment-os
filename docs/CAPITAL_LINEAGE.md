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

**Status:** staged implementation plan merged 2026-11-30; Phase 1 read-only baseline verified below. Future Shadow automation is still disabled and requires separate activation approval.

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
