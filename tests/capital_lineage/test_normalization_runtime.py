import unittest
from tempfile import TemporaryDirectory
from pathlib import Path
from capital_lineage.normalization_journal import LocalCopyJournal
from copy import deepcopy
from datetime import datetime, date, timezone
from decimal import Decimal
from capital_lineage.normalization_runtime import (
    SheetsCopyPort, HistoricalFxPort, run_copy_normalization, _formula_expected, SID,
)
from capital_lineage.transaction_normalization import COPY_ID
from test_transaction_normalization import HEADER, PROOF, TIME, trade


def cell(value):
    if value is None:
        return {}
    typed = {"stringValue": value} if isinstance(value, str) else {"numberValue": float(value)}
    return {"userEnteredValue": typed, "effectiveValue": typed.copy()}


def grid():
    row = [cell(v) for v in trade()]
    for j in range(12,21):
        row[j]["userEnteredValue"] = {"formulaValue": "=1"}
    for j, formula in zip((23,25), _formula_expected(5)):
        row[j] = {"userEnteredValue":{"formulaValue":formula}}
    return (tuple(cell(v) for v in HEADER), tuple(row))


class FakePort:
    def __init__(self, mode="normal"):
        self.grid = grid()
        self.mode = mode
        self.reads = self.writes = 0

    def snapshot(self):
        self.reads += 1
        if self.mode == "stale" and self.reads == 2:
            self.grid[1][21]["userEnteredValue"] = {"stringValue":"changed"}
        if self.mode == "readback_failure" and self.reads == 3:
            raise IOError("readback unavailable")
        return "Capital Lineage COPY-ONLY fixture", deepcopy(self.grid)

    def write_reference(self, row, rate, proof):
        self.writes += 1
        if self.mode == "fail_before":
            raise IOError("request failed")
        r = self.grid[row-4]
        r[22].update(cell(rate))
        if self.mode == "partial":
            raise IOError("partial")
        r[24].update(cell(proof))
        r[23]["effectiveValue"] = {"numberValue":float(Decimal(str(trade()[7]))/rate)}
        r[25]["effectiveValue"] = {"stringValue":"FX_REFERENCE_READY"}
        if self.mode == "corrupt":
            r[13]["userEnteredValue"] = {"formulaValue":"=999"}
        if self.mode == "lost_ack":
            raise IOError("ack lost")


class RuntimeTests(unittest.TestCase):
    def setUp(self):
        self.tmp = TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path = Path(self.tmp.name)/"copy.sqlite3"
        self.journal = LocalCopyJournal(self.path, initialize=True)

    def run_plan(self, port, **kwargs):
        args = dict(source_id="SRC-0032", executed_at=TIME,
                    timestamp_evidence="fixture", fx_lookup=lambda _: PROOF, apply=True, journal=self.journal)
        args.update(kwargs)
        return run_copy_normalization(port, **args)

    def test_default_dry_run(self):
        p = FakePort()
        r = self.run_plan(p, apply=False)
        self.assertEqual(r.status, "COPY_DRY_RUN_READY")
        self.assertEqual(p.writes, 0)

    def test_success_and_replay(self):
        p = FakePort()
        self.assertEqual(self.run_plan(p).status, "COPY_WRITTEN_VERIFIED")
        self.assertEqual(self.run_plan(p).status, "DUPLICATE_NOOP")
        self.assertEqual(p.writes, 1)

    def test_preflight_stale(self):
        p = FakePort("stale")
        self.assertEqual(self.run_plan(p).status, "STOP_FOR_REVIEW")
        self.assertEqual(p.writes, 0)

    def test_all_ambiguous_failures_never_retry(self):
        for mode in ("fail_before","partial","lost_ack","corrupt","readback_failure"):
            with self.subTest(mode=mode):
                p = FakePort(mode)
                path = Path(self.tmp.name)/(mode+".sqlite3")
                journal = LocalCopyJournal(path, initialize=True)
                r = self.run_plan(p, journal=journal)
                self.assertEqual(r.status, "WRITE_OUTCOME_UNKNOWN")
                self.assertEqual(p.writes, 1)
                self.assertFalse(r.production_write_allowed)
                reopened = LocalCopyJournal(path)
                self.assertIsNotNone(reopened.pending())
                blocked = self.run_plan(p, journal=reopened)
                self.assertEqual(blocked.reason, "UNRESOLVED_DISPATCH_HOLD")
                self.assertEqual(p.writes, 1)

    def test_missing_journal_blocks_apply(self):
        p = FakePort()
        self.assertEqual(self.run_plan(p, journal=None).reason, "DURABLE_LOCAL_JOURNAL_REQUIRED")
        self.assertEqual(p.writes, 0)

    def test_formula_tamper(self):
        p = FakePort()
        p.grid[1][23]["userEnteredValue"]["formulaValue"] = "=1"
        self.assertEqual(self.run_plan(p).status, "STOP_FOR_REVIEW")
        self.assertEqual(p.writes, 0)

    def test_target_validation(self):
        p = FakePort()
        p.grid[1][22]["dataValidation"] = {"strict":True}
        self.assertEqual(self.run_plan(p).status, "STOP_FOR_REVIEW")
        self.assertEqual(p.writes, 0)

    def test_missing_fx(self):
        p = FakePort()
        self.assertEqual(self.run_plan(p, fx_lookup=None).status, "FX_PENDING")
        self.assertEqual(p.writes, 0)


class Request:
    def __init__(self, response): self.response = response
    def execute(self, **kwargs):
        assert kwargs == {"num_retries":0}
        return self.response


class FakeSheets:
    def __init__(self): self.calls = []
    def spreadsheets(self): return self
    def get(self, **kwargs):
        self.calls.append(kwargs)
        return Request({"spreadsheetId":COPY_ID,"properties":{"title":"Capital Lineage COPY-ONLY fixture"},
                        "sheets":[{"properties":{"sheetId":SID,"title":"Transactions"},
                                   "data":[{"startRow":3,"rowData":[{"values":list(r)} for r in grid()]}]}]})
    def batchUpdate(self, **kwargs):
        self.calls.append(kwargs)
        return Request({"spreadsheetId":COPY_ID,"replies":[{},{}]})


class PortTests(unittest.TestCase):
    def test_exact_wire_scope(self):
        service = FakeSheets()
        port = SheetsCopyPort(service)
        self.assertEqual(len(port.snapshot()[1]), 2)
        port.write_reference(36, Decimal("34.055"), "FWIOS FRANKFURTER_FX | session fixture")
        req = service.calls[-1]
        self.assertEqual(req["spreadsheetId"], COPY_ID)
        edits = req["body"]["requests"]
        self.assertEqual(len(edits),2)
        self.assertEqual([e["updateCells"]["range"]["startColumnIndex"] for e in edits],[22,24])
        self.assertTrue(all(e["updateCells"]["fields"]=="userEnteredValue" for e in edits))
        self.assertTrue(all(e["updateCells"]["range"]["startRowIndex"]==35 for e in edits))
        with self.assertRaises(ValueError): port.write_reference(4,1,"x")
        with self.assertRaises(ValueError): port.write_reference(205,1,"x")

    def test_parameterized_sql_and_rollback(self):
        class Cursor:
            description = [(x,) for x in PROOF]
            def __enter__(self): return self
            def __exit__(self,*args): pass
            def execute(self, query, params=None): calls.append((query,params))
            def fetchall(self):
                out = dict(PROOF)
                for k in ("execution_at","observed_at","ingested_at"):
                    out[k] = datetime.fromisoformat(out[k])
                out["reference_date"] = date.fromisoformat(out["reference_date"])
                return [tuple(out.values())]
        class Conn:
            def cursor(self): return Cursor()
            def rollback(self): calls.append(("rollback",None))
        calls = []
        result = HistoricalFxPort(Conn())(TIME)
        self.assertEqual(result["status"],"FX_REFERENCE_READY")
        self.assertEqual(calls[0],("BEGIN READ ONLY",None))
        self.assertIn("SELECT %s::timestamptz",calls[1][0])
        self.assertIsInstance(calls[1][1][0],datetime)
        self.assertEqual(calls[-1],("rollback",None))


if __name__=="__main__":
    unittest.main()
