"""Strict Google Sheets v4 transport for the EXISTING copy-only lineage writer.

A caller must inject an already-authorized googleapiclient-style service.
No credentials, schedules, Production writer, OAuth scopes, or CAS are shipped.
This adapter is not proof of server-side compare-and-swap.
"""
import hashlib
import json
import math

from .copy_only_sheet_writer import (
    LOTS, ALLOCATIONS, COPY_MARKER, CopyScopeError, CellRef,
)

PROTECTED = (
    ("Transactions", "A1:V1000"),
    ("Holdings", "A1:Z1001"),
    ("Performance", "A1:Z1000"),
    ("Dashboard", "A1:Z1000"),
    ("Checks", "A1:Z1000"),
    ("Price Data", "A1:Z998"),
    ("_Market_Data", "A1:X200"),
    ("FWIOS Live Valuation", "A1:J60"),
)
GRID_FIELDS = (
    "sheets(properties(sheetId,title),"
    "data(startRow,startColumn,rowData(values(userEnteredValue,chipRuns,textFormatRuns))))"
)


def _a1(cell):
    col = cell.col + 1
    letters = ""
    while col:
        col, rem = divmod(col - 1, 26)
        letters = chr(65 + rem) + letters
    title = cell.tab.replace("'", "''")
    return "'" + title + "'!" + letters + str(cell.row + 1)


class GoogleSheetsV4CopyTransport:
    """Inject Google Sheets v4 service and exact owner-verified copy identifiers.

    Integrates with CopyOnlyLineageWriter's get_metadata/read_user_values/
    protected_digest/batch_update protocol. Client-side checks and recovery
    remain NON-ATOMIC across concurrent edits; production release is blocked.
    """

    def __init__(self, service, *, workbook_copy_id, production_id,
                 lineage_sheet_ids):
        if (not isinstance(workbook_copy_id, str)
                or not isinstance(production_id, str)
                or not workbook_copy_id or not production_id
                or workbook_copy_id == production_id):
            raise CopyScopeError("PRODUCTION_OR_COPY_WORKBOOK_ID_INVALID")
        if (not isinstance(lineage_sheet_ids, dict)
                or set(lineage_sheet_ids) != {LOTS, ALLOCATIONS}
                or any(type(x) is not int for x in lineage_sheet_ids.values())
                or len(set(lineage_sheet_ids.values())) != 2):
            raise CopyScopeError("EXPECTED_LINEAGE_SHEET_IDS_REQUIRED")
        self.service = service
        self.copy_id = workbook_copy_id
        self.production_id = production_id
        self.expected_ids = dict(lineage_sheet_ids)

    def _check_id(self, spreadsheet_id):
        if spreadsheet_id != self.copy_id:
            raise CopyScopeError("COPY_ONLY_SPREADSHEET_ID_ENFORCED")

    def _get(self, **kwargs):
        # Caller-supplied service is the ONLY credential / connector boundary.
        return self.service.spreadsheets().get(**kwargs).execute()

    def get_metadata(self, spreadsheet_id):
        self._check_id(spreadsheet_id)
        raw = self._get(
            spreadsheetId=spreadsheet_id,
            fields="spreadsheetId,properties(title),sheets(properties(sheetId,title))",
        )
        if raw.get("spreadsheetId") != self.copy_id:
            raise CopyScopeError("API_RESPONSE_WORKBOOK_ID_MISMATCH")
        title = raw.get("properties", {}).get("title")
        if not isinstance(title, str) or not title.startswith(COPY_MARKER):
            raise CopyScopeError("TARGET_NOT_AUTHENTICATED_COPY_ONLY_TITLE")
        names = {}
        for sheet in raw.get("sheets", []):
            props = sheet.get("properties", {})
            name, sid = props.get("title"), props.get("sheetId")
            if name in names:
                raise CopyScopeError("DUPLICATE_SHEET_NAME")
            names[name] = sid
        for name, sid in self.expected_ids.items():
            if names.get(name) != sid:
                raise CopyScopeError("LINEAGE_SHEET_ID_MISMATCH")
        return {"title": title, "sheets": names}

    def read_user_values(self, spreadsheet_id, refs):
        self._check_id(spreadsheet_id)
        if not isinstance(refs, tuple) or any(
            not isinstance(x, CellRef) or x.tab not in self.expected_ids
            or x.row < 4 or x.row >= 1000 or x.col < 0
            or x.col >= (17 if x.tab == LOTS else 16) for x in refs
        ):
            raise CopyScopeError("UNSCOPED_READ_REFERENCES")
        self.get_metadata(spreadsheet_id)
        # Sheets API allows multi-range gridData; batches prevent huge URLs.
        found = {}
        for offset in range(0, len(refs), 40):
            chunk = refs[offset:offset + 40]
            raw = self._get(
                spreadsheetId=spreadsheet_id,
                ranges=[_a1(x) for x in chunk],
                includeGridData=True,
                fields=GRID_FIELDS,
            )
            for sheet in raw.get("sheets", []):
                props = sheet.get("properties", {})
                tab, sid = props.get("title"), props.get("sheetId")
                if tab not in self.expected_ids or self.expected_ids[tab] != sid:
                    raise CopyScopeError("UNEXPECTED_GRID_SHEET_OR_ID")
                for block in sheet.get("data", []):
                    r0, c0 = block.get("startRow"), block.get("startColumn")
                    if type(r0) is not int or type(c0) is not int:
                        raise CopyScopeError("GRID_LOCATION_NOT_VERIFIED")
                    for ridx, row in enumerate(block.get("rowData", [])):
                        for cidx, value in enumerate(row.get("values", [])):
                            key = (tab, r0 + ridx, c0 + cidx)
                            if key in found:
                                raise CopyScopeError("DUPLICATE_GRID_CELL")
                            if value.get("chipRuns") or value.get("textFormatRuns"):
                                raise CopyScopeError("RICH_CHIP_OR_FORMATTED_CELL_NOT_SAFE_TO_OVERWRITE")
                            found[key] = value.get("userEnteredValue")
        return tuple(found.get((x.tab, x.row, x.col)) for x in refs)

    def protected_digest(self, spreadsheet_id):
        self._check_id(spreadsheet_id)
        self.get_metadata(spreadsheet_id)
        # Bounded immutable surfaces, including formula source text.
        # This is a client fingerprint; never describe it as an atomic CAS.
        ranges = ["'" + name.replace("'", "''") + "'!" + region
                  for name, region in PROTECTED]
        raw = self._get(
            spreadsheetId=spreadsheet_id,
            ranges=ranges,
            includeGridData=True,
            fields=GRID_FIELDS,
        )
        seen = {s.get("properties", {}).get("title"): s
                for s in raw.get("sheets", [])}
        if any(name not in seen for name, _ in PROTECTED):
            raise CopyScopeError("PROTECTED_SNAPSHOT_INCOMPLETE")
        canonical = []
        for name, _ in PROTECTED:
            sheet = seen[name]
            canonical.append((
                name, sheet.get("properties", {}).get("sheetId"),
                sheet.get("data", []),
            ))
        return hashlib.sha256(json.dumps(
            canonical, ensure_ascii=False, sort_keys=True,
            separators=(",", ":"),
        ).encode("utf-8")).hexdigest()

    def batch_update(self, spreadsheet_id, requests):
        self._check_id(spreadsheet_id)
        self.get_metadata(spreadsheet_id)
        if not isinstance(requests, list) or not requests:
            raise CopyScopeError("EMPTY_OR_UNSUPPORTED_SHEET_BATCH")
        allowed_ids = {v: 17 if k == LOTS else 16
                       for k, v in self.expected_ids.items()}
        touched = set()
        for request in requests:
            if not isinstance(request, dict) or set(request) != {"updateCells"}:
                raise CopyScopeError("ONLY_COPY_UPDATE_CELLS_ALLOWED")
            update = request["updateCells"]
            area = update.get("range", {})
            sid = area.get("sheetId")
            row = area.get("startRowIndex")
            col = area.get("startColumnIndex")
            if (sid not in allowed_ids or type(row) is not int
                    or type(col) is not int or row < 4 or row >= 1000
                    or col < 0 or col >= allowed_ids[sid]
                    or area.get("endRowIndex") != row + 1
                    or area.get("endColumnIndex") != col + 1
                    or update.get("fields") != "userEnteredValue"):
                raise CopyScopeError("UNSAFE_CELL_WRITE_COORDINATES")
            if (sid, row, col) in touched:
                raise CopyScopeError("DUPLICATE_WRITE_CELL")
            touched.add((sid, row, col))
            rows = update.get("rows", [])
            if len(rows) != 1 or len(rows[0].get("values", [])) != 1:
                raise CopyScopeError("MULTICELL_OR_UNBOUNDED_UPDATE")
            value = rows[0]["values"][0]
            if not isinstance(value, dict) or (
                value and (set(value) != {"userEnteredValue"}
                           or not isinstance(value["userEnteredValue"], dict)
                           or set(value["userEnteredValue"]) not in
                           ({"stringValue"}, {"numberValue"}, {"boolValue"}))
            ):
                raise CopyScopeError("UNSAFE_FORMULA_OR_CELL_OBJECT")
            if value:
                kind, scalar = next(iter(value["userEnteredValue"].items()))
                if (kind == "stringValue"
                        and (not isinstance(scalar, str) or scalar.startswith("="))):
                    raise CopyScopeError("UNSAFE_FORMULA_LIKE_TEXT")
                if kind == "numberValue" and (
                    isinstance(scalar, bool) or not isinstance(scalar, (int, float))
                    or not math.isfinite(scalar)
                ):
                    raise CopyScopeError("UNSAFE_CELL_NUMBER")
                if kind == "boolValue" and not isinstance(scalar, bool):
                    raise CopyScopeError("UNSAFE_CELL_BOOLEAN")
        return self.service.spreadsheets().batchUpdate(
            spreadsheetId=spreadsheet_id, body={"requests": requests},
        ).execute()
