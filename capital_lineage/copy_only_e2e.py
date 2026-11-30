"""Phase 7: on-demand Dime-ledger → isolated shadow → COPY-only Sheets changes.

Source workflow: DIME_SCREENSHOT_TRANSACTION_WORKFLOW_Update_11-20-2026.md.
A screenshot is first parsed and posted through the EXISTING canonical Transactions
workflow. This code never posts a trade or executes a broker order.

A broker receipt verifier must be injected from outside; no verifier/auth credentials
are shipped and a screenshot or a user-supplied 'verified' flag alone is not proof.
All accepted processing runs on MemoryShadowStore, then emits narrowly scoped
CellChanges for CopyOnlyLineageWriter, never a Production write.
"""
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation
from copy import deepcopy
import re

from .copy_only_sheet_writer import (
    LOTS, ALLOCATIONS, CellChange, CellRef, CopyOnlyLineageWriter,
)
from .funding_allocation import CashLot, PreBuyCashEvidence
from .shadow_processor import (
    MemoryShadowStore, ShadowEvent, ShadowSnapshot, RESULT_APPLIED,
    RESULT_PENDING, RESULT_NOOP, RESULT_STOP, run_isolated_on_demand,
)

TRANSACTION_HEADERS = (
    "Source ID", "Date", "Account", "Asset", "Asset Class", "Action",
    "Quantity", "Price", "Fee", "Fee Unit", "Currency", "FX Rate",
    "Net Quantity", "Gross Value THB", "Net Cash Flow THB",
    "Cost Basis Change THB", "Realized P&L THB", "Running Qty",
    "Running Cost Basis THB", "Avg Cost / Unit THB", "Data Check", "Notes",
)
LOT_HEADERS = (
    "Lot ID", "Account", "Created Date", "Currency", "Origin Class",
    "Origin Asset", "Origin Transaction", "Parent Lot", "Source Event ID",
    "Conversion FX Rate", "Native Amount Created", "Native Amount Remaining",
    "THB Attribution Amount", "THB Attribution Remaining", "Status",
    "Confidence", "Notes",
)
ALLOCATION_HEADERS = (
    "Allocation ID", "Investment Source ID", "Source Type",
    "Capital Lot ID", "Account", "Asset", "Native Currency",
    "Native Amount Allocated", "Native Amount Remaining Invested",
    "THB Attribution", "THB Attribution Remaining", "Allocation Date",
    "Origin Class", "Origin Asset", "Confidence", "Notes",
)
NUMERIC_LOTS = frozenset((9, 10, 11, 12, 13))
NUMERIC_ALLOCS = frozenset((7, 8, 9, 10))
SAFE_LOT_EDITS = frozenset(("Native Amount Remaining", "THB Attribution Remaining", "Status"))
SAFE_ALLOC_EDITS = frozenset(("Native Amount Remaining Invested", "THB Attribution Remaining", "Notes"))
SOURCE_WORKFLOW = "DIME_SCREENSHOT_TRANSACTION_WORKFLOW_Update_11-20-2026.md"
COPY_READY = "COPY_ONLY_CHANGES_PREPARED"
COPY_WRITTEN = "COPY_ONLY_SHADOW_WRITE_READBACK"
COPY_PENDING = "SHADOW_UPDATE_PENDING"
COPY_REVIEW = "STOP_FOR_REVIEW"
COPY_NOOP = "COPY_ONLY_IDEMPOTENT_NOOP"


@dataclass(frozen=True)
class CopySheetTables:
    # Matrices include the exact row-4 header; data begins at zero-based row 4.
    transactions: tuple[tuple[object, ...], ...]
    lots: tuple[tuple[object, ...], ...]
    allocations: tuple[tuple[object, ...], ...]
    checks: tuple[dict, ...]
    protected_fingerprint: str


@dataclass(frozen=True)
class ParsedDimeTrade:
    """Already-read screenshot data; not a validated broker record on its own."""
    source_id: str
    screenshot_id: str
    execution_receipt_id: str
    account: str
    asset: str
    action: str
    executed_at: str
    quantity: Decimal
    currency: str
    price: Decimal | None = None
    fee: Decimal | None = None
    fee_unit: str | None = None


@dataclass(frozen=True)
class CopyE2EPlan:
    status: str
    source_id: str
    reason: str
    changes: tuple[CellChange, ...]
    created_lots: int = 0
    created_allocations: int = 0
    production_write_allowed: bool = False
    broker_authentication_included: bool = False
    expected_protected_fingerprint: str = ""


class E2EStop(ValueError):
    pass


def _money(value, field):
    if isinstance(value, bool):
        raise E2EStop(field + "_INVALID")
    try:
        n = Decimal(str(value))
    except (InvalidOperation, ValueError, TypeError) as exc:
        raise E2EStop(field + "_INVALID") from exc
    if not n.is_finite():
        raise E2EStop(field + "_INVALID")
    return n


def _date(value):
    # Google Sheets 1900-date system; this converts calendar day ONLY.
    # Exact execution time must still come from an independent broker receipt.
    if isinstance(value, str):
        try:
            if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
                raise ValueError("date must be ISO")
            return datetime.strptime(value, "%Y-%m-%d").date().isoformat()
        except ValueError as exc:
            raise E2EStop("CANONICAL_DATE_INVALID") from exc
    if type(value) in (int, float):
        n = _money(value, "CANONICAL_DATE")
        if n != n.to_integral_value() or not 1 <= n <= 100000:
            raise E2EStop("CANONICAL_DATE_AMBIGUOUS_SERIAL")
        return (datetime(1899, 12, 30) + timedelta(days=int(n))).date().isoformat()
    raise E2EStop("CANONICAL_DATE_UNSUPPORTED")


def _table(matrix, headers, kind):
    if not isinstance(matrix, tuple) or not matrix or tuple(matrix[0]) != headers:
        raise E2EStop(kind + "_SCHEMA_MISMATCH")
    rows = []
    for raw in matrix[1:]:
        if len(raw) > len(headers):
            raise E2EStop(kind + "_ROW_TOO_WIDE")
        padded = tuple(raw) + (None,) * (len(headers) - len(raw))
        if all(v is None or v == "" for v in padded):
            raise E2EStop(kind + "_INTERIOR_BLANK_ROW")
        rows.append(dict(zip(headers, (None if v == "" else v for v in padded))))
    return tuple(rows)


def _checks_ok(checks):
    for label in ("Overall Operational Status", "Capital Lineage Shadow Status"):
        found = [r for r in checks if r.get("Check") == label]
        if len(found) != 1 or found[0].get("Status") != "OK":
            raise E2EStop("CHECK_BLOCKED_" + label.upper().replace(" ", "_"))


def parse_copy_tables(tables: CopySheetTables):
    if not isinstance(tables.protected_fingerprint, str) or not tables.protected_fingerprint:
        raise E2EStop("PROTECTED_FINGERPRINT_MISSING")
    _checks_ok(tables.checks)
    tx = _table(tables.transactions, TRANSACTION_HEADERS, "TRANSACTIONS")
    lots = _table(tables.lots, LOT_HEADERS, "LOTS")
    allocs = _table(tables.allocations, ALLOCATION_HEADERS, "ALLOCATIONS")
    source_ids = [r["Source ID"] for r in tx]
    if not source_ids or any(not isinstance(x, str) or not x for x in source_ids) or len(set(source_ids)) != len(source_ids):
        raise E2EStop("DUPLICATE_OR_MISSING_SOURCE_ID")
    if any(r.get("Data Check") != "OK" for r in tx):
        raise E2EStop("CANONICAL_DATA_CHECK_NOT_OK")
    for records, key in ((lots, "Lot ID"), (allocs, "Allocation ID")):
        vals = [r.get(key) for r in records]
        if any(not isinstance(x, str) or not x for x in vals) or len(set(vals)) != len(vals):
            raise E2EStop("DUPLICATE_OR_MISSING_" + key.upper().replace(" ", "_"))
    tx = tuple({**r, "Date": _date(r["Date"])} for r in tx)
    return ShadowSnapshot(0, tx, lots, allocs, tables.protected_fingerprint)


def _instant(value):
    if not isinstance(value, str) or "T" not in value:
        raise E2EStop("EXECUTION_EXACT_TIMESTAMP_REQUIRED")
    try:
        d = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError as exc:
        raise E2EStop("EXECUTION_TIMESTAMP_INVALID") from exc
    if d.tzinfo is None or d.utcoffset() is None:
        raise E2EStop("EXECUTION_TIMEZONE_MISSING")
    return d.astimezone(timezone.utc)


def _match_screenshot(event, screenshot, transactions):
    if screenshot is None:
        raise E2EStop("SCREENSHOT_PARSED_DETAILS_MISSING")
    if not screenshot.screenshot_id or not screenshot.execution_receipt_id:
        raise E2EStop("SCREENSHOT_OR_RECEIPT_ID_MISSING")
    if screenshot.execution_receipt_id != event.execution_evidence_id:
        raise E2EStop("EXECUTION_RECEIPT_ID_MISMATCH")
    if _instant(event.executed_at) != _instant(screenshot.executed_at):
        raise E2EStop("EXECUTION_TIMESTAMP_MISMATCH")
    found = [r for r in transactions if r.get("Source ID") == event.source_id]
    if len(found) != 1:
        raise E2EStop("CANONICAL_TRADE_NOT_FOUND_UNIQUE")
    ledger = found[0]
    for field, val in (
        ("Source ID", screenshot.source_id), ("Account", screenshot.account),
        ("Asset", screenshot.asset), ("Action", screenshot.action),
        ("Currency", screenshot.currency),
    ):
        if ledger.get(field) != val:
            raise E2EStop("SCREENSHOT_CANONICAL_" + field.upper().replace(" ", "_") + "_MISMATCH")
    if event.source_id != screenshot.source_id:
        raise E2EStop("SHADOW_EVENT_SOURCE_ID_MISMATCH")
    if ledger["Date"] != event.executed_at[:10]:
        raise E2EStop("CANONICAL_DATE_EXECUTION_MISMATCH")
    if _money(ledger.get("Quantity"), "QUANTITY") != _money(screenshot.quantity, "SCREENSHOT_QUANTITY"):
        raise E2EStop("SCREENSHOT_CANONICAL_QUANTITY_MISMATCH")
    for field, value in (("Price", screenshot.price), ("Fee", screenshot.fee)):
        if value is not None and _money(ledger.get(field), field.upper()) != _money(value, "SCREENSHOT_" + field.upper()):
            raise E2EStop("SCREENSHOT_CANONICAL_" + field.upper() + "_MISMATCH")
    if screenshot.fee_unit is not None and ledger.get("Fee Unit") != screenshot.fee_unit:
        raise E2EStop("SCREENSHOT_FEE_UNIT_MISMATCH")


def _equal_field(left, right, numeric):
    if left in (None, "") and right in (None, ""):
        return True
    if numeric and left not in (None, "") and right not in (None, ""):
        return _money(left, "LINEAGE") == _money(right, "LINEAGE")
    return left == right


def _typed(value, numeric):
    if value in (None, ""):
        return None
    if numeric:
        decimal = _money(value, "CELL_NUMBER")
        # Sheets stores IEEE-754 numbers; reject values too precise to represent
        # within meaningful safe report precision rather than writing wrong cash.
        number = float(decimal)
        if not (-1e30 < number < 1e30) or abs(decimal - Decimal(str(number))) > Decimal("0.00000001"):
            raise E2EStop("CELL_NUMBER_PRECISION_UNSAFE")
        return {"numberValue": number}
    if isinstance(value, bool):
        return {"boolValue": value}
    if not isinstance(value, str):
        raise E2EStop("LINEAGE_TEXT_FIELD_NOT_STRING")
    if value.startswith("="):
        raise E2EStop("LINEAGE_FORMULA_WRITE_FORBIDDEN")
    return {"stringValue": value}


def _diff(before, after, tab, headers, numeric_fields, allowed_fields):
    if len(after) < len(before):
        raise E2EStop("DELETING_OLD_LINEAGE_ROWS_FORBIDDEN")
    changes = []
    for i, row in enumerate(after):
        old = before[i] if i < len(before) else {}
        if i < len(before) and row.get(headers[0]) != old.get(headers[0]):
            raise E2EStop("REORDERED_OR_REPLACED_LINEAGE_ID")
        # Full field schema is necessary for newly generated rows. Optional
        # fields may be None; core source/ids must be provided.
        if i >= len(before):
            required = ("Lot ID", "Account", "Currency", "Origin Class", "Status") if tab == LOTS else (
                "Allocation ID", "Investment Source ID", "Capital Lot ID",
                "Account", "Asset", "Native Currency", "Source Type")
            if any(not row.get(f) for f in required):
                raise E2EStop("NEW_LINEAGE_ROW_MISSING_REQUIRED_FIELD")
        for j, field in enumerate(headers):
            original, computed = old.get(field), row.get(field)
            if _equal_field(original, computed, j in numeric_fields):
                continue
            if i < len(before) and field not in allowed_fields:
                raise E2EStop("EXISTING_LINEAGE_IMMUTABLE_FIELD_CHANGED")
            changes.append(CellChange(
                CellRef(tab, i + 4, j),
                _typed(original, j in numeric_fields),
                _typed(computed, j in numeric_fields),
            ))
    return tuple(changes)


def prepare_copy_only_e2e(
    tables: CopySheetTables,
    event: ShadowEvent | None,
    screenshot: ParsedDimeTrade | None = None,
    *,
    receipt_verifier=None,
    proven_cash_lots: tuple[CashLot, ...] = (),
    broker_cash: PreBuyCashEvidence | None = None,
) -> CopyE2EPlan:
    """In-memory full path, no external writes.

    receipt_verifier is an injected independently trusted function over
    (screenshot, event) => bool; no real verifier is included in this repo.
    """
    source = event.source_id if event is not None else ""
    try:
        initial = parse_copy_tables(tables)
        if event is None:
            return CopyE2EPlan(COPY_PENDING, "", "NO_POSTED_TRADE_SELECTED", ())
        _match_screenshot(event, screenshot, initial.transactions)
        if receipt_verifier is None or not callable(receipt_verifier):
            return CopyE2EPlan(COPY_PENDING, source, "INDEPENDENT_BROKER_VERIFIER_NOT_CONFIGURED", ())
        if receipt_verifier(screenshot, event) is not True:
            return CopyE2EPlan(COPY_PENDING, source, "BROKER_RECEIPT_NOT_INDEPENDENTLY_VERIFIED", ())
        # A verified execution receipt alone does not make SELL proceeds spendable.
        store = MemoryShadowStore(initial)
        outcome = run_isolated_on_demand(
            store, event, proven_cash_lots=proven_cash_lots, broker_cash=broker_cash)
        if outcome.status == RESULT_PENDING:
            return CopyE2EPlan(COPY_PENDING, source, outcome.reason, ())
        if outcome.status == RESULT_STOP:
            return CopyE2EPlan(COPY_REVIEW, source, outcome.reason, ())
        if outcome.status == RESULT_NOOP:
            return CopyE2EPlan(COPY_NOOP, source, "SOURCE_ID_ALREADY_PROCESSED", ())
        if outcome.status != RESULT_APPLIED:
            raise E2EStop("UNEXPECTED_PROCESSOR_RESULT")
        after = store.read()
        if after.transactions != initial.transactions or after.protected_fingerprint != initial.protected_fingerprint:
            raise E2EStop("CANONICAL_ACCOUNTING_PROTECTED_DATA_CHANGED")
        changes = _diff(initial.lots, after.lots, LOTS, LOT_HEADERS, NUMERIC_LOTS, SAFE_LOT_EDITS)
        changes += _diff(initial.allocations, after.allocations, ALLOCATIONS, ALLOCATION_HEADERS,
                         NUMERIC_ALLOCS, SAFE_ALLOC_EDITS)
        if not changes:
            raise E2EStop("PROCESSOR_APPLIED_WITHOUT_LINEAGE_DELTA")
        return CopyE2EPlan(COPY_READY, source, "COPY_ONLY_FIXTURE_RECONCILED", changes,
                           outcome.created_lots, outcome.created_allocations,
                           expected_protected_fingerprint=initial.protected_fingerprint)
    except E2EStop as exc:
        return CopyE2EPlan(COPY_REVIEW, source, str(exc), ())
    except Exception as exc:
        # Never allow unknown failures to turn into a write plan.
        return CopyE2EPlan(COPY_REVIEW, source, "E2E_UNEXPECTED_FAILURE:" + type(exc).__name__, ())


def apply_prepared_copy_plan(
    plan: CopyE2EPlan, writer: CopyOnlyLineageWriter
):
    """Only explicit on-demand copy writer; no Production or scheduled path."""
    if type(writer) is not CopyOnlyLineageWriter:
        raise E2EStop("COPY_ONLY_WRITER_REQUIRED")
    if plan.status != COPY_READY or not plan.changes or plan.production_write_allowed:
        raise E2EStop("NO_APPROVED_COPY_ONLY_CHANGE_PLAN")
    # Reject stale canonical accounting before any copy-only write request.
    # This is a client preflight check, NOT a server-side CAS.
    if (not plan.expected_protected_fingerprint or
            writer.client.protected_digest(writer.copy_id)
            != plan.expected_protected_fingerprint):
        raise E2EStop("STALE_PROTECTED_CANONICAL_SNAPSHOT")
    return writer.apply(plan.changes)
