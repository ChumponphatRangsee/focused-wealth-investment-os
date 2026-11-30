"""Phase 3: evidence-first funding attribution, pure preview only.

This module must NOT infer spendable cash from a SELL, BUY, Performance daily
flow, or a capital lot's numeric balance. The caller must first independently
verify an account/currency-specific pre-BUY cash position, a complete activity
chain through the BUY, and available lot provenance. The module validates the
supplied receipts but cannot authenticate broker/FX evidence itself.
No Sheets, database, broker, trading or persistence adapters are provided.
"""

from dataclasses import dataclass
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation, localcontext

ORIGIN_CLASSES = frozenset(("FRESH_CAPITAL", "REALIZED_PROFIT", "INCOME", "LEGACY_UNKNOWN"))
SOURCE_KINDS = frozenset((
    "BROKER_CONFIRMED_DEPOSIT",
    "BROKER_SETTLED_SALE",
    "BROKER_CONFIRMED_INCOME",
    "BROKER_VERIFIED_LEGACY_BALANCE",
))
THB_TOLERANCE = Decimal("0.05")
NATIVE_TOLERANCE = Decimal("0.00001")
SUCCESS = "SHADOW_PREVIEW_ONLY"
PENDING = "SHADOW_UPDATE_PENDING"


class FundingEvidenceError(ValueError):
    """Missing or inconsistent evidence; never return partial funding."""


@dataclass(frozen=True)
class CashLot:
    lot_id: str
    account: str
    currency: str
    origin_class: str
    origin_asset: str | None
    remaining_native: Decimal
    status: str
    available_at: str  # exact offset-aware timestamp, not a date-only cell
    source_kind: str
    source_evidence_id: str
    # For a converted source, require a independently verified conversion receipt.
    converted_from_currency: str | None = None
    conversion_receipt_id: str | None = None


@dataclass(frozen=True)
class PreBuyCashEvidence:
    account: str
    currency: str
    available_native: Decimal
    observed_at: str
    reconciled_through: str
    evidence_id: str
    verified: bool
    # available_native must already net all known intervening cash movements
    # through the BUY and be independently matched to the broker account.


@dataclass(frozen=True)
class ExplicitFundingLink:
    lot_id: str
    amount_native: Decimal
    evidence_id: str


@dataclass(frozen=True)
class FundingRequest:
    source_id: str
    account: str
    asset: str
    currency: str
    required_native: Decimal  # BUY's net native cash requirement, including fees
    cost_basis_thb: Decimal  # canonical BUY Cost Basis Change
    fx_thb_per_native: Decimal
    executed_at: str  # verified exact timestamp with timezone
    explicit_links: tuple[ExplicitFundingLink, ...] = ()


@dataclass(frozen=True)
class FundingSlice:
    lot_id: str
    origin_class: str
    origin_asset: str | None
    amount_native: Decimal
    attributed_thb: Decimal


@dataclass(frozen=True)
class FundingDecision:
    status: str
    source_id: str
    reason: str | None = None
    slices: tuple[FundingSlice, ...] = ()
    # These numbers are NOT available cash until an independent Phase 4 write,
    # readback, and fresh broker/source evidence reconciliation.
    remaining_lots: tuple[tuple[str, Decimal], ...] = ()
    total_native: Decimal = Decimal("0")
    total_thb: Decimal = Decimal("0")


def _amount(value: object, name: str) -> Decimal:
    if isinstance(value, bool):
        raise FundingEvidenceError(f"{name}_INVALID")
    try:
        out = Decimal(str(value))
    except (ValueError, TypeError, InvalidOperation) as exc:
        raise FundingEvidenceError(f"{name}_INVALID") from exc
    if not out.is_finite():
        raise FundingEvidenceError(f"{name}_INVALID")
    return out


def _instant(value: str, name: str) -> datetime:
    if not isinstance(value, str) or "T" not in value:
        raise FundingEvidenceError(f"{name}_EXACT_TIMESTAMP_REQUIRED")
    try:
        timestamp = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError as exc:
        raise FundingEvidenceError(f"{name}_INVALID_TIMESTAMP") from exc
    if timestamp.tzinfo is None or timestamp.utcoffset() is None:
        raise FundingEvidenceError(f"{name}_TIMEZONE_REQUIRED")
    return timestamp.astimezone(timezone.utc)


def _required_text(value: str | None, name: str) -> None:
    if not isinstance(value, str) or not value.strip():
        raise FundingEvidenceError(f"{name}_MISSING")


def _pending(source_id: str, reason: str) -> FundingDecision:
    return FundingDecision(status=PENDING, source_id=source_id, reason=reason)


def allocate_verified_funding(
    request: FundingRequest,
    lots: tuple[CashLot, ...],
    cash: PreBuyCashEvidence | None,
) -> FundingDecision:
    """Build a deterministic all-or-nothing Shadow BUY attribution preview.

    Exact verified links take priority, then eligible independently evidenced
    lots are consumed FIFO by UTC availability time, tie-broken by lot ID.
    The result is pure: repeat calls produce identical output, but Phase 4
    must enforce persisted Source-ID idempotency and recheck fresh balances.
    """
    try:
        with localcontext() as ctx:
            ctx.prec = 36
            return _allocate(request, lots, cash)
    except FundingEvidenceError as exc:
        return _pending(request.source_id, str(exc))


def _allocate(
    request: FundingRequest,
    lots: tuple[CashLot, ...],
    cash: PreBuyCashEvidence | None,
) -> FundingDecision:
    for key in ("source_id", "account", "asset", "currency"):
        _required_text(getattr(request, key), key.upper())
    need = _amount(request.required_native, "REQUIRED_NATIVE")
    cost = _amount(request.cost_basis_thb, "COST_BASIS_THB")
    fx = _amount(request.fx_thb_per_native, "BUY_FX")
    if need <= 0 or cost <= 0 or fx <= 0:
        raise FundingEvidenceError("BUY_VALUES_NONPOSITIVE")
    if abs(need * fx - cost) > THB_TOLERANCE:
        raise FundingEvidenceError("BUY_LEDGER_FX_MISMATCH")
    buy_at = _instant(request.executed_at, "BUY")

    if (cash is None or cash.verified is not True
            or not isinstance(cash.evidence_id, str) or not cash.evidence_id.strip()):
        raise FundingEvidenceError("VERIFIED_CASH_EVIDENCE_MISSING")
    if (cash.account, cash.currency) != (request.account, request.currency):
        raise FundingEvidenceError("CASH_ACCOUNT_CURRENCY_MISMATCH")
    available = _amount(cash.available_native, "VERIFIED_CASH_AVAILABLE")
    if available < 0:
        raise FundingEvidenceError("NEGATIVE_VERIFIED_CASH")
    observed = _instant(cash.observed_at, "CASH_OBSERVED")
    reconciled = _instant(cash.reconciled_through, "CASH_RECONCILED")
    if observed > buy_at or reconciled < buy_at or reconciled < observed:
        raise FundingEvidenceError("CASH_ACTIVITY_ORDER_UNVERIFIED")
    if available < need:
        raise FundingEvidenceError("VERIFIED_CASH_INSUFFICIENT")

    all_lot_ids = [lot.lot_id for lot in lots]
    if any(not x for x in all_lot_ids) or len(all_lot_ids) != len(set(all_lot_ids)):
        raise FundingEvidenceError("DUPLICATE_OR_MISSING_LOT_ID")
    eligible: list[tuple[datetime, CashLot, Decimal]] = []
    for lot in lots:
        balance = _amount(lot.remaining_native, "LOT_NATIVE_REMAINING")
        if balance < 0:
            raise FundingEvidenceError("NEGATIVE_LOT_BALANCE")
        # Other accounts/currencies and invested/quarantined lots cannot fund
        # the request; an explicit link to one will be rejected below.
        if (lot.account, lot.currency) != (request.account, request.currency):
            continue
        if lot.status != "AVAILABLE" or balance == 0:
            continue
        if lot.origin_class not in ORIGIN_CLASSES:
            raise FundingEvidenceError("ORIGIN_CLASS_INVALID")
        if lot.source_kind not in SOURCE_KINDS:
            raise FundingEvidenceError("SOURCE_EVIDENCE_KIND_INVALID")
        if lot.source_kind == "BROKER_CONFIRMED_DEPOSIT" and lot.origin_class != "FRESH_CAPITAL":
            raise FundingEvidenceError("SOURCE_ORIGIN_CONFLICT")
        if lot.source_kind == "BROKER_CONFIRMED_INCOME" and lot.origin_class != "INCOME":
            raise FundingEvidenceError("SOURCE_ORIGIN_CONFLICT")
        if (lot.source_kind == "BROKER_VERIFIED_LEGACY_BALANCE"
                and lot.origin_class != "LEGACY_UNKNOWN"):
            raise FundingEvidenceError("SOURCE_ORIGIN_CONFLICT")
        _required_text(lot.source_evidence_id, "SOURCE_EVIDENCE")
        if bool(lot.converted_from_currency) != bool(lot.conversion_receipt_id):
            raise FundingEvidenceError("CONVERSION_PROOF_MISSING")
        if lot.converted_from_currency is not None:
            if lot.converted_from_currency == lot.currency:
                raise FundingEvidenceError("CONVERSION_PAIR_INVALID")
            _required_text(lot.conversion_receipt_id, "CONVERSION_RECEIPT")
        born = _instant(lot.available_at, "LOT_AVAILABLE")
        if born > observed or born > buy_at:
            raise FundingEvidenceError("LOT_AVAILABILITY_ORDER_UNVERIFIED")
        eligible.append((born, lot, balance))

    eligible.sort(key=lambda x: (x[0], x[1].lot_id))
    by_id = {lot.lot_id: (lot, balance) for _, lot, balance in eligible}
    link_ids = [link.lot_id for link in request.explicit_links]
    if len(link_ids) != len(set(link_ids)):
        raise FundingEvidenceError("DUPLICATE_EXPLICIT_LINK")
    if any(not x for x in link_ids):
        raise FundingEvidenceError("EXPLICIT_LINK_ID_MISSING")
    # Preserve explicit-link priority, but sort evidence IDs for deterministic
    # output independent of caller input order.
    links = sorted(request.explicit_links, key=lambda x: (x.evidence_id, x.lot_id))
    remaining = {lot.lot_id: bal for _, lot, bal in eligible}
    amounts: dict[str, Decimal] = {}
    left = need
    for link in links:
        _required_text(link.evidence_id, "EXPLICIT_LINK_EVIDENCE")
        if link.lot_id not in by_id:
            raise FundingEvidenceError("EXPLICIT_LINK_NOT_VERIFIED_AVAILABLE")
        amount = _amount(link.amount_native, "EXPLICIT_LINK_AMOUNT")
        if amount <= 0 or amount > left:
            raise FundingEvidenceError("EXPLICIT_LINK_AMOUNT_INVALID")
        if amount > remaining[link.lot_id]:
            raise FundingEvidenceError("EXPLICIT_LINK_EXCEEDS_LOT")
        amounts[link.lot_id] = amounts.get(link.lot_id, Decimal(0)) + amount
        remaining[link.lot_id] -= amount
        left -= amount

    for _, lot, _ in eligible:
        if left == 0:
            break
        take = min(left, remaining[lot.lot_id])
        if take > 0:
            amounts[lot.lot_id] = amounts.get(lot.lot_id, Decimal(0)) + take
            remaining[lot.lot_id] -= take
            left -= take
    if left > 0:
        raise FundingEvidenceError("EVIDENCED_LOTS_INSUFFICIENT")
    if any(x < 0 for x in remaining.values()):
        raise FundingEvidenceError("LOT_OVERCONSUMED")
    if sum(amounts.values(), Decimal(0)) != need:
        raise FundingEvidenceError("NATIVE_CONSERVATION_FAILED")

    # Output order: independently evidenced links first, then UTC FIFO.
    linked_order = [link.lot_id for link in links]
    final_order = linked_order + [
        lot.lot_id for _, lot, _ in eligible if lot.lot_id not in linked_order
    ]
    final_order = [lot_id for lot_id in final_order if amounts.get(lot_id, 0) > 0]
    slices: list[FundingSlice] = []
    attributed = Decimal(0)
    for i, lot_id in enumerate(final_order):
        lot = by_id[lot_id][0]
        native = amounts[lot_id]
        thb = cost - attributed if i == len(final_order) - 1 else cost * native / need
        attributed += thb
        slices.append(FundingSlice(
            lot_id=lot_id, origin_class=lot.origin_class,
            origin_asset=lot.origin_asset, amount_native=native, attributed_thb=thb,
        ))
    if sum((x.attributed_thb for x in slices), Decimal(0)) != cost:
        raise FundingEvidenceError("THB_ATTRIBUTION_FAILED")
    return FundingDecision(
        status=SUCCESS,
        source_id=request.source_id,
        slices=tuple(slices),
        remaining_lots=tuple(sorted(remaining.items())),
        total_native=need,
        total_thb=cost,
    )
