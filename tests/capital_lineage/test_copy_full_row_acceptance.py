"""Complete-row COPY-only lineage rehearsal: synthetic BUY → partial SELL → restore.

No external Sheets credentials, broker API, or Production write adapter.
The connected workbook-copy drill described in docs/CAPITAL_LINEAGE.md was
performed separately and must not be mistaken for Production certification.
"""
from decimal import Decimal as D
import unittest

from capital_lineage.copy_only_sheet_writer import (
    ALLOCATIONS, LOTS, CellChange, CellRef, CopyScopeError,
    RecoveryUnverifiedError, RESTORED, NOOP, WRITE_PASS,
)
from test_copy_only_sheet_writer import FakeTransport, writer

MARKER = "COPY_FIXTURE_ONLY_NOT_REAL_TRADE"
L = "CL-FIXTURE-LOT"
A = "CL-FIXTURE-ALLOC"


def lot_rows():
    return (
        [f"{L}-A", "Best", "2026-11-30", "USD", "FRESH_CAPITAL", None,
         "COPY-OPENING", None, "NOT_AUTHENTICATED", None,
         40, 0, 1400, 0, "INVESTED", "UNKNOWN", MARKER],
        [f"{L}-B", "Best", "2026-11-30", "USD", "REALIZED_PROFIT", "NVDA",
         "COPY-OPENING", None, "NOT_AUTHENTICATED", None,
         50, 0, 1750, 0, "INVESTED", "UNKNOWN", MARKER],
        ["CL-FIXTURE-RETURN-A", "Best", "2026-11-30", "USD", "FRESH_CAPITAL", None,
         "COPY-SELL", f"{L}-A", "NOT_AUTHENTICATED", None,
         10, 10, 350, 350, "QUARANTINED_UNRESOLVED", "UNKNOWN", MARKER],
        ["CL-FIXTURE-RETURN-B", "Best", "2026-11-30", "USD", "REALIZED_PROFIT", "NVDA",
         "COPY-SELL", f"{L}-B", "NOT_AUTHENTICATED", None,
         12.5, 12.5, 437.5, 437.5, "QUARANTINED_UNRESOLVED", "UNKNOWN", MARKER],
        ["CL-FIXTURE-NEW-PROFIT", "Best", "2026-11-30", "USD",
         "REALIZED_PROFIT", "COPY_FIXTURE_ASSET", "COPY-SELL", None,
         "NOT_AUTHENTICATED", None, 5, 5, 175, 175,
         "QUARANTINED_UNRESOLVED", "UNKNOWN", MARKER],
    )


def allocation_rows():
    return (
        [f"{A}-A", "COPY-TEST-SRC-BUY", "BUY", f"{L}-A", "Best",
         "COPY_FIXTURE_ASSET", "USD", 40, 40, 1400, 1400,
         "2026-11-30", "FRESH_CAPITAL", None, "UNKNOWN", MARKER],
        [f"{A}-B", "COPY-TEST-SRC-BUY", "BUY", f"{L}-B", "Best",
         "COPY_FIXTURE_ASSET", "USD", 50, 50, 1750, 1750,
         "2026-11-30", "REALIZED_PROFIT", "NVDA", "UNKNOWN", MARKER],
    )


def typed(value):
    if value is None:
        return None
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return {"numberValue": value}
    return {"stringValue": value}


def insert_row(tab, index, values):
    return tuple(CellChange(CellRef(tab, index, i), None, typed(v))
                 for i, v in enumerate(values) if v is not None)


def seed_fixture(store):
    lots = lot_rows()
    allocations = allocation_rows()
    seed = (insert_row(LOTS, 39, lots[0])
            + insert_row(LOTS, 40, lots[1])
            + insert_row(ALLOCATIONS, 39, allocations[0])
            + insert_row(ALLOCATIONS, 40, allocations[1]))
    result = writer(store).apply(seed)
    assert result.status == WRITE_PASS
    return seed


def sell_fixture_changes():
    lots = lot_rows()
    return (
        insert_row(LOTS, 41, lots[2])
        + insert_row(LOTS, 42, lots[3])
        + insert_row(LOTS, 43, lots[4])
        + (
            CellChange(CellRef(ALLOCATIONS, 39, 8),
                       {"numberValue": 40}, {"numberValue": 30}),
            CellChange(CellRef(ALLOCATIONS, 39, 10),
                       {"numberValue": 1400}, {"numberValue": 1050}),
            CellChange(CellRef(ALLOCATIONS, 40, 8),
                       {"numberValue": 50}, {"numberValue": 37.5}),
            CellChange(CellRef(ALLOCATIONS, 40, 10),
                       {"numberValue": 1750}, {"numberValue": 1312.5}),
        )
    )


def restore_everything(store):
    changes = tuple(CellChange(cell, value, None)
                    for cell, value in sorted(
                        store.cells.items(), key=lambda t: (
                            t[0].tab, t[0].row, t[0].col)))
    result = writer(store).apply(changes)
    assert result.status == WRITE_PASS
    assert store.cells == {}


class FullRowCopyWorkbookAcceptance(unittest.TestCase):
    def test_01_two_full_buy_lots_and_allocations_reconcile(self):
        fake = FakeTransport()
        changes = seed_fixture(fake)
        self.assertEqual(len(changes), len(fake.cells))
        self.assertEqual(D(str(sum(x[7] for x in allocation_rows()))), D("90"))
        self.assertEqual(D(str(sum(x[9] for x in allocation_rows()))), D("3150"))
        self.assertTrue(all(x["stringValue"] == "USD"
                            for x in (fake.cells[CellRef(LOTS, 39, 3)],
                                      fake.cells[CellRef(LOTS, 40, 3)])))
        self.assertEqual(len(fake.calls), 1)

    def test_02_partial_sell_inherits_origins_and_quarantines_cash(self):
        fake = FakeTransport()
        seed_fixture(fake)
        out = writer(fake).apply(sell_fixture_changes())
        self.assertEqual(out.status, WRITE_PASS)
        returned = lot_rows()[2:]
        self.assertEqual(D(str(sum(x[10] for x in returned))), D("27.5"))
        self.assertEqual(D(str(sum(x[12] for x in returned))), D("962.5"))
        self.assertEqual(
            [(x[4], x[5]) for x in returned],
            [("FRESH_CAPITAL", None), ("REALIZED_PROFIT", "NVDA"),
             ("REALIZED_PROFIT", "COPY_FIXTURE_ASSET")],
        )
        self.assertTrue(all(x[14] == "QUARANTINED_UNRESOLVED" for x in returned))
        native_remaining = (
            fake.cells[CellRef(ALLOCATIONS, 39, 8)]["numberValue"]
            + fake.cells[CellRef(ALLOCATIONS, 40, 8)]["numberValue"]
        )
        thb_remaining = (
            fake.cells[CellRef(ALLOCATIONS, 39, 10)]["numberValue"]
            + fake.cells[CellRef(ALLOCATIONS, 40, 10)]["numberValue"]
        )
        self.assertEqual(native_remaining, 67.5)
        self.assertEqual(thb_remaining, 2362.5)
        self.assertEqual(len(fake.calls), 2)

    def test_03_all_seven_rows_restore_exact_typed_values(self):
        fake = FakeTransport()
        seed_fixture(fake)
        writer(fake).apply(sell_fixture_changes())
        self.assertGreater(len(fake.cells), 100)
        restore_everything(fake)
        self.assertEqual(fake.calls[-1][0]["updateCells"]["fields"],
                         "userEnteredValue")

    def test_04_interrupted_return_lot_write_rolls_back_to_buy_snapshot(self):
        fake = FakeTransport()
        seed_fixture(fake)
        original = dict(fake.cells)
        fake.fail_once_mid_batch = True
        result = writer(fake).apply(sell_fixture_changes())
        self.assertEqual(result.status, RESTORED)
        self.assertEqual(original, fake.cells)
        self.assertEqual(len(fake.calls), 3)

    def test_05_replay_of_identical_filled_rows_is_noop(self):
        fake = FakeTransport()
        seed_fixture(fake)
        call_count = len(fake.calls)
        same = tuple(CellChange(ref, val, val)
                     for ref, val in fake.cells.items())
        r = writer(fake).apply(same)
        self.assertEqual(r.status, NOOP)
        self.assertEqual(len(fake.calls), call_count)

    def test_06_stale_snapshot_refuses_partial_sell_without_overwriting_user(self):
        fake = FakeTransport()
        seed_fixture(fake)
        earlier = sell_fixture_changes()
        target = CellRef(ALLOCATIONS, 39, 8)
        fake.cells[target] = {"numberValue": 29.5}
        before = dict(fake.cells)
        with self.assertRaisesRegex(CopyScopeError, "STALE_PREIMAGE"):
            writer(fake).apply(earlier)
        self.assertEqual(before, fake.cells)
        self.assertEqual(len(fake.calls), 1)

    def test_07_unexpected_external_postwrite_update_requires_manual_review(self):
        fake = FakeTransport()
        seed_fixture(fake)
        fake.tamper_next_readback = False
        # Read counter is no longer 0 after seed: reset only the synthetic
        # instrument, not stored data. Inject an unknown changed target cell
        # at readback after the second full-row batch.
        fake.reads = 0
        fake.tamper_next_readback = True
        with self.assertRaises(RecoveryUnverifiedError):
            writer(fake).apply(sell_fixture_changes())
        self.assertGreater(len(fake.cells), len(allocation_rows()))
        self.assertNotEqual(
            fake.cells[CellRef(LOTS, 41, 0)], None)

    def test_08_nonfinite_numeric_cannot_be_written(self):
        fake = FakeTransport()
        for v in (float("nan"), float("inf"), -float("inf")):
            with self.subTest(value=str(v)):
                with self.assertRaisesRegex(CopyScopeError, "INVALID_NUMBER_VALUE"):
                    writer(fake).apply((
                        CellChange(CellRef(LOTS, 39, 10), None,
                                   {"numberValue": v}),))
        self.assertEqual(fake.calls, [])

    def test_09_no_full_row_migration_claims_verified_live_broker_cash(self):
        fake = FakeTransport()
        seed_fixture(fake)
        writer(fake).apply(sell_fixture_changes())
        self.assertTrue(all(
            fake.cells[CellRef(LOTS, r, 14)]["stringValue"]
            == "QUARANTINED_UNRESOLVED" for r in (41, 42, 43)))
        self.assertFalse(any(x.get("stringValue") == "AVAILABLE"
                             for x in fake.cells.values()))
        self.assertEqual(fake.protected, "protected-tabs-same")


if __name__ == "__main__":
    unittest.main()
