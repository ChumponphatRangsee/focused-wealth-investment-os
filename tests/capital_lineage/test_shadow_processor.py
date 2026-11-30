"""Offline Phase 4 fixture-only on-demand pipeline tests (no live adapters)."""
from copy import deepcopy
from dataclasses import replace
from decimal import Decimal as D
import unittest

from capital_lineage.funding_allocation import (
    CashLot, FundingRequest, PreBuyCashEvidence,
)
from capital_lineage.partial_sell import CanonicalSell
from capital_lineage.shadow_processor import (
    MemoryShadowStore, ShadowSnapshot, ShadowEvent,
    RESULT_APPLIED, RESULT_PENDING, RESULT_NOOP, RESULT_STOP,
    run_isolated_on_demand,
)


def buy_fixture():
    event = ShadowEvent(
        "SRC-TEST-BUY", "2026-11-30T14:05:00+07:00", "BROKER-TRADE-RECEIPT",
        buy=FundingRequest(
            "SRC-TEST-BUY", "Best", "TTWO", "USD", D("90"), D("3150"),
            D("35"), "2026-11-30T14:05:00+07:00"
        ),
    )
    ledger = {
        "Source ID": event.source_id, "Date": "2026-11-30",
        "Action": "BUY", "Account": "Best", "Asset": "TTWO", "Currency": "USD",
        "Quantity": "3", "FX Rate": "35", "Cost Basis Change THB": "3150",
        "Net Cash Flow THB": "-3150", "Data Check": "OK",
    }
    lots = (
        _lot("LOT-A", "FRESH_CAPITAL", "40", "1400", "AVAILABLE", None),
        _lot("LOT-B", "REALIZED_PROFIT", "60", "2100", "AVAILABLE", "NVDA"),
    )
    proofs = (
        CashLot("LOT-A", "Best", "USD", "FRESH_CAPITAL", None, D("40"),
                "AVAILABLE", "2026-11-30T13:00:00+07:00",
                "BROKER_CONFIRMED_DEPOSIT", "BANK-1"),
        CashLot("LOT-B", "Best", "USD", "REALIZED_PROFIT", "NVDA", D("60"),
                "AVAILABLE", "2026-11-30T13:10:00+07:00",
                "BROKER_SETTLED_SALE", "TRADE-SETTLEMENT-2"),
    )
    cash = PreBuyCashEvidence(
        "Best", "USD", D("100"), "2026-11-30T13:55:00+07:00",
        "2026-11-30T14:05:00+07:00", "VERIFIED-BROKER-CASH-3", True,
    )
    return event, proofs, cash, ShadowSnapshot(
        0, (ledger,), lots, (), "PROTECTED-ACCOUNTING-SHA256-FIXTURE"
    )


def _lot(lot_id, origin, native, thb, status, origin_asset):
    return {
        "Lot ID": lot_id, "Account": "Best", "Currency": "USD",
        "Origin Class": origin, "Origin Asset": origin_asset,
        "Native Amount Remaining": native, "THB Attribution Remaining": thb,
        "Status": status, "Notes": "Fixture: independently sourced",
    }


def sell_fixture(net="29.5", basis="750", pnl="135", quantity="25"):
    event = ShadowEvent(
        "SRC-TEST-SELL", "2026-11-30T16:00:00+07:00",
        "BROKER-EXEC-SELL-RECEIPT",
        sell=CanonicalSell(
            source_id="SRC-TEST-SELL", account="Best", asset="TTWO", currency="USD",
            quantity_before=D("100"), sell_quantity=D(quantity),
            basis_before_thb=D("3000"), disposed_basis_thb=D(basis),
            net_proceeds_native=D(net), net_cash_flow_thb=D(net) * D("30"),
            realized_pnl_thb=D(pnl), sell_fx_thb_per_native=D("30"),
        ),
    )
    ledger = {
        "Source ID": event.source_id, "Date": "2026-11-30",
        "Action": "SELL", "Account": "Best", "Asset": "TTWO", "Currency": "USD",
        "Quantity": quantity, "FX Rate": "30",
        "Cost Basis Change THB": str(-D(basis)),
        "Realized P&L THB": pnl,
        "Net Cash Flow THB": str(D(net) * D("30")),
        "Running Qty": str(D("100") - D(quantity)),
        "Running Cost Basis THB": str(D("3000") - D(basis)),
        "Data Check": "OK",
    }
    sources = [
        ("OLD-A", "FRESH_CAPITAL", None, "20", "600"),
        ("OLD-B", "REALIZED_PROFIT", "NVDA", "60", "1800"),
        ("OLD-C", "LEGACY_UNKNOWN", None, "20", "600"),
    ]
    lots = tuple(_lot(lid, origin, "0", "0", "ALLOCATED", source)
                 for lid, origin, source, _, _ in sources)
    allocations = tuple({
        "Allocation ID": "ALLOC-" + lid, "Capital Lot ID": lid,
        "Investment Source ID": "SRC-ORIGINAL-BUY", "Source Type": "BUY",
        "Account": "Best", "Asset": "TTWO", "Native Currency": "USD",
        "Origin Class": origin, "Origin Asset": source,
        "Native Amount Allocated": native, "Native Amount Remaining Invested": native,
        "THB Attribution": thb, "THB Attribution Remaining": thb,
        "Notes": "original existing capital mix",
    } for lid, origin, source, native, thb in sources)
    return event, ShadowSnapshot(
        0, (ledger,), lots, allocations, "PROTECTED-ACCOUNTING-SHA256-FIXTURE"
    )


def invoke_buy(event=None, proofs=None, cash=None, snapshot=None):
    e, p, c, s = buy_fixture()
    store = MemoryShadowStore(snapshot if snapshot is not None else s)
    result = run_isolated_on_demand(
        store, event if event is not None else e,
        proven_cash_lots=proofs if proofs is not None else p,
        broker_cash=cash if cash is not None else c,
    )
    return result, store


class IsolatedPhase4Tests(unittest.TestCase):
    def test_buy_atomic_two_tab_write_and_cost_basis_preserved(self):
        result, store = invoke_buy()
        state = store.read()
        self.assertEqual(result.status, RESULT_APPLIED)
        self.assertEqual(result.created_allocations, 2)
        self.assertEqual(state.revision, 1)
        self.assertEqual(len(state.allocations), 2)
        self.assertEqual([D(x["Native Amount Allocated"]) for x in state.allocations],
                         [D("40"), D("50")])
        self.assertEqual(sum(D(x["THB Attribution Remaining"]) for x in state.allocations), D("3150"))
        self.assertEqual([D(x["Native Amount Remaining"]) for x in state.lots], [D("0"), D("10")])
        self.assertEqual(state.transactions, buy_fixture()[3].transactions)
        self.assertEqual(state.protected_fingerprint, "PROTECTED-ACCOUNTING-SHA256-FIXTURE")

    def test_buy_duplicate_source_id_exactly_noop(self):
        e,p,c,s = buy_fixture()
        store = MemoryShadowStore(s)
        first = run_isolated_on_demand(store,e,proven_cash_lots=p,broker_cash=c)
        self.assertEqual(first.status, RESULT_APPLIED)
        after = store.read()
        again = run_isolated_on_demand(store,e,proven_cash_lots=p,broker_cash=c)
        self.assertEqual(again.status, RESULT_NOOP)
        self.assertEqual(after, store.read())

    def test_changed_source_or_evidence_fails_review(self):
        e,p,c,s = buy_fixture()
        store = MemoryShadowStore(s)
        run_isolated_on_demand(store,e,proven_cash_lots=p,broker_cash=c)
        before = store.read()
        changed = run_isolated_on_demand(store,e,proven_cash_lots=p,
                                         broker_cash=replace(c,evidence_id="NEW"))
        self.assertEqual(changed.status, RESULT_STOP)
        self.assertIn("SOURCE_ID_CHANGED", changed.reason)
        self.assertEqual(before, store.read())

    def test_missing_or_uncertified_cash_pending_without_any_write(self):
        e,p,c,s = buy_fixture()
        store = MemoryShadowStore(s)
        result = run_isolated_on_demand(store,e,proven_cash_lots=p)
        self.assertEqual(result.status, RESULT_PENDING)
        self.assertEqual(result.created_allocations, 0)
        self.assertEqual(store.read(), s)

    def test_no_available_lots_real_phase1_gate_pending(self):
        e,p,c,s = buy_fixture()
        changed = replace(s, lots=tuple({**lot, "Status": "ALLOCATED"} for lot in s.lots))
        store = MemoryShadowStore(changed)
        result = run_isolated_on_demand(store,e,proven_cash_lots=(),broker_cash=c)
        self.assertEqual(result.status, RESULT_PENDING)
        self.assertEqual(store.read(), changed)

    def test_proof_must_match_actual_shadow_lot(self):
        e,p,c,s = buy_fixture()
        store = MemoryShadowStore(s)
        changed_proof = (replace(p[0],remaining_native=D("90")), p[1])
        result = run_isolated_on_demand(store,e,proven_cash_lots=changed_proof,broker_cash=c)
        self.assertEqual(result.status, RESULT_STOP)
        self.assertIn("CASH_LOT_NATIVE",result.reason)
        self.assertEqual(store.read(), s)

    def test_atomic_failure_leaves_both_shadow_tabs_untouched(self):
        e,p,c,s = buy_fixture()
        store = MemoryShadowStore(s)
        store.fail_before_commit=True
        result = run_isolated_on_demand(store,e,proven_cash_lots=p,broker_cash=c)
        self.assertEqual(result.status, RESULT_STOP)
        self.assertEqual(store.read(),s)

    def test_bad_readback_restores_fixture_before_state(self):
        e,p,c,s=buy_fixture()
        store=MemoryShadowStore(s)
        store.tamper_readback=True
        result=run_isolated_on_demand(store,e,proven_cash_lots=p,broker_cash=c)
        self.assertEqual(result.status,RESULT_STOP)
        self.assertEqual(result.reason,"READBACK_MISMATCH_ROLLED_BACK_FIXTURE")
        self.assertEqual(store.read(),s)

    def test_sell_reduces_existing_origin_and_quarantines_returned_lots(self):
        event,state=sell_fixture()
        store=MemoryShadowStore(state)
        result=run_isolated_on_demand(store,event)
        now=store.read()
        self.assertEqual(result.status,RESULT_APPLIED)
        self.assertEqual(result.created_lots,4)
        self.assertEqual(len(now.lots),7)
        self.assertEqual([D(x["THB Attribution Remaining"]) for x in now.allocations],
                         [D("450"),D("1350"),D("450")])
        created=now.lots[3:]
        self.assertTrue(all(x["Status"]=="QUARANTINED_UNRESOLVED" for x in created))
        self.assertEqual(sum(D(x["Native Amount Created"]) for x in created),D("29.5"))
        self.assertEqual([D(x["Native Amount Created"]) for x in created[:3]],
                         [D("5"),D("15"),D("5")])
        self.assertEqual(created[3]["Origin Class"],"REALIZED_PROFIT")
        self.assertEqual(created[3]["Origin Asset"],"TTWO")
        self.assertEqual(created[1]["Origin Asset"],"NVDA")
        self.assertEqual(now.transactions,state.transactions)
        self.assertEqual(now.protected_fingerprint,state.protected_fingerprint)

    def test_sell_replay_noop_even_if_prior_buy_allocation_notes_changed(self):
        e,s=sell_fixture()
        store=MemoryShadowStore(s)
        first=run_isolated_on_demand(store,e)
        self.assertEqual(first.status,RESULT_APPLIED)
        before=store.read()
        second=run_isolated_on_demand(store,e)
        self.assertEqual(second.status,RESULT_NOOP)
        self.assertEqual(before,store.read())

    def test_loss_sell_returns_only_proceeds_not_the_lost_basis(self):
        e,s=sell_fixture(net="20",basis="750",pnl="-150")
        store=MemoryShadowStore(s)
        result=run_isolated_on_demand(store,e)
        self.assertEqual(result.status,RESULT_APPLIED)
        created=store.read().lots[3:]
        self.assertEqual(len(created),3)
        self.assertEqual(sum(D(x["Native Amount Created"]) for x in created),D("20"))
        self.assertFalse(any(x["Origin Asset"]=="TTWO" for x in created))

    def test_zero_proceeds_full_loss_is_idempotent(self):
        e,s=sell_fixture(net="0",basis="3000",pnl="-3000",quantity="100")
        store=MemoryShadowStore(s)
        result=run_isolated_on_demand(store,e)
        self.assertEqual(result.status,RESULT_APPLIED)
        self.assertEqual(result.created_lots,0)
        self.assertEqual([D(x["THB Attribution Remaining"]) for x in store.read().allocations],
                         [D("0"),D("0"),D("0")])
        self.assertEqual(run_isolated_on_demand(store,e).status,RESULT_NOOP)

    def test_sell_parent_lot_missing_stops_without_any_mutation(self):
        e,s=sell_fixture()
        bad=replace(s,lots=s.lots[1:])
        store=MemoryShadowStore(bad)
        result=run_isolated_on_demand(store,e)
        self.assertEqual(result.status,RESULT_STOP)
        self.assertEqual(result.reason,"INVESTED_SOURCE_LOT_MISSING")
        self.assertEqual(store.read(),bad)

    def test_sell_account_currency_and_qty_against_canonical(self):
        e,s=sell_fixture()
        for changed in (
            replace(e,sell=replace(e.sell,currency="USDT")),
            replace(e,sell=replace(e.sell,quantity_before=D("101"))),
            replace(e,sell=replace(e.sell,disposed_basis_thb=D("760"))),
        ):
            with self.subTest(changed=changed):
                store=MemoryShadowStore(s)
                outcome=run_isolated_on_demand(store,changed)
                self.assertEqual(outcome.status,RESULT_STOP)
                self.assertEqual(store.read(),s)

    def test_backdated_new_trade_refused(self):
        e,p,c,s=buy_fixture()
        store=MemoryShadowStore(s)
        run_isolated_on_demand(store,e,proven_cash_lots=p,broker_cash=c)
        prior=store.read()
        older_id="SRC-OLDER"
        earlier=replace(e,source_id=older_id,executed_at="2026-11-29T14:05:00+07:00",
                        buy=replace(e.buy,source_id=older_id,executed_at="2026-11-29T14:05:00+07:00"))
        old_row={**prior.transactions[0],"Source ID":older_id,"Date":"2026-11-29"}
        new_state=replace(prior,transactions=prior.transactions+(old_row,))
        store=MemoryShadowStore(new_state)
        result=run_isolated_on_demand(store,earlier,proven_cash_lots=p,broker_cash=c)
        self.assertEqual(result.status,RESULT_STOP)
        self.assertEqual(result.reason,"BACKDATED_OR_CORRECTED_EVENT_REQUIRES_REVIEW")
        self.assertEqual(store.read(),new_state)

    def test_duplicate_source_in_ledger_stops(self):
        e,p,c,s=buy_fixture()
        dup=replace(s,transactions=s.transactions+s.transactions)
        result,store=invoke_buy(snapshot=dup)
        self.assertEqual(result.status,RESULT_STOP)
        self.assertEqual(store.read(),dup)

    def test_preexisting_historical_source_requires_manual_reconciliation(self):
        e,p,c,s=buy_fixture()
        historical=replace(s,allocations=({"Allocation ID":"OLD-1",
                    "Investment Source ID":e.source_id,"Notes":"Historical migration"},))
        outcome,store=invoke_buy(snapshot=historical)
        self.assertEqual(outcome.status,RESULT_STOP)
        self.assertIn("PREEXISTING_SOURCE",outcome.reason)
        self.assertEqual(store.read(),historical)

    def test_real_sheet_mixed_serial_date_fails_closed_without_conversion_proof(self):
        e,p,c,s=buy_fixture()
        row={**s.transactions[0],"Date":46356}
        serial=replace(s,transactions=(row,))
        result,store=invoke_buy(snapshot=serial)
        self.assertEqual(result.status,RESULT_STOP)
        self.assertIn("CANONICAL_DATE_NEEDS",result.reason)
        self.assertEqual(store.read(),serial)

    def test_no_production_store_adapter_can_be_passed(self):
        e,p,c,s=buy_fixture()
        outcome=run_isolated_on_demand(object(),e,proven_cash_lots=p,broker_cash=c)
        self.assertEqual(outcome.status,RESULT_STOP)
        self.assertEqual(outcome.reason,"PRODUCTION_ADAPTER_NOT_IMPLEMENTED")


if __name__=="__main__":
    unittest.main()
