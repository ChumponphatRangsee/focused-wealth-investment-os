"""Pure Phase 2 proportional SELL calculation; never creates spendable cash.

All THB numbers come from the canonical Transactions/holdings ledger, not a
broker's reported profit. Native proceeds are net of fees. Input allocations
are the *pre-SELL* remaining invested lineage for a single account/asset/currency.
No sheet access, persistence, allocation policy, trades or automation live here.
"""

from dataclasses import dataclass
from decimal import Decimal, InvalidOperation, localcontext

THB_TOLERANCE = Decimal("0.05")
NATIVE_TOLERANCE = Decimal("0.00001")
ORIGINS = frozenset(("FRESH_CAPITAL", "REALIZED_PROFIT", "INCOME", "LEGACY_UNKNOWN"))


class LineageCalculationError(ValueError):
    """Unreconciled or unsafe Shadow input: stop without emitting cash lots."""


def _money(value, label):
    if isinstance(value, bool):
        raise LineageCalculationError(f"{label}: boolean is not an amount")
    try:
        amount = Decimal(str(value))
    except (InvalidOperation, TypeError, ValueError) as exc:
        raise LineageCalculationError(f"{label}: invalid decimal") from exc
    if not amount.is_finite():
        raise LineageCalculationError(f"{label}: non-finite decimal")
    return amount


def _close(actual, expected, tolerance, label):
    if abs(actual - expected) > tolerance:
        raise LineageCalculationError(f"{label}: does not reconcile")


@dataclass(frozen=True)
class InvestedOrigin:
    allocation_id: str
    lot_id: str
    account: str
    asset: str
    currency: str
    origin_class: str
    origin_asset: str | None
    native_remaining: Decimal
    thb_remaining: Decimal


@dataclass(frozen=True)
class CanonicalSell:
    source_id: str
    account: str
    asset: str
    currency: str
    quantity_before: Decimal
    sell_quantity: Decimal
    basis_before_thb: Decimal
    disposed_basis_thb: Decimal
    net_proceeds_native: Decimal
    net_cash_flow_thb: Decimal
    realized_pnl_thb: Decimal
    sell_fx_thb_per_native: Decimal
    # Supply these only when the fee is explicitly denominated in native cash.
    gross_proceeds_native: Decimal | None = None
    fee_native: Decimal | None = None


@dataclass(frozen=True)
class OriginDisposition:
    allocation_id: str
    lot_id: str
    origin_class: str
    origin_asset: str | None
    disposed_invested_native: Decimal
    disposed_basis_thb: Decimal
    surviving_invested_native: Decimal
    surviving_basis_thb: Decimal
    returned_principal_native: Decimal
    returned_principal_thb: Decimal


@dataclass(frozen=True)
class SellPreview:
    source_id: str
    account: str
    asset: str
    currency: str
    quantity_remaining: Decimal
    basis_remaining_thb: Decimal
    net_proceeds_native: Decimal
    returned_principal_native: Decimal
    realized_profit_native: Decimal
    realized_profit_origin_asset: str | None
    realized_loss_thb: Decimal
    dispositions: tuple[OriginDisposition, ...]
    status: str = "SHADOW_PREVIEW_ONLY"


def calculate_partial_sell(sell: CanonicalSell, origins: tuple[InvestedOrigin, ...]) -> SellPreview:
    """Preview proportional disposal and net proceeds without modifying any ledger.

    Allocation basis weight determines the origin of returned principal; every
    surviving allocation is reduced by the same disposed-basis fraction. Native
    returned principal/profit are translated at the *SELL* FX from authoritative
    THB basis and realized P&L. This handles FX gains/losses without inventing
    native cash; on a loss, actual net proceeds haircut origins proportionally.
    Returned amounts are NOT verified available cash, only shadow attribution.
    """
    with localcontext() as ctx:
        ctx.prec = 36
        numeric_fields = (
            "quantity_before", "sell_quantity", "basis_before_thb", "disposed_basis_thb",
            "net_proceeds_native", "net_cash_flow_thb", "realized_pnl_thb",
            "sell_fx_thb_per_native",
        )
        numbers = {k: _money(getattr(sell, k), k) for k in numeric_fields}
        before = numbers["quantity_before"]
        sold = numbers["sell_quantity"]
        basis = numbers["basis_before_thb"]
        disposed = numbers["disposed_basis_thb"]
        fx = numbers["sell_fx_thb_per_native"]
        native = numbers["net_proceeds_native"]
        net_thb = numbers["net_cash_flow_thb"]
        pnl = numbers["realized_pnl_thb"]
        if not all((sell.source_id, sell.account, sell.asset, sell.currency)):
            raise LineageCalculationError("SELL identity/account/asset/currency required")
        if before <= 0 or sold <= 0 or sold > before or basis <= 0 or fx <= 0:
            raise LineageCalculationError("Invalid pre-SELL quantity/basis, sold quantity or FX")
        if not (0 < disposed <= basis) or native < 0 or net_thb < 0:
            raise LineageCalculationError("Invalid disposal basis or net proceeds")
        _close(disposed, basis * sold / before, THB_TOLERANCE, "weighted-average disposal")
        _close(native * fx, net_thb, THB_TOLERANCE, "native proceeds/THB FX")
        _close(net_thb - disposed, pnl, THB_TOLERANCE, "canonical realized P&L")

        if (sell.gross_proceeds_native is None) != (sell.fee_native is None):
            raise LineageCalculationError("Gross proceeds and native fee must be supplied together")
        if sell.gross_proceeds_native is not None:
            gross = _money(sell.gross_proceeds_native, "gross_proceeds_native")
            fee = _money(sell.fee_native, "fee_native")
            if gross < 0 or fee < 0 or fee > gross:
                raise LineageCalculationError("Invalid native gross/fee")
            _close(gross - fee, native, NATIVE_TOLERANCE, "fee-adjusted net proceeds")

        if not origins:
            raise LineageCalculationError("No evidenced invested origins")
        ordered = sorted(origins, key=lambda o: o.allocation_id)
        if len({o.allocation_id for o in ordered}) != len(ordered):
            raise LineageCalculationError("Duplicate allocation ID")
        origin_amounts = []
        for origin in ordered:
            if not origin.allocation_id or not origin.lot_id:
                raise LineageCalculationError("Missing allocation/lot identity")
            if (origin.account, origin.asset, origin.currency) != (sell.account, sell.asset, sell.currency):
                raise LineageCalculationError("Cross-account, asset or native-currency contamination")
            if origin.origin_class not in ORIGINS:
                raise LineageCalculationError("Unsupported origin class")
            source_native = _money(origin.native_remaining, "origin.native_remaining")
            source_thb = _money(origin.thb_remaining, "origin.thb_remaining")
            if source_native < 0 or source_thb < 0:
                raise LineageCalculationError("Negative invested origin balance")
            origin_amounts.append((origin, source_native, source_thb))
        origin_total_thb = sum((t for _, _, t in origin_amounts), Decimal(0))
        _close(origin_total_thb, basis, THB_TOLERANCE, "pre-SELL invested origin basis")
        if disposed > origin_total_thb:
            raise LineageCalculationError("Disposed basis overdraws invested origins")

        # Native cash may be different from invested native due to buy/sell FX.
        # Ledger THB attribution takes precedence over a naive native gain.
        reconciled_pnl_thb = net_thb - disposed
        profit_thb = max(reconciled_pnl_thb, Decimal(0))
        principal_thb = net_thb - profit_thb
        if principal_thb < 0:
            raise LineageCalculationError("Profit exceeds net proceeds")
        principal_native = principal_thb / fx
        profit_native = profit_thb / fx
        _close(principal_native + profit_native, native, NATIVE_TOLERANCE,
               "returned principal + realized profit native conservation")

        removed_basis_running = Decimal(0)
        returned_running = Decimal(0)
        dispositions = []
        for i, (origin, invested_native, invested_thb) in enumerate(origin_amounts):
            last = i == len(origin_amounts) - 1
            removed_basis = (disposed - removed_basis_running if last else
                             disposed * invested_thb / origin_total_thb)
            removed_basis_running += removed_basis
            remaining_basis = invested_thb - removed_basis
            if remaining_basis < 0:
                raise LineageCalculationError("Disposition overdraws invested basis")
            removed_native = invested_native * (disposed / basis)
            remaining_native = invested_native - removed_native
            returned = (principal_native - returned_running if last else
                        principal_native * removed_basis / disposed)
            returned_running += returned
            if returned < -NATIVE_TOLERANCE or remaining_native < -NATIVE_TOLERANCE:
                raise LineageCalculationError("Negative principal/native exposure")
            dispositions.append(OriginDisposition(
                allocation_id=origin.allocation_id, lot_id=origin.lot_id,
                origin_class=origin.origin_class, origin_asset=origin.origin_asset,
                disposed_invested_native=removed_native, disposed_basis_thb=removed_basis,
                surviving_invested_native=remaining_native, surviving_basis_thb=remaining_basis,
                returned_principal_native=returned,
                returned_principal_thb=returned * fx,
            ))

        _close(sum((x.disposed_basis_thb for x in dispositions), Decimal(0)),
               disposed, THB_TOLERANCE, "disposed lineage basis")
        _close(sum((x.returned_principal_native for x in dispositions), Decimal(0)),
               principal_native, NATIVE_TOLERANCE, "returned principal")
        _close(sum((x.surviving_basis_thb for x in dispositions), Decimal(0)),
               basis - disposed, THB_TOLERANCE, "remaining invested basis")
        return SellPreview(
            source_id=sell.source_id, account=sell.account, asset=sell.asset,
            currency=sell.currency, quantity_remaining=before - sold,
            basis_remaining_thb=basis - disposed, net_proceeds_native=native,
            returned_principal_native=principal_native, realized_profit_native=profit_native,
            realized_profit_origin_asset=sell.asset if profit_native > 0 else None,
            realized_loss_thb=max(-reconciled_pnl_thb, Decimal(0)), dispositions=tuple(dispositions),
        )
