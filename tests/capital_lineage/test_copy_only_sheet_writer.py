"""Offline copy-only transport tests; no production spreadsheet credentials."""
from dataclasses import replace
from copy import deepcopy
import unittest

from capital_lineage.copy_only_sheet_writer import (
    ALLOCATIONS, LOTS, CellChange, CellRef, CopyOnlyLineageWriter,
    CopyScopeError, RecoveryUnverifiedError, WRITE_PASS, NOOP, RESTORED,
)

COPY = "a-verified-copy-only-workbook-id"
PROD = "not-the-copy-production-id"
IDS = {LOTS: 1545887318, ALLOCATIONS: 420682586}
C1 = CellRef(LOTS, 39, 16)
C2 = CellRef(ALLOCATIONS, 39, 15)


class FakeTransport:
    def __init__(self):
        self.title = "Capital Lineage COPY-ONLY Recovery Drill"
        self.names = dict(IDS)
        self.cells = {}
        self.calls = []
        self.reads = 0
        self.fail_once_mid_batch = False
        self.tamper_next_readback = False
        self.protected = "protected-tabs-same"
        self.mutate_during_second_read = False
        self.fail_recovery = False

    def get_metadata(self, spreadsheet_id):
        self._check_id(spreadsheet_id)
        return {"title": self.title, "sheets": self.names}

    def read_user_values(self, spreadsheet_id, refs):
        self._check_id(spreadsheet_id)
        self.reads += 1
        if self.mutate_during_second_read and self.reads == 2:
            self.cells[refs[0]] = {"stringValue": "RACED"}
        if self.tamper_next_readback and self.reads == 3:
            self.cells[refs[0]] = {"stringValue": "UNRECOGNIZED_EXTERNAL_VALUE"}
        return tuple(deepcopy(self.cells.get(ref)) for ref in refs)

    def protected_digest(self, spreadsheet_id):
        self._check_id(spreadsheet_id)
        return self.protected

    def batch_update(self, spreadsheet_id, requests):
        self._check_id(spreadsheet_id)
        if self.fail_recovery and len(self.calls) > 0:
            raise RuntimeError("INJECTED_RECOVERY_FAILURE")
        assert isinstance(requests, list) and requests
        self.calls.append(deepcopy(requests))
        for index, request in enumerate(requests):
            assert list(request) == ["updateCells"]
            c = request["updateCells"]
            assert c["fields"] == "userEnteredValue"
            rng = c["range"]
            assert rng["endRowIndex"] == rng["startRowIndex"] + 1
            assert rng["endColumnIndex"] == rng["startColumnIndex"] + 1
            name = next(name for name, sid in IDS.items() if sid == rng["sheetId"])
            ref = CellRef(name, rng["startRowIndex"], rng["startColumnIndex"])
            if c["rows"][0]["values"][0]:
                self.cells[ref] = deepcopy(c["rows"][0]["values"][0]["userEnteredValue"])
            else:
                self.cells.pop(ref, None)
            if self.fail_once_mid_batch:
                self.fail_once_mid_batch = False
                raise RuntimeError("INJECTED_INTERRUPTED_UPDATE")

    def _check_id(self, spreadsheet_id):
        assert spreadsheet_id == COPY and spreadsheet_id != PROD


def changes():
    return (CellChange(C1, None, {"stringValue": "COPY-ONLY-LOT-NOTE"}),
            CellChange(C2, None, {"stringValue": "COPY-ONLY-ALLOC-NOTE"}))


def writer(fake, copy=COPY, prod=PROD):
    return CopyOnlyLineageWriter(fake, workbook_copy_id=copy, production_id=prod)


class CopyOnlyGoogleSheetsTests(unittest.TestCase):
    def test_01_write_only_both_lineage_tabs_and_readback(self):
        fake = FakeTransport()
        outcome = writer(fake).apply(changes())
        self.assertEqual(outcome.status, WRITE_PASS)
        self.assertEqual(outcome.changed_cells, 2)
        self.assertEqual(outcome.production_writes, 0)
        self.assertEqual(len(fake.calls), 1)
        self.assertEqual({next(iter(r)) for r in fake.calls[0]}, {"updateCells"})
        self.assertEqual({r["updateCells"]["range"]["sheetId"] for r in fake.calls[0]},
                         set(IDS.values()))
        self.assertEqual(fake.cells[C1]["stringValue"], "COPY-ONLY-LOT-NOTE")

    def test_02_exact_original_preimage_restoration(self):
        fake = FakeTransport()
        writer(fake).apply(changes())
        recovery = tuple(CellChange(x.cell, x.after, x.before) for x in changes())
        result = writer(fake).apply(recovery)
        self.assertEqual(result.status, WRITE_PASS)
        self.assertEqual(fake.cells, {})
        self.assertEqual(len(fake.calls), 2)

    def test_03_interrupted_first_tab_write_rolls_back_copy(self):
        fake = FakeTransport()
        fake.fail_once_mid_batch = True
        result = writer(fake).apply(changes())
        self.assertEqual(result.status, RESTORED)
        self.assertEqual(fake.cells, {})
        self.assertEqual(result.changed_cells, 1)
        self.assertEqual(len(fake.calls), 2)

    def test_04_prod_spreadsheet_id_is_hard_rejected(self):
        fake = FakeTransport()
        with self.assertRaisesRegex(CopyScopeError, "COPY_ID_MISSING_OR_EQUALS_PRODUCTION"):
            writer(fake, copy=PROD).apply(changes())
        self.assertEqual(fake.calls, [])

    def test_05_title_without_copy_marker_refuses_write(self):
        fake = FakeTransport()
        fake.title = "Investment Portfolio Tracker - Chumponphat"
        with self.assertRaisesRegex(CopyScopeError, "TARGET_IS_NOT_VERIFIED_COPY_ONLY_WORKBOOK"):
            writer(fake).apply(changes())
        self.assertEqual(fake.calls, [])

    def test_06_other_tab_and_header_modification_forbidden(self):
        fake = FakeTransport()
        illegal = (
            CellChange(CellRef("Transactions", 39, 0), None, {"stringValue": "x"}),
            CellChange(CellRef(LOTS, 3, 16), None, {"stringValue": "x"}),
            CellChange(CellRef(ALLOCATIONS, 39, 16), None, {"stringValue": "x"}),
            CellChange(CellRef(LOTS, 39, 17), None, {"stringValue": "x"}),
        )
        for change in illegal:
            with self.subTest(change=change):
                with self.assertRaises(CopyScopeError):
                    writer(fake).apply((change,))
        self.assertEqual(fake.calls, [])

    def test_07_duplicate_cell_target_fails(self):
        fake = FakeTransport()
        with self.assertRaisesRegex(CopyScopeError, "DUPLICATE_CELL_CHANGE"):
            writer(fake).apply((changes()[0], changes()[0]))
        self.assertEqual(fake.calls, [])

    def test_08_formula_or_chips_cannot_be_written(self):
        fake = FakeTransport()
        for cell in ({"formulaValue": "=1+1"}, {"richLinkProperties": {"uri":"https://x"}}):
            with self.subTest(cell=cell):
                with self.assertRaisesRegex(CopyScopeError,
                                            "FORMULA_CHIP_OR_UNSUPPORTED_VALUE_FORBIDDEN"):
                    writer(fake).apply((CellChange(C1, None, cell),))
        self.assertEqual(fake.calls, [])

    def test_09_stale_preimage_refuses_before_write(self):
        fake = FakeTransport()
        fake.cells[C1] = {"stringValue": "SOMEONE_EDITED"}
        with self.assertRaisesRegex(CopyScopeError, "STALE_PREIMAGE_ABORT_WITHOUT_WRITE"):
            writer(fake).apply(changes())
        self.assertEqual(fake.calls, [])

    def test_10_change_between_two_preflight_reads_fails(self):
        fake = FakeTransport()
        fake.mutate_during_second_read = True
        with self.assertRaisesRegex(CopyScopeError, "CHANGED_AFTER_PREFLIGHT_ABORT"):
            writer(fake).apply(changes())
        self.assertEqual(fake.calls, [])

    def test_11_unexpected_external_value_refuses_blind_rollback(self):
        fake = FakeTransport()
        fake.tamper_next_readback = True
        with self.assertRaisesRegex(RecoveryUnverifiedError,
                                    "CONCURRENT_OR_UNKNOWN_VALUE"):
            writer(fake).apply(changes())
        self.assertEqual(len(fake.calls), 1)
        self.assertEqual(fake.cells[C1]["stringValue"], "UNRECOGNIZED_EXTERNAL_VALUE")

    def test_12_recovery_failure_never_reports_success(self):
        fake = FakeTransport()
        fake.fail_once_mid_batch = True
        fake.fail_recovery = True
        with self.assertRaisesRegex(RecoveryUnverifiedError, "COPY_RECOVERY_FAILED"):
            writer(fake).apply(changes())
        self.assertEqual(len(fake.calls), 1)

    def test_13_idempotent_preimage_equal_to_desired_noop(self):
        fake = FakeTransport()
        fake.cells[C1] = {"stringValue": "SAME"}
        ch = (CellChange(C1, {"stringValue": "SAME"}, {"stringValue": "SAME"}),)
        result = writer(fake).apply(ch)
        self.assertEqual(result.status, NOOP)
        self.assertEqual(fake.calls, [])

    def test_14_sheet_id_collision_refused(self):
        fake = FakeTransport()
        fake.names[ALLOCATIONS] = fake.names[LOTS]
        with self.assertRaisesRegex(CopyScopeError, "LINEAGE_SHEET_IDS_COLLIDE"):
            writer(fake).apply(changes())
        self.assertEqual(fake.calls, [])

    def test_15_copy_and_production_outcome_always_distinguished(self):
        fake = FakeTransport()
        result = writer(fake).apply(changes())
        self.assertEqual(result.production_recovery_drill, "SKIPPED_BY_USER_NOT_VERIFIED")
        self.assertEqual(result.production_writes, 0)
        self.assertIn("COPY_WORKBOOK_ONLY", result.note)

    def test_16_readback_fails_if_protected_region_mysteriously_changes(self):
        fake = FakeTransport()
        original = fake.batch_update
        def protected_change(sheet, requests):
            original(sheet, requests)
            fake.protected = "CHANGED_BY_OTHER_ACTION"
        fake.batch_update = protected_change
        with self.assertRaisesRegex(RecoveryUnverifiedError,
                                    "COPY_READBACK_OR_PROTECTED_PARITY_FAILED"):
            writer(fake).apply(changes())

    def test_17_unsupported_wrong_cell_types_fail_before_write(self):
        fake = FakeTransport()
        for val in ({"numberValue": True}, {"stringValue": 10}, {"boolValue": "true"}):
            with self.subTest(value=val):
                with self.assertRaises(CopyScopeError):
                    writer(fake).apply((CellChange(C1, None, val),))
        self.assertEqual(fake.calls, [])


if __name__ == "__main__":
    unittest.main()
