"""Phase 7 workflow acceptance: parsed screenshot → canonical ledger → shadow → copy.

All broker receipts in these tests are synthetic. The verifier is a fake
test-only injection; no live Dime verification, Google API or Production writes.
"""
from dataclasses import replace
from datetime import datetime, date
from decimal import Decimal as D
import unittest

from capital_lineage.copy_only_e2e import (
    TRANSACTION_HEADERS, LOT_HEADERS, ALLOCATION_HEADERS,
    COPY_PENDING, COPY_READY, COPY_REVIEW, COPY_NOOP,
    CopySheetTables, ParsedDimeTrade, _date, parse_copy_tables,
    prepare_copy_only_e2e, apply_prepared_copy_plan,
)
from capital_lineage.copy_only_sheet_writer import (
    CopyOnlyLineageWriter, CopyScopeError, CellRef, LOTS, ALLOCATIONS,
    WRITE_PASS, RecoveryUnverifiedError,
)
from capital_lineage.partial_sell import CanonicalSell
from capital_lineage.shadow_processor import (
    ShadowEvent, ShadowSnapshot, MemoryShadowStore, run_isolated_on_demand, RESULT_APPLIED,
)
from test_copy_only_sheet_writer import FakeTransport, writer
from test_shadow_processor import buy_fixture


OK_CHECKS = (
    {"Check": "Overall Operational Status", "Status": "OK"},
    {"Check": "Capital Lineage Shadow Status", "Status": "OK"},
)
COPY_ORIGIN = "Synthetic fixtures, not broker-authenticated money"


def matrix(headers, records):
    return (tuple(headers),) + tuple(
        tuple(r.get(col) for col in headers) for r in records
    )


def screenshot(event, *, qty="3", price="10", fee="0"):
    trade = event.buy if event.buy is not None else event.sell
    return ParsedDimeTrade(
        event.source_id, "FIXTURE_SCREENSHOT_ONLY", event.execution_evidence_id,
        trade.account, trade.asset, "BUY" if event.buy else "SELL",
        event.executed_at, D(qty), trade.currency, D(price), D(fee),
        "Quote Currency",
    )


def fake_verifier(s, e):
    # The implementation does not supply this. Only these fixtures use it.
    return s.screenshot_id == "FIXTURE_SCREENSHOT_ONLY" and (
        s.execution_receipt_id == e.execution_evidence_id
    )


def tables_from_state(state, *, date_serial=False, checks=OK_CHECKS):
    rows = []
    for i, row in enumerate(state.transactions):
        enriched = {**row, "Price": 10, "Fee": 0, "Fee Unit": "Quote Currency"}
        if date_serial:
            dt = datetime.strptime(row["Date"], "%Y-%m-%d").date()
            enriched["Date"] = (dt - date(1899, 12, 30)).days
        rows.append(enriched)
    return CopySheetTables(
        transactions=matrix(TRANSACTION_HEADERS, rows),
        lots=matrix(LOT_HEADERS, state.lots),
        allocations=matrix(ALLOCATION_HEADERS, state.allocations),
        checks=checks,
        protected_fingerprint=state.protected_fingerprint,
    )


def seeded_fake_for_plan(plan):
    fake = FakeTransport()
    fake.protected = plan.expected_protected_fingerprint
    for item in plan.changes:
        if item.before is not None:
            fake.cells[item.cell] = item.before
    return fake


class Phase7E2ETests(unittest.TestCase):
    def test_01_google_serial_normalization_no_invented_time(self):
        e, proofs, cash, snap = buy_fixture()
        raw = tables_from_state(snap, date_serial=True)
        parsed = parse_copy_tables(raw)
        self.assertEqual(parsed.transactions[0]["Date"], "2026-11-30")
        p = prepare_copy_only_e2e(raw, e, screenshot(e),
                                  receipt_verifier=fake_verifier,
                                  proven_cash_lots=proofs, broker_cash=cash)
        self.assertEqual(p.status, COPY_READY)
        self.assertGreater(len(p.changes), 0)

    def test_02_missing_real_receipt_verifier_never_generates_writes(self):
        e, proofs, cash, snap = buy_fixture()
        p = prepare_copy_only_e2e(tables_from_state(snap), e, screenshot(e),
                                  proven_cash_lots=proofs, broker_cash=cash)
        self.assertEqual(p.status, COPY_PENDING)
        self.assertEqual(p.reason, "INDEPENDENT_BROKER_VERIFIER_NOT_CONFIGURED")
        self.assertEqual(p.changes, ())

    def test_03_denied_broker_attestation_stops_before_shadow_write(self):
        e, proofs, cash, snap = buy_fixture()
        p = prepare_copy_only_e2e(tables_from_state(snap), e, screenshot(e),
                                  receipt_verifier=lambda *_: False,
                                  proven_cash_lots=proofs, broker_cash=cash)
        self.assertEqual(p.status, COPY_PENDING)
        self.assertFalse(p.changes)

    def test_04_synthetic_buy_creates_copy_only_cell_diffs_and_writes(self):
        e, proofs, cash, snap = buy_fixture()
        p = prepare_copy_only_e2e(tables_from_state(snap), e, screenshot(e),
                                  receipt_verifier=fake_verifier,
                                  proven_cash_lots=proofs, broker_cash=cash)
        self.assertEqual(p.status, COPY_READY)
        self.assertEqual(p.created_allocations, 2)
        self.assertEqual(p.created_lots, 0)
        self.assertFalse(p.production_write_allowed)
        self.assertTrue(all(x.cell.tab in (LOTS, ALLOCATIONS) for x in p.changes))
        fake = seeded_fake_for_plan(p)
        receipt = apply_prepared_copy_plan(p, writer(fake))
        self.assertEqual(receipt.status, WRITE_PASS)
        self.assertEqual(receipt.production_writes, 0)
        self.assertTrue(all(list(x) == ["updateCells"] for batch in fake.calls for x in batch))

    def test_05_missing_independent_cash_receipts_pending(self):
        e, proofs, cash, snap = buy_fixture()
        p = prepare_copy_only_e2e(tables_from_state(snap), e, screenshot(e),
                                  receipt_verifier=fake_verifier, broker_cash=cash)
        self.assertEqual(p.status, COPY_PENDING)
        self.assertIn("EVIDENCED_LOTS_INSUFFICIENT", p.reason)
        self.assertFalse(p.changes)

    def test_06_screen_canonical_account_and_quantity_mismatch_halt(self):
        e, proofs, cash, snap = buy_fixture()
        s = screenshot(e)
        for modified in (replace(s, account="Mom"), replace(s, quantity=D("99")),
                         replace(s, fee=D("12")), replace(s, execution_receipt_id="WRONG")):
            with self.subTest(modified=modified):
                p = prepare_copy_only_e2e(
                    tables_from_state(snap), e, modified,
                    receipt_verifier=fake_verifier, proven_cash_lots=proofs,
                    broker_cash=cash)
                self.assertEqual(p.status, COPY_REVIEW)
                self.assertFalse(p.changes)

    def test_07_duplicate_source_ids_fail_closed(self):
        e, proofs, cash, snap = buy_fixture()
        duplicate = replace(snap, transactions=snap.transactions + snap.transactions)
        p = prepare_copy_only_e2e(
            tables_from_state(duplicate), e, screenshot(e),
            receipt_verifier=fake_verifier, proven_cash_lots=proofs, broker_cash=cash)
        self.assertEqual(p.status, COPY_REVIEW)
        self.assertIn("DUPLICATE", p.reason)

    def test_08_fail_if_core_or_lineage_checks_not_ok(self):
        e, proofs, cash, snap = buy_fixture()
        for key in ("Overall Operational Status", "Capital Lineage Shadow Status"):
            checks = tuple({**x, "Status": "ERROR"} if x["Check"] == key else x for x in OK_CHECKS)
            p = prepare_copy_only_e2e(tables_from_state(snap, checks=checks), e,
                                      screenshot(e), receipt_verifier=fake_verifier,
                                      proven_cash_lots=proofs, broker_cash=cash)
            self.assertEqual(p.status, COPY_REVIEW)
            self.assertEqual(p.changes, ())

    def test_09_replay_same_source_is_noop_without_writes(self):
        e, proofs, cash, snap = buy_fixture()
        store = MemoryShadowStore(snap)
        self.assertEqual(run_isolated_on_demand(
            store, e, proven_cash_lots=proofs, broker_cash=cash).status, RESULT_APPLIED)
        done = store.read()
        p = prepare_copy_only_e2e(
            tables_from_state(done), e, screenshot(e), receipt_verifier=fake_verifier,
            proven_cash_lots=proofs, broker_cash=cash)
        self.assertEqual(p.status, COPY_NOOP)
        self.assertEqual(p.changes, ())

    def test_10_copy_only_stale_cells_stop_before_any_write(self):
        e, proofs, cash, snap = buy_fixture()
        plan = prepare_copy_only_e2e(
            tables_from_state(snap), e, screenshot(e), receipt_verifier=fake_verifier,
            proven_cash_lots=proofs, broker_cash=cash)
        self.assertEqual(plan.status, COPY_READY)
        fake = seeded_fake_for_plan(plan)
        target = plan.changes[0].cell
        fake.cells[target] = {"stringValue": "SOMEONE_EDITED_AFTER_SNAPSHOT"}
        with self.assertRaises(CopyScopeError):
            apply_prepared_copy_plan(plan, writer(fake))
        self.assertEqual(fake.calls, [])

    def test_11_unexpected_external_change_during_write_requires_manual_review(self):
        e, proofs, cash, snap = buy_fixture()
        plan = prepare_copy_only_e2e(
            tables_from_state(snap), e, screenshot(e), receipt_verifier=fake_verifier,
            proven_cash_lots=proofs, broker_cash=cash)
        fake = seeded_fake_for_plan(plan)
        fake.tamper_next_readback = True
        with self.assertRaises(RecoveryUnverifiedError):
            apply_prepared_copy_plan(plan, writer(fake))
        self.assertEqual(len(fake.calls), 1)

    def test_12_invalid_serial_fraction_fails_without_trading_or_writes(self):
        e, proofs, cash, snap = buy_fixture()
        tbl = tables_from_state(snap, date_serial=True)
        rows = list(tbl.transactions)
        rows[1] = tuple(46356.5 if key=="Date" else val
                        for key,val in zip(TRANSACTION_HEADERS,rows[1]))
        p = prepare_copy_only_e2e(
            replace(tbl, transactions=tuple(rows)), e, screenshot(e),
            receipt_verifier=fake_verifier, proven_cash_lots=proofs,
            broker_cash=cash)
        self.assertEqual(p.status, COPY_REVIEW)
        self.assertIn("AMBIGUOUS_SERIAL", p.reason)

    def test_13_canonical_mixed_origin_partial_sell_is_quarantined(self):
        e, proofs, cash, snap = buy_fixture()
        store = MemoryShadowStore(snap)
        self.assertEqual(run_isolated_on_demand(
            store, e, proven_cash_lots=proofs, broker_cash=cash).status, RESULT_APPLIED)
        prior = store.read()
        s = CanonicalSell(
            source_id="SRC-TEST-SELL2", account="Best", asset="TTWO", currency="USD",
            quantity_before=D("3"), sell_quantity=D("0.75"),
            basis_before_thb=D("3150"), disposed_basis_thb=D("787.5"),
            net_proceeds_native=D("27.5"), net_cash_flow_thb=D("962.5"),
            realized_pnl_thb=D("175"), sell_fx_thb_per_native=D("35"))
        ev = ShadowEvent(
            "SRC-TEST-SELL2", "2026-11-30T16:00:00+07:00",
            "FIXTURE_BROKER_SELL_RECEIPT", sell=s)
        ledger = {
            "Source ID": ev.source_id, "Date": "2026-11-30",
            "Account": "Best", "Asset": "TTWO", "Currency": "USD",
            "Action": "SELL", "Quantity": "0.75", "FX Rate": "35",
            "Cost Basis Change THB": "-787.5", "Realized P&L THB": "175",
            "Net Cash Flow THB": "962.5", "Running Qty": "2.25",
            "Running Cost Basis THB": "2362.5", "Data Check": "OK",
        }
        after_buy = replace(prior, transactions=prior.transactions+(ledger,))
        screen = screenshot(ev, qty="0.75")
        p = prepare_copy_only_e2e(tables_from_state(after_buy), ev, screen,
                                  receipt_verifier=fake_verifier)
        self.assertEqual(p.status, COPY_READY, p.reason)
        self.assertEqual(p.created_lots, 3)
        self.assertEqual(p.created_allocations, 0)
        statuses = [c.after["stringValue"] for c in p.changes
                    if c.cell.tab == LOTS and c.cell.col == 14 and c.after]
        self.assertEqual(statuses, ["QUARANTINED_UNRESOLVED"]*3)
        fake = seeded_fake_for_plan(p)
        self.assertEqual(apply_prepared_copy_plan(p, writer(fake)).status, WRITE_PASS)
        self.assertFalse(any(v.get("stringValue")=="AVAILABLE"
                             for v in fake.cells.values()
                             if isinstance(v,dict)))

    def test_14_no_event_returns_pending(self):
        e, proofs, cash, snap = buy_fixture()
        p = prepare_copy_only_e2e(tables_from_state(snap), None)
        self.assertEqual(p.status, COPY_PENDING)
        self.assertEqual(p.reason,"NO_POSTED_TRADE_SELECTED")

    def test_15_protected_canonical_revision_changed_between_plan_and_write(self):
        e, proofs, cash, snap = buy_fixture()
        plan = prepare_copy_only_e2e(
            tables_from_state(snap), e, screenshot(e),
            receipt_verifier=fake_verifier,
            proven_cash_lots=proofs, broker_cash=cash)
        fake = seeded_fake_for_plan(plan)
        fake.protected = "CANONICAL_CHANGED_AFTER_PREVIEW"
        from capital_lineage.copy_only_e2e import E2EStop
        with self.assertRaisesRegex(E2EStop, "STALE_PROTECTED_CANONICAL_SNAPSHOT"):
            apply_prepared_copy_plan(plan, writer(fake))
        self.assertEqual(fake.calls, [])

    def test_16_copy_only_writer_never_accepts_production_id(self):
        e, proofs, cash, snap = buy_fixture()
        p = prepare_copy_only_e2e(tables_from_state(snap), e, screenshot(e),
                                  receipt_verifier=fake_verifier,
                                  proven_cash_lots=proofs, broker_cash=cash)
        fake = seeded_fake_for_plan(p)
        with self.assertRaisesRegex(CopyScopeError,"COPY_ID_MISSING_OR_EQUALS_PRODUCTION"):
            writer(fake,copy="not-the-copy-production-id").apply(p.changes)
        self.assertEqual(fake.calls, [])


if __name__ == "__main__":
    unittest.main()
