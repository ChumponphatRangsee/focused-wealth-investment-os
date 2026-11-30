"""Phase 6 release gate: deterministic read-only inspection and fixture dry-run.

For a *personal-use* Investment Portfolio Tracker. No API connector, live write,
broker access, scheduled tasks, trade execution or production activation here.

Note: the user waived a LIVE production-recovery drill, not the requirement
to establish safe recovery/consistency before touching live lineage tabs.
This module deliberately cannot grant permission to write to Production.
"""
from dataclasses import asdict, dataclass
from decimal import Decimal, InvalidOperation
import hashlib
import json

from .funding_allocation import CashLot, PreBuyCashEvidence
from .shadow_processor import (
    MemoryShadowStore, ShadowEvent, ShadowSnapshot, RESULT_APPLIED,
    RESULT_NOOP, RESULT_PENDING, RESULT_STOP, run_isolated_on_demand,
)

STATUS_BLOCKED = "PRODUCTION_ACTIVATION_BLOCKED"
MODE = "READ_ONLY_PRECHECK"
RECOVERY_WAIVER = "SKIPPED_BY_USER_NOT_VERIFIED"
ALWAYS_BLOCKERS = (
    "PRODUCTION_GOOGLE_SHEETS_WRITE_ADAPTER_NOT_IMPLEMENTED",
    "PRODUCTION_TWO_TAB_CONCURRENCY_BACKUP_RECOVERY_NOT_VERIFIED",
    "BROKER_EXECUTION_SETTLEMENT_FX_AUTHENTICATION_NOT_IMPLEMENTED",
)
CORE_STATUS = "Overall Operational Status"
SHADOW_STATUS = "Capital Lineage Shadow Status"


@dataclass(frozen=True)
class PreflightReport:
    status: str
    mode: str
    preview_status: str
    source_id: str | None
    reasons: tuple[str, ...]
    transaction_count: int
    capital_lot_count: int
    allocation_count: int
    available_lot_count: int
    quarantined_lot_count: int
    production_recovery_drill: str
    wrote_to_production: bool
    audit_receipt_sha256: str


def _bad_ids(rows, field):
    ids = [r.get(field) for r in rows]
    return (any(not isinstance(x, str) or not x.strip() for x in ids)
            or len(ids) != len(set(ids)))


def _decimal(value):
    if isinstance(value, bool):
        return None
    try:
        out = Decimal(str(value))
    except (InvalidOperation, TypeError, ValueError):
        return None
    return out if out.is_finite() else None


def _baseline_reasons(snapshot, checks):
    reasons = []
    if not snapshot.protected_fingerprint:
        reasons.append("PROTECTED_ACCOUNTING_FINGERPRINT_MISSING")
    if _bad_ids(snapshot.transactions, "Source ID"):
        reasons.append("CANONICAL_SOURCE_IDS_INVALID_OR_DUPLICATED")
    if any(row.get("Data Check") != "OK" for row in snapshot.transactions):
        reasons.append("CANONICAL_TRANSACTION_DATA_CHECK_NOT_OK")
    if _bad_ids(snapshot.lots, "Lot ID"):
        reasons.append("CAPITAL_LOT_IDS_INVALID_OR_DUPLICATED")
    if _bad_ids(snapshot.allocations, "Allocation ID"):
        reasons.append("CAPITAL_ALLOCATION_IDS_INVALID_OR_DUPLICATED")
    if any((_decimal(lot.get("Native Amount Remaining")) is None or
            _decimal(lot.get("Native Amount Remaining")) < 0)
           for lot in snapshot.lots):
        reasons.append("LOT_NATIVE_BALANCE_INVALID")
    if any((_decimal(lot.get("THB Attribution Remaining")) is None or
            _decimal(lot.get("THB Attribution Remaining")) < 0)
           for lot in snapshot.lots):
        reasons.append("LOT_THB_ATTRIBUTION_INVALID")
    for label in (CORE_STATUS, SHADOW_STATUS):
        matching = [r for r in checks if r.get("Check") == label]
        if len(matching) != 1 or matching[0].get("Status") != "OK":
            reasons.append(label.upper().replace(" ", "_") + "_NOT_OK")
    return reasons


def assess_activation_read_only(
    snapshot: ShadowSnapshot,
    checks: tuple[dict, ...],
    *,
    event: ShadowEvent | None = None,
    broker_cash: PreBuyCashEvidence | None = None,
    proven_cash_lots: tuple[CashLot, ...] = (),
) -> PreflightReport:
    """Inspect a caller-provided *read-only* snapshot; dry-run only on a clone.

    The caller must already have obtained canonical Sheet values through an
    independent read-only channel. This function cannot authenticate them.
    Even a successful dry-run is not Production activation approval.
    """
    reasons = list(ALWAYS_BLOCKERS)
    reasons.extend(_baseline_reasons(snapshot, checks))
    available = sum(r.get("Status") == "AVAILABLE" for r in snapshot.lots)
    quarantined = sum(r.get("Status") == "QUARANTINED_UNRESOLVED" for r in snapshot.lots)
    preview = "NOT_RUN"
    source = event.source_id if event is not None else None

    if event is None:
        reasons.append("NO_NEW_CANONICAL_TRADE_FOR_ON_DEMAND_DRY_RUN")
    elif any(r not in ALWAYS_BLOCKERS for r in reasons):
        preview = "BASELINE_FAILED_CLOSED"
    else:
        before = snapshot
        fixture = MemoryShadowStore(before)
        result = run_isolated_on_demand(
            fixture, event,
            proven_cash_lots=proven_cash_lots, broker_cash=broker_cash)
        # In-memory only: there is no Production adapter to access.
        if fixture.read().transactions != before.transactions:
            reasons.append("DRY_RUN_CANONICAL_ROWS_CHANGED")
        if fixture.read().protected_fingerprint != before.protected_fingerprint:
            reasons.append("DRY_RUN_PROTECTED_BASELINE_CHANGED")
        preview = result.status
        if result.status == RESULT_PENDING:
            reasons.append("DRY_RUN_PENDING:" + result.reason)
        elif result.status == RESULT_STOP:
            reasons.append("DRY_RUN_STOP_FOR_REVIEW:" + result.reason)
        elif result.status not in (RESULT_APPLIED, RESULT_NOOP):
            reasons.append("DRY_RUN_UNRECOGNIZED_STATUS")

    if not available and (event is None or event.buy is not None):
        reasons.append("NO_VERIFIED_AVAILABLE_CASH_LOTS_IN_SNAPSHOT")
    # Stable, minimal audit fingerprint. No personal ledger row content or
    # broker receipt is serialized to the report.
    receipt = {
        "mode": MODE,
        "status": STATUS_BLOCKED,
        "preview": preview,
        "source": source,
        "reasons": reasons,
        "counts": [len(snapshot.transactions), len(snapshot.lots),
                   len(snapshot.allocations), available, quarantined],
        "production_recovery_drill": RECOVERY_WAIVER,
        "wrote_to_production": False,
    }
    digest = hashlib.sha256(
        json.dumps(receipt, sort_keys=True, separators=(",", ":")).encode("utf-8")
    ).hexdigest()
    return PreflightReport(
        status=STATUS_BLOCKED, mode=MODE, preview_status=preview,
        source_id=source, reasons=tuple(reasons),
        transaction_count=len(snapshot.transactions),
        capital_lot_count=len(snapshot.lots),
        allocation_count=len(snapshot.allocations),
        available_lot_count=available,
        quarantined_lot_count=quarantined,
        production_recovery_drill=RECOVERY_WAIVER,
        wrote_to_production=False, audit_receipt_sha256=digest,
    )


def audit_receipt_json(report: PreflightReport) -> str:
    """Operator-copyable, deterministic receipt. No automatic persistence."""
    return json.dumps(asdict(report), sort_keys=True, indent=2)
