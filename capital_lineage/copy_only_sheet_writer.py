"""Copy-only Google Sheets lineage-cell writer; NEVER a Production adapter.

This uses dependency-injected Sheets operations so callers can connect the
Google Sheets batchUpdate/get APIs explicitly. No credentials, network calls,
scheduled triggers, broker calls, or live portfolio mutations are shipped.

Only a previously verified, privately owned COPY-ONLY workbook, and only the
two existing lineage tabs, may be modified. The adapter is intentionally not
connected to the Phase 4 production processor. It does not implement Google
Sheets compare-and-swap; cross-request races remain a release blocker.

The live Production rollback drill was explicitly waived, NOT passed.
"""

from dataclasses import dataclass
from copy import deepcopy
import json
import math

LOTS = "_Capital Lots"
ALLOCATIONS = "_Capital Allocations"
ALLOWED = frozenset((LOTS, ALLOCATIONS))
COPY_MARKER = "Capital Lineage COPY-ONLY"
RECOVERY_WAIVER = "SKIPPED_BY_USER_NOT_VERIFIED"
WRITE_PASS = "COPY_WRITE_READBACK_PASS"
NOOP = "COPY_IDEMPOTENT_NOOP"
RESTORED = "COPY_ROLLBACK_VERIFIED"


class CopyScopeError(ValueError):
    """Unsupported destination, unexpected data, or unsafe write request."""


class RecoveryUnverifiedError(RuntimeError):
    """Do not retry blindly: a copy changed unexpectedly or recovery failed."""


@dataclass(frozen=True)
class CellRef:
    tab: str
    row: int  # zero-indexed, must be 5th row or later
    col: int  # zero-indexed, within existing 17/16-column schema


@dataclass(frozen=True)
class CellChange:
    cell: CellRef
    before: dict | None
    after: dict | None


@dataclass(frozen=True)
class CopyWriteReceipt:
    status: str
    changed_cells: int
    production_writes: int = 0
    production_recovery_drill: str = RECOVERY_WAIVER
    note: str = "COPY_WORKBOOK_ONLY_NO_PRODUCTION_ACTIVATION"


def _canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"))


def _check_value(value):
    if value is None:
        return
    if not isinstance(value, dict) or len(value) != 1:
        raise CopyScopeError("CELL_VALUE_MUST_BE_SINGLE_TYPED_FIELD")
    key, val = next(iter(value.items()))
    if key not in ("stringValue", "numberValue", "boolValue"):
        raise CopyScopeError("FORMULA_CHIP_OR_UNSUPPORTED_VALUE_FORBIDDEN")
    if key == "stringValue" and not isinstance(val, str):
        raise CopyScopeError("INVALID_STRING_VALUE")
    if key == "numberValue" and (not isinstance(val, (float, int))
                                 or isinstance(val, bool) or not math.isfinite(val)):
        raise CopyScopeError("INVALID_NUMBER_VALUE")
    if key == "boolValue" and not isinstance(val, bool):
        raise CopyScopeError("INVALID_BOOL_VALUE")


class CopyOnlyLineageWriter:
    """Narrow write/readback/recovery on a *non-Production* workbook copy.

    Transport protocol:
      get_metadata(spreadsheet_id) -> {"title": str, "sheets": {name: id}}
      read_user_values(spreadsheet_id, tuple[CellRef, ...])
          -> tuple[dict|None, ...] of exact userEnteredValue objects
      protected_digest(spreadsheet_id) -> SHA256 of read-only protected regions
      batch_update(spreadsheet_id, list[Google Sheets batchUpdate request])

    An injected transport is not a privileged pass: title, IDs, fields and
    exact preimages are checked here. It cannot enforce server-side OAuth
    least privilege, cross-process locks, or atomic compare-and-swap.
    """
    def __init__(self, transport, *, workbook_copy_id, production_id):
        if (not isinstance(workbook_copy_id, str)
                or not isinstance(production_id, str)
                or not workbook_copy_id.strip() or not production_id.strip()
                or workbook_copy_id == production_id):
            raise CopyScopeError("COPY_ID_MISSING_OR_EQUALS_PRODUCTION")
        self.client = transport
        self.copy_id = workbook_copy_id
        self.production_id = production_id

    def _metadata(self):
        meta = self.client.get_metadata(self.copy_id)
        if not isinstance(meta, dict):
            raise CopyScopeError("COPY_METADATA_NOT_VERIFIED")
        if not str(meta.get("title", "")).startswith(COPY_MARKER):
            raise CopyScopeError("TARGET_IS_NOT_VERIFIED_COPY_ONLY_WORKBOOK")
        by_name = meta.get("sheets")
        if not isinstance(by_name, dict):
            raise CopyScopeError("SHEET_NAMES_AND_IDS_REQUIRED")
        if any(n not in by_name or not isinstance(by_name[n], int) or
               isinstance(by_name[n], bool) for n in ALLOWED):
            raise CopyScopeError("CANONICAL_LINEAGE_SHEET_IDS_MISSING")
        if by_name[LOTS] == by_name[ALLOCATIONS]:
            raise CopyScopeError("LINEAGE_SHEET_IDS_COLLIDE")
        return by_name

    def _validate(self, changes):
        if not isinstance(changes, tuple) or not changes:
            raise CopyScopeError("NONEMPTY_TUPLE_OF_CHANGES_REQUIRED")
        unique = set()
        for item in changes:
            if not isinstance(item, CellChange) or not isinstance(item.cell, CellRef):
                raise CopyScopeError("CELL_CHANGE_TYPE_INVALID")
            cell = item.cell
            if cell.tab not in ALLOWED:
                raise CopyScopeError("CROSS_TAB_WRITE_FORBIDDEN")
            limit = 17 if cell.tab == LOTS else 16
            if (not isinstance(cell.row, int) or isinstance(cell.row, bool)
                    or not isinstance(cell.col, int) or isinstance(cell.col, bool)
                    or cell.row < 4 or not 0 <= cell.col < limit):
                raise CopyScopeError("OUTSIDE_EXISTING_LINEAGE_DATA_RANGE")
            key = (cell.tab, cell.row, cell.col)
            if key in unique:
                raise CopyScopeError("DUPLICATE_CELL_CHANGE")
            unique.add(key)
            _check_value(item.before)
            _check_value(item.after)

    @staticmethod
    def _request(cell, value, sheet_ids):
        """Return an exact single-cell updateCells request; no formats touched."""
        return {"updateCells": {
            "range": {
                "sheetId": sheet_ids[cell.tab],
                "startRowIndex": cell.row,
                "endRowIndex": cell.row + 1,
                "startColumnIndex": cell.col,
                "endColumnIndex": cell.col + 1,
            },
            "rows": [{
                "values": [{} if value is None else
                           {"userEnteredValue": deepcopy(value)}]
            }],
            "fields": "userEnteredValue",
        }}

    def _read(self, changes):
        refs = tuple(x.cell for x in changes)
        actual = self.client.read_user_values(self.copy_id, refs)
        if not isinstance(actual, tuple) or len(actual) != len(refs):
            raise RecoveryUnverifiedError("CELL_READBACK_INCOMPLETE")
        return actual

    def _restore(self, changes, sheet_ids, original_protected_digest):
        try:
            current = self._read(changes)
            undo = []
            for change, value in zip(changes, current):
                if _canonical(value) == _canonical(change.before):
                    continue
                if _canonical(value) != _canonical(change.after):
                    raise RecoveryUnverifiedError(
                        "CONCURRENT_OR_UNKNOWN_VALUE_REFUSE_BLIND_ROLLBACK")
                undo.append(self._request(change.cell, change.before, sheet_ids))
            if undo:
                self.client.batch_update(self.copy_id, undo)
            restored = self._read(changes)
            if (any(_canonical(v) != _canonical(x.before)
                    for v, x in zip(restored, changes))
                    or self.client.protected_digest(self.copy_id)
                       != original_protected_digest):
                raise RecoveryUnverifiedError("COPY_READBACK_OR_PROTECTED_PARITY_FAILED")
            return CopyWriteReceipt(status=RESTORED, changed_cells=len(undo))
        except RecoveryUnverifiedError:
            raise
        except Exception as exc:
            raise RecoveryUnverifiedError(
                "COPY_RECOVERY_FAILED_REQUIRE_MANUAL_REVIEW") from exc

    def apply(self, changes: tuple[CellChange, ...]) -> CopyWriteReceipt:
        """Read preimages twice -> copy-only update -> readback; restore on error.

        WARNING: pre-read checks are not an atomic CAS with Google Sheets. The
        method NEVER grants a Production write permission or auto-trigger.
        """
        self._validate(changes)
        sheet_ids = self._metadata()
        first = self._read(changes)
        if any(_canonical(got) != _canonical(x.before)
               for got, x in zip(first, changes)):
            raise CopyScopeError("STALE_PREIMAGE_ABORT_WITHOUT_WRITE")
        baseline = self.client.protected_digest(self.copy_id)
        second = self._read(changes)
        if any(_canonical(got) != _canonical(x.before)
               for got, x in zip(second, changes)):
            raise CopyScopeError("CHANGED_AFTER_PREFLIGHT_ABORT")
        effective = tuple(x for x in changes if _canonical(x.before)
                          != _canonical(x.after))
        if not effective:
            return CopyWriteReceipt(status=NOOP, changed_cells=0)
        request = [self._request(x.cell, x.after, sheet_ids) for x in effective]
        try:
            self.client.batch_update(self.copy_id, request)
            readback = self._read(changes)
            if (any(_canonical(got) != _canonical(x.after)
                    for got, x in zip(readback, changes))
                    or self.client.protected_digest(self.copy_id) != baseline):
                return self._restore(changes, sheet_ids, baseline)
            return CopyWriteReceipt(status=WRITE_PASS, changed_cells=len(effective))
        except RecoveryUnverifiedError:
            raise
        except Exception:
            # An API timeout may happen after a partial remote write. Read the
            # cells rather than assuming no change; restore only known values.
            return self._restore(changes, sheet_ids, baseline)
