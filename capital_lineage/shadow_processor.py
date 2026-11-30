"""Isolated Phase 4 on-demand Capital Lineage shadow transaction processor.

There is deliberately NO production Google Sheets adapter, API invocation, CLI
auto-run, or scheduled trigger. MemoryShadowStore is a fixture-only double:
it models a single atomic two-tab transaction with guarded readback. A future
real adapter must independently authenticate broker/FX evidence, verify source
history, and receive separate activation approval before any live write.
"""
from copy import deepcopy
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
import hashlib
import json

from .funding_allocation import (
    CashLot, FundingRequest, PreBuyCashEvidence, allocate_verified_funding,
    SUCCESS as FUNDING_PREVIEW,
)
from .partial_sell import CanonicalSell, InvestedOrigin, LineageCalculationError, calculate_partial_sell

RESULT_APPLIED = "ISOLATED_SHADOW_APPLIED"
RESULT_NOOP = "ISOLATED_IDEMPOTENT_NOOP"
RESULT_PENDING = "SHADOW_UPDATE_PENDING"
RESULT_STOP = "STOP_FOR_REVIEW"
THB_TOLERANCE = Decimal("0.05")
NATIVE_TOLERANCE = Decimal("0.00001")
_PREFIX = "CL_P4_"


@dataclass(frozen=True)
class ShadowSnapshot:
    revision: int
    transactions: tuple[dict, ...]
    lots: tuple[dict, ...]
    allocations: tuple[dict, ...]
    protected_fingerprint: str


@dataclass(frozen=True)
class ShadowEvent:
    source_id: str
    executed_at: str
    execution_evidence_id: str
    buy: FundingRequest | None = None
    sell: CanonicalSell | None = None


@dataclass(frozen=True)
class ShadowOutcome:
    source_id: str
    status: str
    reason: str = ""
    created_lots: int = 0
    created_allocations: int = 0


class _Stop(ValueError):
    pass


def _value(v, name):
    if isinstance(v, bool):
        raise _Stop(name + "_INVALID")
    try:
        d = Decimal(str(v))
    except (InvalidOperation, ValueError, TypeError) as exc:
        raise _Stop(name + "_INVALID") from exc
    if not d.is_finite():
        raise _Stop(name + "_INVALID")
    return d


def _time(iso, name):
    if not isinstance(iso, str) or "T" not in iso:
        raise _Stop(name + "_EXACT_TIME_REQUIRED")
    try:
        d = datetime.fromisoformat(iso.replace("Z", "+00:00"))
    except ValueError as exc:
        raise _Stop(name + "_INVALID") from exc
    if d.utcoffset() is None:
        raise _Stop(name + "_TIMEZONE_REQUIRED")
    return d.astimezone(timezone.utc)


def _equal(a, b, name, tolerance=Decimal("0")):
    if abs(_value(a, name) - _value(b, name)) > tolerance:
        raise _Stop(name + "_LEDGER_MISMATCH")


def _digest(event, evidence, lots):
    def normalize(obj):
        if isinstance(obj, Decimal):
            return str(obj)
        if isinstance(obj, (tuple, list)):
            return [normalize(x) for x in obj]
        if isinstance(obj, dict):
            return {str(k): normalize(v) for k, v in sorted(obj.items())}
        if hasattr(obj, "__dataclass_fields__"):
            return normalize(asdict(obj))
        return obj
    b = json.dumps(normalize((event, evidence, lots)), sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(b.encode("utf-8")).hexdigest()


def _meta(event, digest):
    return (
        f"CL_P4_SOURCE={event.source_id} | CL_P4_HASH={digest} | "
        f"CL_P4_EXEC={event.executed_at} | SHADOW_ISOLATED"
    )


def _notes(row):
    return str(row.get("Notes") or "")


def _marker_value(notes, prefix):
    for part in notes.split(" | "):
        if part.startswith(prefix):
            return part[len(prefix):]
    return None


def _unique_ids(rows, field):
    ids = [r.get(field) for r in rows]
    if any(not isinstance(v, str) or not v.strip() for v in ids) or len(set(ids)) != len(ids):
        raise _Stop("DUPLICATE_OR_MISSING_" + field.upper().replace(" ", "_"))


class MemoryShadowStore:
    """Only a test double: never wire it to Production or external credentials."""
    def __init__(self, snapshot):
        self._current = deepcopy(snapshot)
        self.fail_before_commit = False
        self.tamper_readback = False
        self._committed = False

    def read(self):
        result = deepcopy(self._current)
        if self.tamper_readback and self._committed:
            changed = deepcopy(result)
            if changed.lots:
                changed.lots[0]["Status"] = "TAMPERED"
            return changed
        return result

    def commit_two_shadow_tabs(self, expected, lots, allocations):
        if self.fail_before_commit:
            raise RuntimeError("INJECTED_ATOMIC_WRITE_FAILURE")
        if self._current != expected:
            raise _Stop("CONCURRENT_STATE_CHANGE")
        self._current = ShadowSnapshot(
            revision=expected.revision + 1,
            transactions=deepcopy(expected.transactions),
            lots=tuple(deepcopy(lots)),
            allocations=tuple(deepcopy(allocations)),
            protected_fingerprint=expected.protected_fingerprint,
        )
        self._committed = True

    def rollback_fixture_only(self, original):
        self._current = deepcopy(original)
        self._committed = False


def run_isolated_on_demand(
    store: MemoryShadowStore,
    event: ShadowEvent,
    *,
    proven_cash_lots: tuple[CashLot, ...] = (),
    broker_cash: PreBuyCashEvidence | None = None,
) -> ShadowOutcome:
    """Validate -> calculate -> atomic fixture write -> readback; no live adapter."""
    if type(store) is not MemoryShadowStore:
        return ShadowOutcome(event.source_id, RESULT_STOP, "PRODUCTION_ADAPTER_NOT_IMPLEMENTED")
    try:
        before = store.read()
        outcome, lots, allocs = _prepare(before, event, proven_cash_lots, broker_cash)
        if outcome.status != RESULT_APPLIED:
            return outcome
        store.commit_two_shadow_tabs(before, lots, allocs)
        after = store.read()
        expected = ShadowSnapshot(
            before.revision + 1, before.transactions, tuple(lots), tuple(allocs),
            before.protected_fingerprint,
        )
        if after != expected:
            store.rollback_fixture_only(before)
            return ShadowOutcome(event.source_id, RESULT_STOP, "READBACK_MISMATCH_ROLLED_BACK_FIXTURE")
        return outcome
    except (_Stop, LineageCalculationError) as exc:
        return ShadowOutcome(event.source_id, RESULT_STOP, str(exc))
    except Exception as exc:
        # Only fixture store failures reach here; keep canonical/accounting untouched.
        return ShadowOutcome(event.source_id, RESULT_STOP, "ISOLATED_WRITE_ABORTED:" + type(exc).__name__)


def _prepare(state, event, proven_lots, cash):
    if not event.source_id or not event.execution_evidence_id:
        raise _Stop("SOURCE_OR_EXECUTION_EVIDENCE_MISSING")
    moment = _time(event.executed_at, "EXECUTION")
    if (event.buy is None) == (event.sell is None):
        raise _Stop("EXACTLY_ONE_TRADE_REQUIRED")
    _unique_ids(state.lots, "Lot ID")
    _unique_ids(state.allocations, "Allocation ID")
    trades = [r for r in state.transactions if r.get("Source ID") == event.source_id]
    if len(trades) != 1:
        raise _Stop("CANONICAL_SOURCE_ID_NOT_EXACTLY_ONCE")
    ledger = trades[0]
    if ledger.get("Data Check") != "OK":
        raise _Stop("CANONICAL_TRANSACTION_NOT_OK")
    if not isinstance(ledger.get("Date"), str) or ledger["Date"] != event.executed_at[:10]:
        # Phase 1 found mixed date representations; fail rather than guessing.
        raise _Stop("CANONICAL_DATE_NEEDS_EXPLICIT_RECONCILIATION")
    is_buy = event.buy is not None
    trade = event.buy if is_buy else event.sell
    for field, val in (("Account", trade.account), ("Asset", trade.asset),
                       ("Currency", trade.currency)):
        if ledger.get(field) != val:
            raise _Stop("CANONICAL_" + field.upper() + "_MISMATCH")
    if ledger.get("Action") != ("BUY" if is_buy else "SELL"):
        raise _Stop("CANONICAL_ACTION_MISMATCH")
    if event.source_id != trade.source_id:
        raise _Stop("TRADE_SOURCE_ID_MISMATCH")
    _equal(ledger.get("FX Rate"), trade.fx_thb_per_native if is_buy else trade.sell_fx_thb_per_native,
           "FX", Decimal("0.00000001"))

    fingerprint = _digest(event, cash if is_buy else None, proven_lots if is_buy else ())
    managed = []
    for row in state.lots + state.allocations:
        notes = _notes(row)
        marker = _marker_value(notes, "CL_P4_SOURCE=")
        if marker == event.source_id:
            managed.append(_marker_value(notes, "CL_P4_HASH="))
        elif ((row.get("Origin Transaction") == event.source_id)
              or (row.get("Investment Source ID") == event.source_id)):
            raise _Stop("PREEXISTING_SOURCE_REQUIRES_REVIEW")
    if managed:
        if all(v == fingerprint for v in managed):
            return ShadowOutcome(event.source_id, RESULT_NOOP), [], []
        raise _Stop("SOURCE_ID_CHANGED_OR_PARTIALLY_WRITTEN")

    # Stop backdated events compared with any already processed event for this
    # account. This does not infer timestamps from historical migration rows.
    for row in state.lots + state.allocations:
        if row.get("Account") != trade.account:
            continue
        prior = _marker_value(_notes(row), "CL_P4_EXEC=")
        if prior and _time(prior, "PRIOR_EXECUTION") > moment:
            raise _Stop("BACKDATED_OR_CORRECTED_EVENT_REQUIRES_REVIEW")

    copies_lots = deepcopy(list(state.lots))
    copies_alloc = deepcopy(list(state.allocations))
    stamp = _meta(event, fingerprint)
    if is_buy:
        _equal(ledger.get("Cost Basis Change THB"), trade.cost_basis_thb,
               "BUY_COST_BASIS", THB_TOLERANCE)
        _equal(ledger.get("Net Cash Flow THB"), -trade.cost_basis_thb,
               "BUY_NET_CASH", THB_TOLERANCE)
        if _value(ledger.get("Quantity"), "BUY_QUANTITY") <= 0:
            raise _Stop("BUY_QUANTITY_INVALID")
        decision = _build_buy(event, trade, proven_lots, cash, copies_lots, copies_alloc, stamp)
        if isinstance(decision, str):
            return ShadowOutcome(event.source_id, RESULT_PENDING, decision), [], []
        return ShadowOutcome(event.source_id, RESULT_APPLIED,
                             created_allocations=decision), copies_lots, copies_alloc
    else:
        _equal(ledger.get("Quantity"), trade.sell_quantity, "SELL_QUANTITY")
        _equal(ledger.get("Cost Basis Change THB"), -trade.disposed_basis_thb,
               "SELL_COST_BASIS", THB_TOLERANCE)
        _equal(ledger.get("Realized P&L THB"), trade.realized_pnl_thb,
               "SELL_REALIZED_PNL", THB_TOLERANCE)
        _equal(ledger.get("Net Cash Flow THB"), trade.net_cash_flow_thb,
               "SELL_NET_CASH", THB_TOLERANCE)
        _equal(ledger.get("Running Qty"),
               trade.quantity_before - trade.sell_quantity,
               "SELL_RUNNING_QTY", Decimal("0.00000001"))
        _equal(ledger.get("Running Cost Basis THB"),
               trade.basis_before_thb - trade.disposed_basis_thb,
               "SELL_RUNNING_COST_BASIS", THB_TOLERANCE)
        created = _build_sell(event, trade, copies_lots, copies_alloc, stamp)
        return ShadowOutcome(event.source_id, RESULT_APPLIED,
                             created_lots=created), copies_lots, copies_alloc


def _build_buy(event, trade, proven, cash, lots, alloc, stamp):
    lot_map = {row["Lot ID"]: row for row in lots}
    for p in proven:
        row = lot_map.get(p.lot_id)
        if row is None:
            raise _Stop("EVIDENCED_LOT_NOT_IN_SHADOW_SHEET")
        fields = (
            ("Account", p.account), ("Currency", p.currency),
            ("Origin Class", p.origin_class), ("Origin Asset", p.origin_asset),
            ("Status", p.status),
        )
        for key, value in fields:
            if (row.get(key) or None) != (value or None):
                raise _Stop("CASH_LOT_SHADOW_PROOF_MISMATCH")
        _equal(row.get("Native Amount Remaining"), p.remaining_native, "CASH_LOT_NATIVE")
    decision = allocate_verified_funding(trade, proven, cash)
    if decision.status != FUNDING_PREVIEW:
        return decision.reason or "FUNDING_UNVERIFIED"

    for slice_ in decision.slices:
        row = lot_map[slice_.lot_id]
        before = _value(row.get("Native Amount Remaining"), "LOT_REMAINING")
        before_thb = _value(row.get("THB Attribution Remaining"), "LOT_THB_REMAINING")
        if before <= 0 or before_thb < 0 or slice_.amount_native > before:
            raise _Stop("CASH_LOT_OVERCONSUMPTION")
        remaining = before - slice_.amount_native
        row["Native Amount Remaining"] = str(remaining)
        row["THB Attribution Remaining"] = str(before_thb * remaining / before)
        row["Status"] = "ALLOCATED" if remaining == 0 else "AVAILABLE"

        allocation_id = "CL-ALLOC-" + hashlib.sha256(
            (event.source_id + "|" + slice_.lot_id).encode("utf-8")).hexdigest()[:20].upper()
        if any(x.get("Allocation ID") == allocation_id for x in alloc):
            raise _Stop("DUPLICATE_GENERATED_ALLOCATION")
        alloc.append({
            "Allocation ID": allocation_id, "Investment Source ID": event.source_id,
            "Source Type": "BUY", "Capital Lot ID": slice_.lot_id,
            "Account": trade.account, "Asset": trade.asset,
            "Native Currency": trade.currency,
            "Native Amount Allocated": str(slice_.amount_native),
            "Native Amount Remaining Invested": str(slice_.amount_native),
            "THB Attribution": str(slice_.attributed_thb),
            "THB Attribution Remaining": str(slice_.attributed_thb),
            "Allocation Date": event.executed_at[:10],
            "Origin Class": slice_.origin_class,
            "Origin Asset": slice_.origin_asset,
            "Confidence": "HIGH" if slice_.origin_class != "LEGACY_UNKNOWN" else "UNKNOWN",
            "Notes": stamp,
        })
    return len(decision.slices)


def _build_sell(event, trade, lots, allocs, stamp):
    originals = []
    mapping = {}
    for a in allocs:
        if (a.get("Account"), a.get("Asset"), a.get("Native Currency")) != (
                trade.account, trade.asset, trade.currency):
            continue
        native = _value(a.get("Native Amount Remaining Invested"), "INVESTED_NATIVE")
        basis = _value(a.get("THB Attribution Remaining"), "INVESTED_THB")
        if native < 0 or basis < 0:
            raise _Stop("NEGATIVE_EXISTING_INVESTED_ALLOCATION")
        if native == 0 and basis == 0:
            continue
        oid = a["Allocation ID"]
        originals.append(InvestedOrigin(
            allocation_id=oid, lot_id=a["Capital Lot ID"], account=trade.account,
            asset=trade.asset, currency=trade.currency,
            origin_class=a["Origin Class"], origin_asset=a.get("Origin Asset"),
            native_remaining=native, thb_remaining=basis,
        ))
        mapping[oid] = a
    known_lots = {l["Lot ID"]: l for l in lots}
    for origin in originals:
        parent = known_lots.get(origin.lot_id)
        if parent is None:
            raise _Stop("INVESTED_SOURCE_LOT_MISSING")
        if (parent.get("Account"), parent.get("Currency"),
                parent.get("Origin Class")) != (
                origin.account, origin.currency, origin.origin_class):
            raise _Stop("INVESTED_SOURCE_LOT_LINEAGE_MISMATCH")
    result = calculate_partial_sell(trade, tuple(originals))
    created = 0
    for disposed in result.dispositions:
        allocation = mapping[disposed.allocation_id]
        allocation["Native Amount Remaining Invested"] = str(disposed.surviving_invested_native)
        allocation["THB Attribution Remaining"] = str(disposed.surviving_basis_thb)
        allocation["Notes"] = (_notes(allocation) + " | " + stamp).strip(" |")
        if disposed.returned_principal_native == 0:
            continue
        lot_id = "CL-RETURN-" + hashlib.sha256(
            (event.source_id + "|" + disposed.allocation_id).encode("utf-8")
        ).hexdigest()[:20].upper()
        if any(x.get("Lot ID") == lot_id for x in lots):
            raise _Stop("GENERATED_LOT_ID_COLLISION")
        lots.append(_new_lot(lot_id, event, trade, disposed.origin_class,
                             disposed.origin_asset, disposed.lot_id,
                             disposed.returned_principal_native,
                             disposed.returned_principal_thb, stamp, "HIGH"))
        created += 1
    if result.realized_profit_native > 0:
        profit_id = "CL-PROFIT-" + hashlib.sha256(
            event.source_id.encode("utf-8")).hexdigest()[:20].upper()
        if any(x.get("Lot ID") == profit_id for x in lots):
            raise _Stop("GENERATED_LOT_ID_COLLISION")
        lots.append(_new_lot(profit_id, event, trade, "REALIZED_PROFIT", trade.asset, None,
                             result.realized_profit_native,
                             result.realized_profit_native * trade.sell_fx_thb_per_native,
                             stamp, "VERIFIED"))
        created += 1
    if not result.dispositions:
        raise _Stop("SELL_WITH_NO_EXISTING_ALLOCATIONS")
    return created


def _new_lot(lot_id, event, trade, origin, origin_asset, parent, native, thb, stamp, confidence):
    if native < 0 or thb < 0:
        raise _Stop("NEGATIVE_RETURN_LOT")
    return {
        "Lot ID": lot_id, "Account": trade.account, "Created Date": event.executed_at[:10],
        "Currency": trade.currency, "Origin Class": origin, "Origin Asset": origin_asset,
        "Origin Transaction": event.source_id, "Parent Lot": parent,
        "Source Event ID": None, "Conversion FX Rate": None,
        "Native Amount Created": str(native), "Native Amount Remaining": str(native),
        "THB Attribution Amount": str(thb), "THB Attribution Remaining": str(thb),
        "Status": "QUARANTINED_UNRESOLVED", "Confidence": confidence,
        "Notes": stamp + " | NOT_VERIFIED_SETTLED_AVAILABLE",
    }
