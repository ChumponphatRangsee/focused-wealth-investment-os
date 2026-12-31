"""COPY-only post-canonical transaction USD reporting planner. No write API.

Inputs are evaluated Transactions A4:Z204 rows, including the exact header.
The caller must obtain the timestamp from supported execution evidence and
supply an independently authenticated/read-only FX lookup port. This module
cannot authenticate either source. It never posts trades, changes native FX,
allocates funding, or authorizes production writes.
"""
from dataclasses import dataclass, replace
from datetime import datetime, timedelta
from decimal import Decimal, InvalidOperation
from zoneinfo import ZoneInfo
from uuid import UUID

from capital_lineage.copy_only_e2e import TRANSACTION_HEADERS, CopySheetTables, _date

COPY_ID = "12swnGpGEeGjU7lhoBaDqY9ZRiNoUH8Kg_3iH7ZNz59g"
PROD_ID = "1MUZD_nevvmH3yx972Ep6o8pCRmsdd_IgzSzjD6TPCjw"
EXTRA = ("Historical USDTHB", "Normalized Price USD", "FX Provenance", "FX Status")
BANGKOK = ZoneInfo("Asia/Bangkok")
TOL = Decimal("0.05")


@dataclass(frozen=True)
class Preview:
    status: str
    reason: str
    row: int | None = None
    price_usd: Decimal | None = None
    # Column W and Y only; expected preimage must be empty, and caller must
    # re-read the exact row and verify formulas/readback before any COPY write.
    inputs: tuple = ()
    production_write_allowed: bool = False


def number(value):
    if isinstance(value, bool):
        raise ValueError("BOOLEAN_NUMBER")
    v = Decimal(str(value))
    if not v.is_finite():
        raise ValueError("NONFINITE_NUMBER")
    return v


def instant(value):
    if not isinstance(value, str) or "T" not in value:
        raise ValueError("EXACT_TIMESTAMP_REQUIRED")
    d = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if d.utcoffset() is None:
        raise ValueError("TIMEZONE_REQUIRED")
    return d


def split_rows(matrix):
    """Explicit A:V projection for unchanged legacy shadow schema."""
    if not matrix or tuple(matrix[0]) != TRANSACTION_HEADERS + EXTRA:
        raise ValueError("EXTENDED_SCHEMA_MISMATCH")
    if len(matrix) > 201:
        raise ValueError("OUTSIDE_SUPPORTED_ROWS")
    canonical = [TRANSACTION_HEADERS]
    seen = set()
    end = False
    records = {}
    for index, raw in enumerate(matrix[1:], 5):
        if len(raw) > 26:
            raise ValueError("ROW_TOO_WIDE")
        row = tuple(raw) + (None,) * (26 - len(raw))
        if all(v is None or v == "" for v in row[:22]):
            end = True
            if any(v is not None and v != "" for v in row[22:]):
                raise ValueError("ORPHAN_REPORTING_DATA")
            continue
        if end:
            raise ValueError("INTERIOR_BLANK_ROW")
        source = row[0]
        if not isinstance(source, str) or not source.strip() or source in seen:
            raise ValueError("DUPLICATE_OR_MISSING_SOURCE_ID")
        seen.add(source)
        canonical.append(row[:22])
        records[source] = (index, row)
    return tuple(canonical), records


def prepare_normalization(*, spreadsheet_id, workbook_title, matrix, source_id,
                          executed_at=None, timestamp_evidence=None, fx_lookup=None):
    """Return a COPY-only immutable plan after the canonical trade is posted.

    fx_lookup(timestamp) returns the read-only SQL resolver record; an exception
    is a review stop. Missing reporting FX never changes canonical accounting.
    """
    try:
        if spreadsheet_id != COPY_ID or not workbook_title.startswith("Capital Lineage COPY-ONLY"):
            raise ValueError("COPY_IDENTITY_REQUIRED")
        _, records = split_rows(matrix)
        if source_id not in records:
            return Preview("CANONICAL_POSTING_REQUIRED", "SOURCE_ID_NOT_POSTED")
        index, r = records[source_id]
        if r[20] != "OK" or r[5] not in ("BUY", "SELL"):
            raise ValueError("CANONICAL_CHECK_OR_ACTION_INVALID")
        qty, price, fee, fx, gross, cash = map(number, (r[6], r[7], r[8], r[11], r[13], r[14]))
        currency = r[10]
        if qty <= 0 or price <= 0 or fee < 0 or fx <= 0 or gross <= 0:
            raise ValueError("INVALID_ACCOUNTING_INPUT")
        if currency not in ("USD", "THB", "USDT") or (currency == "THB" and fx != 1):
            raise ValueError("INVALID_CURRENCY_OR_FX")
        if r[9] not in ("Quote Currency", "Asset Units"):
            raise ValueError("FEE_UNIT_UNSUPPORTED")
        if abs(gross - qty * price * fx) > TOL:
            raise ValueError("GROSS_RECONCILIATION_FAILED")
        quote_fee = fee * fx if r[9] == "Quote Currency" else Decimal(0)
        expected_cash = -gross - quote_fee if r[5] == "BUY" else gross - quote_fee
        if abs(cash - expected_cash) > TOL:
            raise ValueError("CASH_RECONCILIATION_FAILED")
        empty_w = r[22] is None or r[22] == ""
        empty_y = r[24] is None or r[24] == ""
        if empty_w != empty_y:
            raise ValueError("PARTIAL_FX_INPUT")
        if currency == "USD":
            if not empty_w:
                raise ValueError("UNEXPECTED_USD_REFERENCE")
            return Preview("USD_NATIVE", "NO_REPORTING_CONVERSION", index, price)
        if not executed_at or not isinstance(timestamp_evidence, str) or not timestamp_evidence.strip() or fx_lookup is None:
            return Preview("FX_PENDING", "EXECUTION_TIME_OR_REFERENCE_PORT_MISSING", index)
        try:
            moment = instant(executed_at)
        except ValueError:
            return Preview("FX_PENDING", "EXACT_EXECUTION_TIME_REQUIRED", index)
        day = moment.astimezone(BANGKOK).date()
        if day.isoformat() != _date(r[1]):
            raise ValueError("EXECUTION_DATE_MISMATCH")
        result = fx_lookup(moment.isoformat())
        if result.get("status") == "FX_PENDING" and result.get("candidate_count") == 0:
            return Preview("FX_PENDING", "NO_ELIGIBLE_REFERENCE", index)
        if result.get("status") != "FX_REFERENCE_READY" or result.get("candidate_count") != 1:
            raise ValueError("FX_AMBIGUOUS_OR_INVALID")
        rate = number(result["usdthb"])
        reference_date = datetime.strptime(result["reference_date"], "%Y-%m-%d").date()
        observed = instant(result["observed_at"].replace(" ", "T"))
        ingested = instant(result["ingested_at"].replace(" ", "T"))
        if rate <= 0 or result["provider"] != "FRANKFURTER_FX" or observed > moment or ingested > moment or not day - timedelta(days=7) <= reference_date <= day:
            raise ValueError("FX_PROVENANCE_OR_TIME_INVALID")
        if instant(result["execution_at"].replace(" ", "T")) != moment:
            raise ValueError("FX_QUERY_EXECUTION_MISMATCH")
        oid = str(UUID(result["observation_id"]))
        proof = ("FWIOS FRANKFURTER_FX | session " + reference_date.isoformat()
                 + " | observed " + observed.isoformat()
                 + " | observation " + oid + " | prior/as-of reference; not broker FX")
        normalized = price * fx / rate
        if not empty_w:
            if number(r[22]) == rate and r[24] == proof and number(r[23]).quantize(Decimal("0.0001")) == normalized.quantize(Decimal("0.0001")) and r[25] == ("FX_REFERENCE_READY" if currency == "THB" else "FX_REFERENCE_LEDGER_RATE"):
                return Preview("DUPLICATE_NOOP", "FROZEN_REFERENCE_MATCHES", index, normalized)
            raise ValueError("FROZEN_REFERENCE_CONFLICT")
        return Preview("COPY_REPORTING_READY", "REFERENCE_ONLY", index, normalized,
                       ((f"W{index}", rate), (f"Y{index}", proof)))
    except (ValueError, TypeError, KeyError, InvalidOperation, AttributeError) as exc:
        return Preview("STOP_FOR_REVIEW", type(exc).__name__ + ":" + str(exc)[:100])
    except Exception:
        return Preview("STOP_FOR_REVIEW", "REFERENCE_PORT_FAILURE")


def prepare_dime_with_normalization(*, spreadsheet_id, workbook_title, tables,
                                    image_bytes, image_mime, source_id, account,
                                    broker_account_id, executed_at=None,
                                    timestamp_evidence=None, fx_lookup=None,
                                    image_reader=None, trusted_broker=None):
    """Compose reporting and the EXISTING independently gated Dime shadow preview.

    Extended tables are supplied by a caller after canonical posting/readback.
    Only A:V are projected into the old parser. Reference FX is never supplied
    to the shadow funding engine as execution FX. An absent reporting FX does
    not disable independent shadow validation; no shadow writes occur here.
    This is an injected-port COPY preview, not a deployed automatic intake.
    """
    from capital_lineage.dime_screenshot_intake import prepare_dime_image_copy_preview
    if spreadsheet_id != COPY_ID or not isinstance(workbook_title, str) or not workbook_title.startswith("Capital Lineage COPY-ONLY") or not isinstance(tables, CopySheetTables):
        return Preview("STOP_FOR_REVIEW", "COPY_IDENTITY_OR_TABLES_INVALID"), None
    try:
        canonical, _ = split_rows(tables.transactions)
    except ValueError as exc:
        return Preview("STOP_FOR_REVIEW", str(exc)), None
    normalization = prepare_normalization(
        spreadsheet_id=spreadsheet_id, workbook_title=workbook_title,
        matrix=tables.transactions, source_id=source_id,
        executed_at=executed_at, timestamp_evidence=timestamp_evidence,
        fx_lookup=fx_lookup,
    )
    if normalization.status == "CANONICAL_POSTING_REQUIRED":
        return normalization, None
    shadow = prepare_dime_image_copy_preview(
        replace(tables, transactions=canonical), image_bytes, image_mime,
        source_id=source_id, account=account, broker_account_id=broker_account_id,
        image_reader=image_reader, trusted_broker=trusted_broker,
    )
    return normalization, shadow
