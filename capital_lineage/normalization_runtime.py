"""On-demand COPY-only normalization runtime. No automatic retry or production path.
The injected Google Sheets v4 service and DB connection must be independently
authenticated by the operator. No credentials or scheduling are supplied.
"""
from copy import deepcopy
from dataclasses import dataclass
from decimal import Decimal
from hashlib import sha1, sha256
import json
from pathlib import Path

from .transaction_normalization import COPY_ID, prepare_normalization, instant, number

SID = 545823452
TITLE = "Capital Lineage COPY-ONLY"
PINNED_SQL_BLOB = "c5260bb4286b12bd7e5765f73dd1553830f4ec6d"
FIELDS = ("spreadsheetId,properties(title),sheets(properties(sheetId,title),"
          "data(startRow,startColumn,rowData(values(userEnteredValue,effectiveValue,"
          "chipRuns,textFormatRuns,dataValidation))))")


@dataclass(frozen=True)
class Receipt:
    status: str
    reason: str
    row: int | None = None
    price_usd: Decimal | None = None
    writes_attempted: int = 0
    production_write_allowed: bool = False


def _canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def _value(cell):
    value = cell.get("effectiveValue", {})
    if "errorValue" in value:
        raise ValueError("GRID_FORMULA_ERROR")
    return next((value[k] for k in ("numberValue", "stringValue", "boolValue") if k in value), None)


def _typed(cell):
    return cell.get("userEnteredValue") or None


def _safe_blank(cell):
    return (_typed(cell) is None and not cell.get("chipRuns")
            and not cell.get("textFormatRuns") and not cell.get("dataValidation")
            and _value(cell) in (None, ""))


def _formula_expected(r):
    status = f'=IF($B{r}="","",IF(OR(NOT(ISNUMBER($H{r})),$H{r}<0,NOT(ISNUMBER($L{r})),$L{r}<=0),"INVALID_INPUT",IF($K{r}="USD","USD_NATIVE",IF(AND($K{r}="THB",$L{r}<>1),"INVALID_THB_FX",IF(OR($K{r}="THB",$K{r}="USDT"),IF(AND(ISNUMBER($W{r}),$W{r}>0,LEN(TRIM($Y{r}))>0),IF($K{r}="THB","FX_REFERENCE_READY","FX_REFERENCE_LEDGER_RATE"),"FX_PENDING"),"UNSUPPORTED_CURRENCY")))))'
    price = f'=IF($B{r}="","",IF($Z{r}="USD_NATIVE",$H{r},IF(OR($Z{r}="FX_REFERENCE_READY",$Z{r}="FX_REFERENCE_LEDGER_RATE"),$H{r}*$L{r}/$W{r},"")))'
    return price, status


class SheetsCopyPort:
    """Hard-coded COPY workbook and tab; only two single-cell W/Y updates."""
    def __init__(self, service):
        self.service = service

    def snapshot(self):
        raw = self.service.spreadsheets().get(
            spreadsheetId=COPY_ID, ranges=["'Transactions'!A4:Z204"],
            includeGridData=True, fields=FIELDS).execute(num_retries=0)
        title = raw.get("properties", {}).get("title", "")
        if raw.get("spreadsheetId") != COPY_ID or not title.startswith(TITLE):
            raise ValueError("COPY_IDENTITY_MISMATCH")
        sheets = raw.get("sheets", [])
        if len(sheets) != 1 or sheets[0].get("properties") != {"sheetId": SID, "title": "Transactions"}:
            raise ValueError("TRANSACTIONS_TAB_MISMATCH")
        blocks = sheets[0].get("data", [])
        if len(blocks) != 1 or blocks[0].get("startRow") != 3 or blocks[0].get("startColumn", 0) != 0:
            raise ValueError("GRID_ORIGIN_MISMATCH")
        rows = blocks[0].get("rowData", [])
        if not rows or len(rows) > 201:
            raise ValueError("GRID_SIZE_INVALID")
        grid = []
        for row in rows:
            cells = row.get("values", [])
            if len(cells) > 26:
                raise ValueError("GRID_WIDTH_INVALID")
            grid.append(tuple(deepcopy(cells) + [{} for _ in range(26-len(cells))]))
        return title, tuple(grid)

    def write_reference(self, row, rate, proof):
        if type(row) is not int or not 5 <= row <= 204:
            raise ValueError("WRITE_ROW_OUT_OF_SCOPE")
        if number(rate) <= 0 or not isinstance(proof, str) or not proof.startswith("FWIOS FRANKFURTER_FX | session "):
            raise ValueError("INVALID_REFERENCE_PAYLOAD")
        requests = []
        for col, value in ((22, {"numberValue": float(rate)}), (24, {"stringValue": proof})):
            requests.append({"updateCells": {"range": {"sheetId": SID,
                "startRowIndex": row-1, "endRowIndex": row, "startColumnIndex": col,
                "endColumnIndex": col+1}, "rows": [{"values": [{"userEnteredValue": value}]}],
                "fields": "userEnteredValue"}})
        response = self.service.spreadsheets().batchUpdate(
            spreadsheetId=COPY_ID, body={"requests": requests}).execute(num_retries=0)
        if response.get("spreadsheetId") != COPY_ID or len(response.get("replies", [])) != 2:
            raise ValueError("WRITE_ACK_UNVERIFIED")


class HistoricalFxPort:
    """DB-API connection injection; parameterized SELECT in READ ONLY transaction.
    Connection must be dedicated and idle; caller owns credentials and closure.
    """
    def __init__(self, connection):
        self.connection = connection
        path = Path(__file__).resolve().parents[1] / "research/transaction_normalization/historical_usdthb_v1.sql"
        raw = path.read_bytes()
        if sha1(b'blob ' + str(len(raw)).encode() + b'\x00' + raw).hexdigest() != PINNED_SQL_BLOB:
            raise ValueError("SQL_DIGEST_MISMATCH")
        self.sql = raw.decode("utf-8").replace("SELECT $1::timestamptz", "SELECT %s::timestamptz")
        if self.sql.count("SELECT %s::timestamptz") != 1:
            raise ValueError("SQL_PARAMETER_MISMATCH")

    def __call__(self, timestamp):
        moment = instant(timestamp)
        try:
            with self.connection.cursor() as cur:
                cur.execute("BEGIN READ ONLY")
                cur.execute(self.sql, (moment,))
                rows = cur.fetchall()
                cols = [d[0] for d in cur.description]
                if len(rows) != 1:
                    raise ValueError("FX_RESULT_COUNT")
                out = dict(zip(cols, rows[0]))
                for key in ("execution_at", "reference_date", "observed_at", "ingested_at"):
                    if out.get(key) is not None:
                        out[key] = out[key].isoformat()
                return out
        finally:
            self.connection.rollback()


def _protected(grid, row):
    # Exact typed inputs/formulas in the bounded ledger, except intended W/Y.
    return _canonical([[{k: cell[k] for k in ("userEnteredValue", "chipRuns", "textFormatRuns", "dataValidation") if k in cell}
                        for j, cell in enumerate(cells) if not (i == row-4 and j in (22, 24))]
                       for i, cells in enumerate(grid)])


def _formulas(grid, row):
    cells = grid[row-4]
    expected = _formula_expected(row)
    if tuple((_typed(cells[j]) or {}).get("formulaValue") for j in (23, 25)) != expected:
        raise ValueError("REPORTING_FORMULA_MISMATCH")
    if any(not (_typed(cells[j]) or {}).get("formulaValue") for j in range(12,21)):
        raise ValueError("CANONICAL_FORMULA_MISSING")


def run_copy_normalization(port, *, source_id, executed_at=None, timestamp_evidence=None,
                           fx_lookup=None, apply=False, journal=None):
    """Default dry-run; explicit apply performs ONE batch; ambiguity => quarantine.
    No blind retry/rollback: timeout is followed by a read-only investigation.
    The caller must resolve UNKNOWN manually before any new write.
    Apply requires the same private local journal across invocations.
    Client-side preflight is not server-side CAS.
    """
    attempted = 0
    row = None
    try:
        if apply is True:
            from .normalization_journal import LocalCopyJournal
            if not isinstance(journal, LocalCopyJournal):
                return Receipt("STOP_FOR_REVIEW", "DURABLE_LOCAL_JOURNAL_REQUIRED")
            if journal.pending() is not None:
                return Receipt("STOP_FOR_REVIEW", "UNRESOLVED_DISPATCH_HOLD")
        title, grid = port.snapshot()
        matrix = tuple(tuple(_value(c) for c in cells) for cells in grid)
        plan = prepare_normalization(spreadsheet_id=COPY_ID, workbook_title=title,
            matrix=matrix, source_id=source_id, executed_at=executed_at,
            timestamp_evidence=timestamp_evidence, fx_lookup=fx_lookup)
        row = plan.row
        if plan.status not in ("COPY_REPORTING_READY", "DUPLICATE_NOOP", "USD_NATIVE"):
            return Receipt(plan.status, plan.reason, row, plan.price_usd)
        _formulas(grid, row)
        if plan.status != "COPY_REPORTING_READY":
            return Receipt(plan.status, plan.reason, row, plan.price_usd)
        if not all(_safe_blank(grid[row-4][j]) for j in (22,24)):
            raise ValueError("TARGET_NOT_SAFE_BLANK")
        if plan.inputs[0][0] != f"W{row}" or plan.inputs[1][0] != f"Y{row}":
            raise ValueError("PLAN_SCOPE_MISMATCH")
        if apply is not True:
            return Receipt("COPY_DRY_RUN_READY", "NO_WRITE", row, plan.price_usd)
        rate, proof = plan.inputs[0][1], plan.inputs[1][1]
        protected = _protected(grid, row)
        title2, grid2 = port.snapshot()
        if title2 != title or _canonical(grid2) != _canonical(grid):
            raise ValueError("STALE_PREIMAGE_NO_WRITE")
        fingerprint = sha256(_canonical([COPY_ID, title, row, source_id, str(rate), proof, protected]).encode()).hexdigest()
        token = journal.reserve(fingerprint)
        attempted = 1
        ack = True
        try:
            port.write_reference(row, rate, proof)
        except Exception:
            ack = False
        # Always investigate even if the API reported a failure.
        title3, grid3 = port.snapshot()
        cells = grid3[row-4]
        expected_status = "FX_REFERENCE_READY" if matrix[row-4][10] == "THB" else "FX_REFERENCE_LEDGER_RATE"
        unchanged = (title3 == title and _protected(grid3,row) == protected
                     and tuple(tuple(_value(x) for x in cells[:22]) for cells in grid3)
                     == tuple(tuple(_value(x) for x in cells[:22]) for cells in grid))
        match = (unchanged and _typed(cells[22]) == {"numberValue":float(rate)}
                 and _typed(cells[24]) == {"stringValue":proof}
                 and _value(cells[25]) == expected_status
                 and abs(number(_value(cells[23]))-plan.price_usd) <= Decimal("0.0001"))
        if ack and match:
            journal.verify(token, fingerprint)
            return Receipt("COPY_WRITTEN_VERIFIED", "READBACK_MATCH", row, plan.price_usd, attempted)
        return Receipt("WRITE_OUTCOME_UNKNOWN", "ACK_OR_READBACK_UNVERIFIED; NO_RETRY", row, plan.price_usd, attempted)
    except Exception:
        return Receipt("WRITE_OUTCOME_UNKNOWN" if attempted else "STOP_FOR_REVIEW",
                       "READBACK_OR_PREFLIGHT_FAILED; NO_RETRY", row, writes_attempted=attempted)
