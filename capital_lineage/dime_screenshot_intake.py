"""On-demand Dime image -> *posted* canonical transaction -> Phase 7 shadow preview.

Never posts Transactions, places orders, or writes Production. Image extraction and
broker evidence are separate injected ports. A receipt loaded from an authenticated
broker channel is necessary; neither an image nor a caller's "verified" flag is proof.
No Dime API credential or production-capable transport is shipped here.
"""
from dataclasses import dataclass
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
import hashlib

from .copy_only_e2e import (
    CopySheetTables, ParsedDimeTrade, COPY_PENDING, COPY_REVIEW,
    E2EStop, _instant, parse_copy_tables, prepare_copy_only_e2e,
)
from .funding_allocation import CashLot, FundingRequest, PreBuyCashEvidence
from .partial_sell import CanonicalSell
from .shadow_processor import ShadowEvent

PENDING = "SHADOW_UPDATE_PENDING"
REVIEW = "STOP_FOR_REVIEW"
CANONICAL_REQUIRED = "CANONICAL_POSTING_REQUIRED"
MAX_IMAGE_BYTES = 10 * 1024 * 1024
TOLERANCE_THB = Decimal("0.05")
TOLERANCE_NATIVE = Decimal("0.00000001")


@dataclass(frozen=True)
class ImageTradeFields:
    """Fields independently observed in image; never an accounting instruction."""
    receipt_id: str
    asset: str
    action: str
    quantity: Decimal
    price: Decimal
    currency: str
    fee: Decimal | None = None
    fee_unit: str | None = None
    account: str | None = None
    executed_at: str | None = None


@dataclass(frozen=True)
class BrokerExecution:
    """Obtained ONLY via the injected authenticated broker read channel.

    Construction of this dataclass is NOT itself evidence of authentication.
    Broker adapter authentication, account mapping and provenance are a runtime
    release gate. Do not accept it directly from an uploaded JSON/image.
    """
    receipt_id: str
    broker_account_id: str
    asset: str
    action: str
    quantity: Decimal
    price: Decimal
    currency: str
    fee: Decimal
    fee_unit: str
    executed_at: str
    fx_thb_per_native: Decimal
    net_native_cash: Decimal  # BUY: debit; SELL: credit, positive magnitude


@dataclass(frozen=True)
class BrokerFunding:
    """Broker-reconciled account activity and individually evidenced lots."""
    cash: PreBuyCashEvidence
    lots: tuple[CashLot, ...]


@dataclass(frozen=True)
class ImageIntakeResult:
    status: str
    reason: str
    source_id: str
    screenshot_sha256: str = ""
    copy_plan: object | None = None
    production_write_allowed: bool = False


class IntakeReview(ValueError):
    pass


class IntakePending(ValueError):
    pass


def _decimal(value, field, *, positive=False, allow_zero=True):
    if isinstance(value, bool):
        raise IntakeReview(field + "_INVALID")
    try:
        n = Decimal(str(value))
    except (TypeError, ValueError, InvalidOperation) as exc:
        raise IntakeReview(field + "_INVALID") from exc
    if not n.is_finite() or (positive and n <= 0) or (not allow_zero and n == 0):
        raise IntakeReview(field + "_INVALID")
    return n


def _text(value, field):
    if not isinstance(value, str) or not value.strip():
        raise IntakePending(field + "_MISSING")
    return value.strip()


def _match_number(left, right, field, tolerance=Decimal("0")):
    if abs(_decimal(left, field) - _decimal(right, field)) > tolerance:
        raise IntakeReview(field + "_MISMATCH")


def _validate_image(blob, mime):
    if not isinstance(blob, bytes) or not 8 <= len(blob) <= MAX_IMAGE_BYTES:
        raise IntakeReview("IMAGE_BYTES_INVALID_OR_TOO_LARGE")
    is_png = blob.startswith(b"\x89PNG\r\n\x1a\n")
    is_jpeg = blob.startswith(b"\xff\xd8\xff")
    if (mime == "image/png" and is_png) or (mime == "image/jpeg" and is_jpeg):
        return hashlib.sha256(blob).hexdigest()
    raise IntakeReview("IMAGE_MIME_MAGIC_MISMATCH")


def _validate_external_proof(image, receipt, account, broker_account_id):
    if not isinstance(image, ImageTradeFields):
        raise IntakePending("IMAGE_PARSER_DID_NOT_RETURN_STRUCTURED_TRADE")
    if not isinstance(receipt, BrokerExecution):
        raise IntakePending("INDEPENDENT_BROKER_EXECUTION_UNAVAILABLE")
    if receipt.receipt_id != _text(image.receipt_id, "SCREENSHOT_RECEIPT"):
        raise IntakeReview("RECEIPT_ID_MISMATCH")
    if receipt.broker_account_id != _text(broker_account_id, "BROKER_ACCOUNT_MAPPING"):
        raise IntakeReview("BROKER_ACCOUNT_ID_MISMATCH")
    if image.account is not None and image.account != account:
        raise IntakeReview("SCREENSHOT_ACCOUNT_MISMATCH")
    if image.action not in ("BUY", "SELL") or receipt.action != image.action:
        raise IntakeReview("ACTION_MISMATCH")
    for field in ("asset", "currency"):
        if getattr(image, field) != getattr(receipt, field):
            raise IntakeReview("BROKER_" + field.upper() + "_MISMATCH")
    for field in ("quantity", "price"):
        _match_number(getattr(image, field), getattr(receipt, field),
                      "BROKER_" + field.upper())
    if image.fee is not None:
        _match_number(image.fee, receipt.fee, "BROKER_FEE")
    if image.fee_unit is not None and image.fee_unit != receipt.fee_unit:
        raise IntakeReview("BROKER_FEE_UNIT_MISMATCH")
    _decimal(receipt.quantity, "BROKER_QTY", positive=True)
    _decimal(receipt.price, "BROKER_PRICE", positive=True)
    fee = _decimal(receipt.fee, "BROKER_FEE")
    if fee < 0:
        raise IntakeReview("BROKER_FEE_NEGATIVE")
    actual_cash = _decimal(receipt.net_native_cash, "BROKER_NET_CASH", positive=True)
    _decimal(receipt.fx_thb_per_native, "BROKER_FX", positive=True)
    # A quote-currency fee allows independent gross-to-net reconciliation.
    # Other fee denominations still require the broker's authoritative native
    # cash and canonical cash reconciliation, never a guessed conversion.
    if receipt.fee_unit == "Quote Currency":
        gross = _decimal(receipt.quantity, "BROKER_QTY") * _decimal(receipt.price, "BROKER_PRICE")
        expected_cash = gross + fee if receipt.action == "BUY" else gross - fee
        if expected_cash <= 0 or abs(actual_cash - expected_cash) > TOLERANCE_NATIVE:
            raise IntakeReview("BROKER_GROSS_FEE_NET_CASH_MISMATCH")
    broker_time = _instant(receipt.executed_at)
    if image.executed_at is not None:
        if broker_time != _instant(image.executed_at):
            raise IntakeReview("SCREENSHOT_BROKER_TIME_MISMATCH")
    return broker_time


def _canonical_event(row, source_id, account, receipt):
    for field, expected in (
        ("Source ID", source_id), ("Account", account),
        ("Asset", receipt.asset), ("Action", receipt.action),
        ("Currency", receipt.currency), ("Fee Unit", receipt.fee_unit),
    ):
        if row.get(field) != expected:
            raise IntakeReview("CANONICAL_" + field.upper().replace(" ", "_") + "_MISMATCH")
    for field, value in (
        ("Quantity", receipt.quantity), ("Price", receipt.price),
        ("Fee", receipt.fee), ("FX Rate", receipt.fx_thb_per_native),
    ):
        _match_number(row.get(field), value, "CANONICAL_" + field.upper().replace(" ", "_"),
                      Decimal("0.00000001") if field == "FX Rate" else Decimal("0"))
    fx = _decimal(row["FX Rate"], "FX", positive=True)
    _match_number(abs(_decimal(row.get("Net Cash Flow THB"), "CANONICAL_NET_CASH")),
                  _decimal(receipt.net_native_cash, "BROKER_NATIVE") * fx,
                  "BROKER_CANONICAL_NET_CASH", TOLERANCE_THB)
    moment = receipt.executed_at
    if receipt.action == "BUY":
        basis = _decimal(row.get("Cost Basis Change THB"), "BUY_BASIS", positive=True)
        # Existing Phase 3 uses exact native requirement * FX = canonical basis.
        _match_number(basis, receipt.net_native_cash * fx,
                      "BUY_BASIS_NATIVE_FX", TOLERANCE_THB)
        trade = FundingRequest(
            source_id, account, receipt.asset, receipt.currency,
            _decimal(receipt.net_native_cash, "BUY_NATIVE", positive=True),
            basis, fx, moment,
        )
        return ShadowEvent(source_id, moment, receipt.receipt_id, buy=trade)
    disposed = -_decimal(row.get("Cost Basis Change THB"), "SELL_DISPOSED_BASIS")
    pnl = _decimal(row.get("Realized P&L THB"), "SELL_PNL")
    net = _decimal(row.get("Net Cash Flow THB"), "SELL_NET", positive=True)
    running_qty = _decimal(row.get("Running Qty"), "SELL_RUNNING_QTY")
    running_basis = _decimal(row.get("Running Cost Basis THB"), "SELL_RUNNING_BASIS")
    qty = _decimal(row.get("Quantity"), "SELL_QTY", positive=True)
    if disposed <= 0 or running_qty < 0 or running_basis < 0:
        raise IntakeReview("SELL_CANONICAL_BASIS_OR_QUANTITY_INVALID")
    trade = CanonicalSell(
        source_id=source_id, account=account, asset=receipt.asset,
        currency=receipt.currency, quantity_before=running_qty + qty,
        sell_quantity=qty, basis_before_thb=running_basis + disposed,
        disposed_basis_thb=disposed,
        net_proceeds_native=_decimal(receipt.net_native_cash, "SELL_NATIVE", positive=True),
        net_cash_flow_thb=net, realized_pnl_thb=pnl,
        sell_fx_thb_per_native=fx,
    )
    return ShadowEvent(source_id, moment, receipt.receipt_id, sell=trade)


def prepare_dime_image_copy_preview(
    tables: CopySheetTables,
    image_bytes: bytes,
    image_mime: str,
    *,
    source_id: str,
    account: str,
    broker_account_id: str,
    image_reader=None,
    trusted_broker=None,
) -> ImageIntakeResult:
    """Gate an actual PNG/JPEG payload against a POSTED canonical trade.

    image_reader.parse(image_bytes, mime) -> ImageTradeFields
    trusted_broker.read_execution(receipt_id) -> BrokerExecution
    trusted_broker.read_buy_funding(receipt_id) -> BrokerFunding

    These are INJECTED, NOT SHIPPED authentication/provider adapters. An image
    decoder may use OCR/vision, but never a user-provided "verified" flag.
    No Sheets write, canonical posting, order, or Production activation.
    """
    source = source_id if isinstance(source_id, str) else ""
    screenshot_id = ""
    try:
        screenshot_id = _validate_image(image_bytes, image_mime)
        _text(source_id, "CANONICAL_SOURCE_ID")
        _text(account, "PORTFOLIO_ACCOUNT")
        _text(broker_account_id, "BROKER_ACCOUNT_MAPPING")
        if image_reader is None or not callable(getattr(image_reader, "parse", None)):
            raise IntakePending("IMAGE_READER_NOT_CONFIGURED")
        if trusted_broker is None or not callable(getattr(trusted_broker, "read_execution", None)):
            raise IntakePending("AUTHENTICATED_BROKER_READER_NOT_CONFIGURED")
        image = image_reader.parse(image_bytes, image_mime)
        if not isinstance(image, ImageTradeFields):
            raise IntakePending("IMAGE_TRADE_FIELDS_MISSING")
        receipt_id = _text(image.receipt_id, "SCREENSHOT_RECEIPT")
        # The broker lookup is keyed ONLY by the image's receipt identity; it
        # must be obtained independently, not reconstructed from image fields.
        receipt = trusted_broker.read_execution(receipt_id)
        _validate_external_proof(image, receipt, account, broker_account_id)
        state = parse_copy_tables(tables)
        matches = [x for x in state.transactions if x.get("Source ID") == source_id]
        if not matches:
            return ImageIntakeResult(CANONICAL_REQUIRED, "EXISTING_CANONICAL_WORKFLOW_MUST_POST_AND_VERIFY_FIRST",
                                     source, screenshot_id)
        if len(matches) != 1:
            raise IntakeReview("DUPLICATE_CANONICAL_SOURCE_ID")
        event = _canonical_event(matches[0], source_id, account, receipt)
        parsed = ParsedDimeTrade(
            source_id, screenshot_id, receipt.receipt_id, account, image.asset,
            image.action, receipt.executed_at, image.quantity, image.currency,
            image.price, image.fee, image.fee_unit,
        )
        cash, lots = None, ()
        if receipt.action == "BUY":
            if not callable(getattr(trusted_broker, "read_buy_funding", None)):
                raise IntakePending("INDEPENDENT_BROKER_CASH_SOURCE_NOT_CONFIGURED")
            funding = trusted_broker.read_buy_funding(receipt_id)
            if not isinstance(funding, BrokerFunding):
                raise IntakePending("INDEPENDENT_CASH_ACTIVITY_CHAIN_MISSING")
            if not isinstance(funding.cash, PreBuyCashEvidence) or not isinstance(funding.lots, tuple):
                raise IntakePending("BROKER_CASH_EVIDENCE_INCOMPLETE")
            if funding.cash.verified is not True or not funding.cash.evidence_id:
                raise IntakePending("BROKER_CASH_RECEIPT_UNVERIFIED")
            if any(not isinstance(lot, CashLot) or not lot.source_evidence_id
                   for lot in funding.lots):
                raise IntakePending("BROKER_CASH_LOT_PROVENANCE_MISSING")
            cash, lots = funding.cash, funding.lots
        # Phase 7 independently matches the screenshot, canonical ledger,
        # exact execution receipt and the Phase 3 funding chain.
        plan = prepare_copy_only_e2e(
            tables, event, parsed,
            receipt_verifier=lambda s, e: (
                s.execution_receipt_id == receipt.receipt_id
                and e.execution_evidence_id == receipt.receipt_id
                and s.screenshot_id == screenshot_id
            ),
            proven_cash_lots=lots, broker_cash=cash,
        )
        return ImageIntakeResult(plan.status, plan.reason, source, screenshot_id,
                                 plan if plan.status not in (COPY_PENDING, COPY_REVIEW) else None)
    except IntakePending as exc:
        return ImageIntakeResult(PENDING, str(exc), source, screenshot_id)
    except (IntakeReview, E2EStop) as exc:
        return ImageIntakeResult(REVIEW, str(exc), source, screenshot_id)
    except Exception as exc:
        # Do not leak broker/image data or allow a partial proof to be written.
        return ImageIntakeResult(REVIEW, "INTAKE_UNEXPECTED_FAILURE:" + type(exc).__name__,
                                 source, screenshot_id)
