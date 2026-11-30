"""Synthetic Google Sheets v4 service acceptance. No live credentials or writes."""
import re
import unittest

from capital_lineage.copy_only_sheet_writer import (
    LOTS, ALLOCATIONS, CellRef, CellChange, CopyOnlyLineageWriter,
    CopyScopeError, WRITE_PASS, RESTORED, RecoveryUnverifiedError,
)
from capital_lineage.google_sheets_copy_transport import (
    GoogleSheetsV4CopyTransport, PROTECTED,
)

COPY_ID = "COPY_ONLY_FAKE_ID"
PROD_ID = "PRODUCTION_FAKE_ID"
IDS = {LOTS: 1545887318, ALLOCATIONS: 420682586}
SHEETS = {**IDS, **{name: i+100 for i, (name, _) in enumerate(PROTECTED)}}


def coordinates(a1):
    m = re.fullmatch(r"'([^']+)'!([A-Z]+)([0-9]+)", a1)
    if m is None:
        raise ValueError(a1)
    tab, letters, row = m.groups()
    col = 0
    for ch in letters:
        col = col * 26 + ord(ch) - 64
    return tab, int(row)-1, col-1


class Request:
    def __init__(self, action):
        self.action = action

    def execute(self):
        return self.action()


class FakeSheetsService:
    """In-memory approximation of Google Sheets v4 gridData responses."""
    def __init__(self):
        self.values = {}
        self.rich_cells = {}
        self.protected_value = "stable_protected_snapshot"
        self.title = "Capital Lineage COPY-ONLY fake private workbook"
        self.calls = []
        self.write_calls = []
        self.partial_failure_once = False
        self.external_conflict_once = False

    def spreadsheets(self):
        return self

    def get(self, **kwargs):
        self.calls.append(("get", kwargs))
        def response():
            if "ranges" not in kwargs:
                return {
                    "spreadsheetId": COPY_ID,
                    "properties": {"title": self.title},
                    "sheets": [
                        {"properties": {"title": name, "sheetId": sid}}
                        for name, sid in SHEETS.items()
                    ],
                }
            output = {}
            for a1 in kwargs["ranges"]:
                if ":" in a1:
                    tab = a1.split("'!")[0].strip("'")
                    # Fingerprint represents formula/value changes on protected tabs.
                    block = {
                        "startRow": 0, "startColumn": 0,
                        "rowData": [{"values": [
                            {"userEnteredValue": {"stringValue": self.protected_value}}
                        ]}],
                    }
                else:
                    tab, row, col = coordinates(a1)
                    cell = self.values.get((tab, row, col))
                    rich = self.rich_cells.get((tab, row, col))
                    actual = (rich if rich is not None else
                              ({} if cell is None else {"userEnteredValue": cell}))
                    block = {"startRow": row, "startColumn": col,
                             "rowData": [{"values": [actual]}]}
                record = output.setdefault(tab, {
                    "properties": {"title": tab, "sheetId": SHEETS[tab]},
                    "data": [],
                })
                record["data"].append(block)
            return {"sheets": list(output.values())}
        return Request(response)

    def batchUpdate(self, **kwargs):
        self.write_calls.append(kwargs)
        def response():
            for request in kwargs["body"]["requests"]:
                update = request["updateCells"]
                g = update["range"]
                name = next(k for k, v in SHEETS.items() if v == g["sheetId"])
                value = update["rows"][0]["values"][0].get("userEnteredValue")
                key = (name, g["startRowIndex"], g["startColumnIndex"])
                if value is None:
                    self.values.pop(key, None)
                else:
                    self.values[key] = value
                if self.partial_failure_once:
                    self.partial_failure_once = False
                    raise RuntimeError("synthetic timeout after first cell")
                if self.external_conflict_once:
                    self.external_conflict_once = False
                    self.values[key] = {"stringValue": "THIRD_PARTY_CHANGED_COPY_CELL"}
            return {"replies": [{} for _ in kwargs["body"]["requests"]]}
        return Request(response)


def new_transport(api=None):
    api = api or FakeSheetsService()
    return GoogleSheetsV4CopyTransport(
        api, workbook_copy_id=COPY_ID, production_id=PROD_ID,
        lineage_sheet_ids=IDS)


class GoogleSheetsTransportTests(unittest.TestCase):
    def test_01_exact_workbook_title_and_tab_ids(self):
        api = FakeSheetsService()
        transport = new_transport(api)
        meta = transport.get_metadata(COPY_ID)
        self.assertEqual(meta["sheets"][LOTS], IDS[LOTS])
        with self.assertRaises(CopyScopeError):
            transport.get_metadata(PROD_ID)
        api.title = "Investment Portfolio Tracker - PRODUCTION"
        with self.assertRaises(CopyScopeError):
            transport.get_metadata(COPY_ID)

    def test_02_typed_cells_and_empty_cells(self):
        api = FakeSheetsService()
        transport = new_transport(api)
        api.values[(LOTS, 4, 0)] = {"stringValue": "LOT-1"}
        refs = (CellRef(LOTS, 4, 0), CellRef(ALLOCATIONS, 4, 15))
        self.assertEqual(transport.read_user_values(COPY_ID, refs),
                         ({"stringValue": "LOT-1"}, None))
        self.assertFalse(api.write_calls)

    def test_03_protected_fingerprint_changes_on_protected_edit(self):
        api = FakeSheetsService()
        transport = new_transport(api)
        before = transport.protected_digest(COPY_ID)
        self.assertEqual(before, transport.protected_digest(COPY_ID))
        api.protected_value = "someone_changed_a_canonical_formula"
        self.assertNotEqual(before, transport.protected_digest(COPY_ID))
        self.assertFalse(api.write_calls)

    def test_04_existing_copy_writer_roundtrip_through_v4_api(self):
        api = FakeSheetsService()
        transport = new_transport(api)
        writer = CopyOnlyLineageWriter(
            transport, workbook_copy_id=COPY_ID, production_id=PROD_ID)
        change = CellChange(
            CellRef(LOTS, 4, 16), None,
            {"stringValue": "synthetic test only"})
        receipt = writer.apply((change,))
        self.assertEqual(receipt.status, WRITE_PASS)
        self.assertEqual(receipt.production_writes, 0)
        self.assertEqual(len(api.write_calls), 1)
        self.assertEqual(transport.read_user_values(
            COPY_ID, (change.cell,))[0], change.after)

    def test_05_production_id_refused_before_api_batch(self):
        api = FakeSheetsService()
        transport = new_transport(api)
        with self.assertRaises(CopyScopeError):
            transport.batch_update(PROD_ID, [{"updateCells": {}}])
        self.assertFalse(api.write_calls)

    def test_06_forbid_non_cells_and_outside_tab(self):
        api = FakeSheetsService()
        transport = new_transport(api)
        for invalid in (
            {"addSheet": {"properties": {"title": "New"}}},
            {"updateCells": {
                "range": {"sheetId": IDS[LOTS], "startRowIndex": 0,
                          "endRowIndex": 1, "startColumnIndex": 0,
                          "endColumnIndex": 1},
                "rows": [{"values": [{}]}], "fields": "userEnteredValue"}},
            {"updateCells": {
                "range": {"sheetId": 612328855, "startRowIndex": 4,
                          "endRowIndex": 5, "startColumnIndex": 0,
                          "endColumnIndex": 1},
                "rows": [{"values": [{}]}], "fields": "userEnteredValue"}},
            {"updateCells": {
                "range": {"sheetId": IDS[LOTS], "startRowIndex": 1000,
                          "endRowIndex": 1001, "startColumnIndex": 0,
                          "endColumnIndex": 1},
                "rows": [{"values": [{}]}], "fields": "userEnteredValue"}},
        ):
            with self.subTest(invalid=invalid):
                with self.assertRaises(CopyScopeError):
                    transport.batch_update(COPY_ID, [invalid])
        self.assertFalse(api.write_calls)

    def test_07_reject_wrong_sheet_id_in_live_metadata(self):
        api = FakeSheetsService()
        transport = new_transport(api)
        original = SHEETS[LOTS]
        try:
            SHEETS[LOTS] = 999
            with self.assertRaises(CopyScopeError):
                transport.get_metadata(COPY_ID)
        finally:
            SHEETS[LOTS] = original

    def test_08_direct_api_nan_and_formula_like_text_refused(self):
        api = FakeSheetsService()
        transport = new_transport(api)
        for typed in ({"numberValue": float("nan")},
                      {"stringValue": "=IMPORTDATA('x')"},
                      {"numberValue": True}):
            req = {"updateCells": {
                "range": {"sheetId": IDS[LOTS], "startRowIndex": 4,
                          "endRowIndex": 5, "startColumnIndex": 0,
                          "endColumnIndex": 1},
                "rows": [{"values": [{"userEnteredValue": typed}]}],
                "fields": "userEnteredValue"}}
            with self.assertRaises(CopyScopeError):
                transport.batch_update(COPY_ID, [req])
        self.assertEqual(api.write_calls, [])

    def test_09_no_server_side_cas_claim(self):
        api = FakeSheetsService()
        transport = new_transport(api)
        self.assertFalse(hasattr(transport, "compare_and_swap"))
        self.assertEqual(transport.copy_id, COPY_ID)
        self.assertNotEqual(transport.production_id, transport.copy_id)


    def test_10_partial_api_failure_restores_only_expected_preimages(self):
        api = FakeSheetsService()
        transport = new_transport(api)
        writer = CopyOnlyLineageWriter(
            transport, workbook_copy_id=COPY_ID, production_id=PROD_ID)
        first = CellChange(CellRef(LOTS, 4, 16), None,
                           {"stringValue": "synthetic lot note"})
        second = CellChange(CellRef(ALLOCATIONS, 4, 15), None,
                            {"stringValue": "synthetic allocation note"})
        api.partial_failure_once = True
        result = writer.apply((first, second))
        self.assertEqual(result.status, RESTORED)
        self.assertEqual(result.production_writes, 0)
        self.assertEqual(transport.read_user_values(
            COPY_ID, (first.cell, second.cell)), (None, None))
        self.assertEqual(len(api.write_calls), 2)

    def test_11_unknown_external_change_refuses_blind_rollback(self):
        api = FakeSheetsService()
        transport = new_transport(api)
        writer = CopyOnlyLineageWriter(
            transport, workbook_copy_id=COPY_ID, production_id=PROD_ID)
        change = CellChange(CellRef(LOTS, 4, 16), None,
                            {"stringValue": "synthetic generated note"})
        api.external_conflict_once = True
        with self.assertRaisesRegex(RecoveryUnverifiedError, "CONCURRENT_OR_UNKNOWN"):
            writer.apply((change,))
        self.assertEqual(api.values[(LOTS, 4, 16)],
                         {"stringValue": "THIRD_PARTY_CHANGED_COPY_CELL"})
        self.assertEqual(len(api.write_calls), 1)

    def test_12_existing_rich_chip_target_fail_closed(self):
        api = FakeSheetsService()
        transport = new_transport(api)
        api.rich_cells[(LOTS, 4, 0)] = {
            "userEnteredValue": {"stringValue": "@"},
            "chipRuns": [{"startIndex": 0, "chip": {"personProperties": {}}}],
        }
        with self.assertRaisesRegex(CopyScopeError, "RICH_CHIP"):
            transport.read_user_values(COPY_ID, (CellRef(LOTS, 4, 0),))
        self.assertFalse(api.write_calls)


if __name__ == "__main__":
    unittest.main()
