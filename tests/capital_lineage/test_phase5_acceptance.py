"""Phase 5 end-to-end acceptance on isolated in-memory transaction fixtures.

All tests exercise the Phase 4 on-demand processor, and NEVER access the live
Investment Portfolio Tracker. An operator explicitly waived testing actual
Production recovery. This test suite does NOT certify Production rollback,
atomic Google Sheets writes, or real broker receipt authentication.
"""
from dataclasses import replace
from decimal import Decimal as D
import unittest

from capital_lineage.funding_allocation import CashLot, FundingRequest, PreBuyCashEvidence
from capital_lineage.partial_sell import CanonicalSell
from capital_lineage.shadow_processor import (
    MemoryShadowStore, ShadowEvent, RESULT_APPLIED, RESULT_NOOP, RESULT_PENDING,
    RESULT_STOP, run_isolated_on_demand,
)
from test_shadow_processor import buy_fixture, sell_fixture


class Phase5Acceptance(unittest.TestCase):
    def test_01_explicit_evidenced_contribution_plus_buy_without_buy_only_inference(self):
        event, origins, cash, baseline = buy_fixture()
        store = MemoryShadowStore(baseline)
        # The presence of a BUY in Transactions cannot create fresh cash.
        pending = run_isolated_on_demand(store, event, broker_cash=cash)
        self.assertEqual(pending.status, RESULT_PENDING)
        self.assertEqual(store.read(), baseline)
        # The independently evidenced cash deposit is a fixture receipt,
        # not a daily Performance row inferred to be available USD.
        applied = run_isolated_on_demand(
            store, event, proven_cash_lots=origins, broker_cash=cash)
        self.assertEqual(applied.status, RESULT_APPLIED)
        alloc = store.read().allocations
        self.assertEqual([(a["Origin Class"], D(a["Native Amount Allocated"])) for a in alloc], [
            ("FRESH_CAPITAL", D("40")), ("REALIZED_PROFIT", D("50"))])
        self.assertEqual(sum(D(a["THB Attribution Remaining"]) for a in alloc), D("3150"))
        self.assertEqual(store.read().transactions, baseline.transactions)

    def test_02_sell_profit_cannot_fund_buy_until_independent_settlement(self):
        sell, baseline = sell_fixture()
        store = MemoryShadowStore(baseline)
        sale = run_isolated_on_demand(store, sell)
        self.assertEqual(sale.status, RESULT_APPLIED)
        created = store.read().lots[3:]
        self.assertEqual(len(created), 4)
        self.assertEqual([r["Origin Class"] for r in created],
                         ["FRESH_CAPITAL", "REALIZED_PROFIT",
                          "LEGACY_UNKNOWN", "REALIZED_PROFIT"])
        self.assertTrue(all(r["Status"] == "QUARANTINED_UNRESOLVED" for r in created))
        native_total = sum((D(r["Native Amount Created"]) for r in created), D(0))
        self.assertEqual(native_total, D("29.5"))
        buy = FundingRequest(
            "SRC-LATER-BUY", "Best", "MSFT", "USD", D("29.5"),
            D("885"), D("30"), "2026-11-30T17:00:00+07:00")
        event = ShadowEvent(buy.source_id, buy.executed_at,
                            "SEPARATE-BROKER-BUY-RECEIPT", buy=buy)
        ledger = {
            "Source ID": buy.source_id, "Date": "2026-11-30", "Action": "BUY",
            "Account": "Best", "Asset": "MSFT", "Currency": "USD",
            "Quantity": "1", "FX Rate": "30", "Cost Basis Change THB": "885",
            "Net Cash Flow THB": "-885", "Data Check": "OK",
        }
        after_sale = store.read()
        before_unsettled = replace(
            after_sale, transactions=after_sale.transactions + (ledger,))
        store = MemoryShadowStore(before_unsettled)
        broker_cash = PreBuyCashEvidence(
            "Best", "USD", D("29.5"), "2026-11-30T16:50:00+07:00",
            "2026-11-30T17:00:00+07:00", "BROKER-SETTLED-ACCOUNT", True)
        # Even with an externally asserted balance, the proceeds remain
        # quarantined in the lineage tables and are NEVER auto-available.
        blocked = run_isolated_on_demand(
            store, event, broker_cash=broker_cash)
        self.assertEqual(blocked.status, RESULT_PENDING)
        self.assertEqual(store.read(), before_unsettled)

        # Fixture simulates a separate, independently verified settlement.
        # Actual broker authentication / production lot updates do not exist.
        settled = []
        proofs = []
        for lot in before_unsettled.lots:
            row = dict(lot)
            if row["Lot ID"] in {r["Lot ID"] for r in created}:
                row["Status"] = "AVAILABLE"
                proofs.append(CashLot(
                    lot_id=row["Lot ID"], account="Best", currency="USD",
                    origin_class=row["Origin Class"], origin_asset=row["Origin Asset"],
                    remaining_native=D(row["Native Amount Remaining"]),
                    status="AVAILABLE",
                    available_at=f"2026-11-30T16:{40 + len(proofs):02d}:00+07:00",
                    source_kind="BROKER_SETTLED_SALE",
                    source_evidence_id="BROKER-SETTLEMENT-" + row["Lot ID"]))
            settled.append(row)
        simulated_proven_state = replace(before_unsettled, lots=tuple(settled))
        store = MemoryShadowStore(simulated_proven_state)
        accepted = run_isolated_on_demand(
            store, event, proven_cash_lots=tuple(proofs), broker_cash=broker_cash)
        self.assertEqual(accepted.status, RESULT_APPLIED)
        allocated = [a for a in store.read().allocations
                     if a["Investment Source ID"] == "SRC-LATER-BUY"]
        self.assertEqual(len(allocated), 4)
        self.assertEqual(sum((D(x["Native Amount Allocated"]) for x in allocated), D(0)),
                         D("29.5"))
        self.assertEqual(sum((D(x["THB Attribution"]) for x in allocated), D(0)),
                         D("885"))
        self.assertEqual(
            [(x["Origin Class"], x["Origin Asset"]) for x in allocated],
            [("FRESH_CAPITAL", None), ("REALIZED_PROFIT", "NVDA"),
             ("LEGACY_UNKNOWN", None), ("REALIZED_PROFIT", "TTWO")])

    def test_03_mixed_partial_sell_followed_by_full_sell_closes_basis(self):
        partial, baseline = sell_fixture()
        store = MemoryShadowStore(baseline)
        first = run_isolated_on_demand(store, partial)
        self.assertEqual(first.status, RESULT_APPLIED)
        prior = store.read()
        self.assertEqual(sum((D(x["THB Attribution Remaining"]) for x in prior.allocations), D(0)),
                         D("2250"))
        full = CanonicalSell(
            source_id="SRC-SELL-FULL", account="Best", asset="TTWO", currency="USD",
            quantity_before=D("75"), sell_quantity=D("75"), basis_before_thb=D("2250"),
            disposed_basis_thb=D("2250"), net_proceeds_native=D("75"),
            net_cash_flow_thb=D("2250"), realized_pnl_thb=D("0"),
            sell_fx_thb_per_native=D("30"))
        event = ShadowEvent(full.source_id, "2026-11-30T17:30:00+07:00",
                            "BROKER-SELL-FULL", sell=full)
        row = {
            "Source ID": full.source_id, "Date": "2026-11-30", "Action": "SELL",
            "Account": "Best", "Asset": "TTWO", "Currency": "USD",
            "Quantity": "75", "FX Rate": "30", "Cost Basis Change THB": "-2250",
            "Realized P&L THB": "0", "Net Cash Flow THB": "2250",
            "Running Qty": "0", "Running Cost Basis THB": "0", "Data Check": "OK",
        }
        state = replace(prior, transactions=prior.transactions + (row,))
        store = MemoryShadowStore(state)
        second = run_isolated_on_demand(store, event)
        self.assertEqual(second.status, RESULT_APPLIED)
        final = store.read()
        self.assertEqual(sum((D(x["THB Attribution Remaining"]) for x in final.allocations), D(0)),
                         D(0))
        self.assertEqual(sum((D(x["Native Amount Remaining Invested"]) for x in final.allocations), D(0)),
                         D(0))
        self.assertTrue(all(x["Status"] != "AVAILABLE" for x in final.lots[3:]))
        self.assertEqual(final.transactions, state.transactions)

    def test_04_loss_and_zero_proceeds_never_manufacture_cash(self):
        for native, pnl, basis, qty in [
            ("20", "-150", "750", "25"),
            ("0", "-3000", "3000", "100"),
        ]:
            with self.subTest(native=native):
                event, state = sell_fixture(native, basis, pnl, qty)
                store = MemoryShadowStore(state)
                result = run_isolated_on_demand(store, event)
                self.assertEqual(result.status, RESULT_APPLIED)
                generated = store.read().lots[3:]
                self.assertEqual(
                    sum((D(x["Native Amount Created"]) for x in generated), D(0)),
                    D(native))
                self.assertFalse(any(x["Origin Class"] == "REALIZED_PROFIT" and
                                     x["Origin Asset"] == "TTWO" for x in generated))
                self.assertTrue(all(x["Status"] != "AVAILABLE" for x in generated))

    def test_05_duplicate_screenshot_source_id_and_correction_stop(self):
        event, lots, cash, initial = buy_fixture()
        store = MemoryShadowStore(initial)
        self.assertEqual(run_isolated_on_demand(
            store, event, proven_cash_lots=lots, broker_cash=cash).status, RESULT_APPLIED)
        committed = store.read()
        self.assertEqual(run_isolated_on_demand(
            store, event, proven_cash_lots=lots, broker_cash=cash).status, RESULT_NOOP)
        self.assertEqual(run_isolated_on_demand(
            store, event, proven_cash_lots=lots,
            broker_cash=replace(cash, evidence_id="CHANGED-CASH-EVIDENCE")).status, RESULT_STOP)
        self.assertEqual(store.read(), committed)

    def test_06_currency_account_fx_evidence_and_ledger_mismatch(self):
        event, lots, cash, initial = buy_fixture()
        cases = [
            (replace(event, buy=replace(event.buy, currency="USDT")), lots, cash),
            (event, lots, replace(cash, account="Mom")),
            (event, lots, replace(cash, currency="USDT")),
            (replace(event, buy=replace(event.buy, fx_thb_per_native=D("32"))),
             lots, cash),
        ]
        for tested, proof, account_balance in cases:
            with self.subTest(tested=tested, balance=account_balance):
                store = MemoryShadowStore(initial)
                result = run_isolated_on_demand(
                    store, tested, proven_cash_lots=proof, broker_cash=account_balance)
                self.assertIn(result.status, (RESULT_PENDING, RESULT_STOP))
                self.assertEqual(store.read(), initial)

    def test_07_withdrawal_reduces_verified_cash_fail_closed(self):
        event, lots, cash, initial = buy_fixture()
        store = MemoryShadowStore(initial)
        after_withdrawal = replace(cash, available_native=D("89"))
        outcome = run_isolated_on_demand(
            store, event, proven_cash_lots=lots, broker_cash=after_withdrawal)
        self.assertEqual(outcome.status, RESULT_PENDING)
        self.assertEqual(outcome.reason, "VERIFIED_CASH_INSUFFICIENT")
        self.assertEqual(store.read(), initial)

    def test_08_backdated_or_inconsistent_quantity_stops_for_review(self):
        event, lots, cash, initial = buy_fixture()
        store = MemoryShadowStore(initial)
        self.assertEqual(run_isolated_on_demand(
            store, event, proven_cash_lots=lots, broker_cash=cash).status, RESULT_APPLIED)
        now = store.read()
        older = "SRC-EARLIER"
        earlier = replace(event, source_id=older,
                          executed_at="2026-11-29T14:05:00+07:00",
                          buy=replace(event.buy, source_id=older,
                                      executed_at="2026-11-29T14:05:00+07:00"))
        older_row = {**now.transactions[0], "Source ID": older, "Date": "2026-11-29"}
        new_state = replace(now, transactions=now.transactions + (older_row,))
        check = MemoryShadowStore(new_state)
        self.assertEqual(run_isolated_on_demand(
            check, earlier, proven_cash_lots=lots, broker_cash=cash).status, RESULT_STOP)
        self.assertEqual(check.read(), new_state)

        sale, baseline = sell_fixture()
        inaccurate = replace(sale, sell=replace(sale.sell, sell_quantity=D("26")))
        sale_store = MemoryShadowStore(baseline)
        self.assertEqual(run_isolated_on_demand(
            sale_store, inaccurate).status, RESULT_STOP)
        self.assertEqual(sale_store.read(), baseline)

    def test_09_fixture_write_failure_and_readback_tamper_recovery_only(self):
        event, lots, cash, initial = buy_fixture()
        for kind in ("write", "readback"):
            with self.subTest(kind=kind):
                store = MemoryShadowStore(initial)
                if kind == "write":
                    store.fail_before_commit = True
                else:
                    store.tamper_readback = True
                result = run_isolated_on_demand(
                    store, event, proven_cash_lots=lots, broker_cash=cash)
                self.assertEqual(result.status, RESULT_STOP)
                self.assertEqual(store.read(), initial)
                self.assertEqual(store.read().protected_fingerprint,
                                 initial.protected_fingerprint)

    def test_10_native_and_thb_accounting_untouched_across_previews(self):
        event, lots, cash, state = buy_fixture()
        store = MemoryShadowStore(state)
        self.assertEqual(run_isolated_on_demand(
            store, event, proven_cash_lots=lots, broker_cash=cash).status, RESULT_APPLIED)
        after = store.read()
        self.assertEqual(after.transactions, state.transactions)
        self.assertEqual(after.protected_fingerprint, state.protected_fingerprint)
        self.assertEqual(sum((D(row["Native Amount Allocated"]) for row in after.allocations),
                             D(0)), D("90"))
        self.assertEqual(sum((D(row["THB Attribution Remaining"]) for row in after.allocations),
                             D(0)), D("3150"))


if __name__ == "__main__":
    unittest.main()
