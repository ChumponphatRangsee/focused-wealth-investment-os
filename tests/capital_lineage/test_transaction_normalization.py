import unittest
from dataclasses import replace
from decimal import Decimal
from capital_lineage.copy_only_e2e import TRANSACTION_HEADERS, CopySheetTables, _table
from capital_lineage.transaction_normalization import (
    COPY_ID, PROD_ID, EXTRA, prepare_normalization, split_rows, prepare_dime_with_normalization,
)

HEADER = TRANSACTION_HEADERS + EXTRA
TIME = "2026-12-05T12:02:13+07:00"
PROOF = {
    "status": "FX_REFERENCE_READY", "candidate_count": 1,
    "usdthb": "34.055", "reference_date": "2026-12-04",
    "observed_at": "2026-12-04 22:10:05.667186+00",
    "ingested_at": "2026-12-04 22:10:05.667186+00",
    "execution_at": "2026-12-05 05:02:13+00",
    "observation_id": "2e8ec132-8533-49a5-b8b7-6309194a5928",
    "provider": "FRANKFURTER_FX",
}


def trade(currency="THB", rate=1, source="SRC-0032"):
    price = Decimal("1538155.4483771157")
    quantity = Decimal("0.00291518")
    gross = quantity * price * Decimal(str(rate))
    return (source, 46361, "Best", "BTC", "Crypto", "BUY",
            quantity, price, 0, "Asset Units", currency, rate, quantity,
            gross, -gross, gross, 0, quantity, gross, price * Decimal(str(rate)),
            "OK", "fixture", None, None, None, None)


class CurrencyIntakeTests(unittest.TestCase):
    def plan(self, row=None, **overrides):
        args = dict(spreadsheet_id=COPY_ID,
                    workbook_title="Capital Lineage COPY-ONLY fixture",
                    matrix=(HEADER, row if row is not None else trade()),
                    source_id="SRC-0032", executed_at=TIME,
                    timestamp_evidence="fixture receipt timestamp",
                    fx_lookup=lambda t: PROOF)
        args.update(overrides)
        return prepare_normalization(**args)

    def test_thb(self):
        row = trade()
        p = self.plan(row)
        self.assertEqual(p.status, "COPY_REPORTING_READY")
        self.assertEqual(p.price_usd.quantize(Decimal(".0001")), Decimal("45166.8022"))
        self.assertEqual(tuple(x[0] for x in p.inputs), ("W5", "Y5"))
        self.assertEqual(row[10:12], ("THB", 1))
        self.assertFalse(p.production_write_allowed)

    def test_usd_never_queries_fx(self):
        def forbidden(t):
            raise AssertionError("unnecessary FX lookup")
        p = self.plan(trade("USD", 33.44), fx_lookup=forbidden, executed_at=None)
        self.assertEqual(p.status, "USD_NATIVE")
        self.assertEqual(p.inputs, ())

    def test_usdt_not_assumed_pegged(self):
        row = trade("USDT", 33.44)
        p = self.plan(row)
        self.assertEqual(p.status, "COPY_REPORTING_READY")
        self.assertEqual(p.price_usd, row[7]*Decimal("33.44")/Decimal("34.055"))

    def test_production_rejected(self):
        self.assertEqual(self.plan(spreadsheet_id=PROD_ID).status, "STOP_FOR_REVIEW")

    def test_wrong_title(self):
        self.assertEqual(self.plan(workbook_title="untrusted").status, "STOP_FOR_REVIEW")

    def test_missing_trade(self):
        self.assertEqual(self.plan(source_id="absent").status, "CANONICAL_POSTING_REQUIRED")

    def test_duplicate_trade(self):
        self.assertEqual(self.plan(matrix=(HEADER, trade(), trade())).status, "STOP_FOR_REVIEW")

    def test_no_timestamp(self):
        self.assertEqual(self.plan(executed_at=None).status, "FX_PENDING")

    def test_date_only_timestamp(self):
        self.assertEqual(self.plan(executed_at="2026-12-05").status, "FX_PENDING")

    def test_no_timezone(self):
        self.assertEqual(self.plan(executed_at="2026-12-05T12:02:13").status, "FX_PENDING")

    def test_no_timestamp_evidence(self):
        self.assertEqual(self.plan(timestamp_evidence=None).status, "FX_PENDING")

    def test_no_reference(self):
        self.assertEqual(self.plan(fx_lookup=lambda _: {"status":"FX_PENDING","candidate_count":0}).status, "FX_PENDING")

    def test_ambiguous_reference(self):
        self.assertEqual(self.plan(fx_lookup=lambda _: {"status":"STOP_FOR_REVIEW","candidate_count":2}).status, "STOP_FOR_REVIEW")

    def test_future_observation(self):
        self.assertEqual(self.plan(fx_lookup=lambda _: {**PROOF,"observed_at":"2026-12-05T06:00:00Z"}).status, "STOP_FOR_REVIEW")

    def test_future_ingest(self):
        self.assertEqual(self.plan(fx_lookup=lambda _: {**PROOF,"ingested_at":"2026-12-05T06:00:00Z"}).status, "STOP_FOR_REVIEW")

    def test_stale_reference(self):
        self.assertEqual(self.plan(fx_lookup=lambda _: {**PROOF,"reference_date":"2026-11-20"}).status, "STOP_FOR_REVIEW")

    def test_zero_reference(self):
        self.assertEqual(self.plan(fx_lookup=lambda _: {**PROOF,"usdthb":"0"}).status, "STOP_FOR_REVIEW")

    def test_wrong_query_time(self):
        self.assertEqual(self.plan(fx_lookup=lambda _: {**PROOF,"execution_at":"2026-12-05T06:00:00Z"}).status, "STOP_FOR_REVIEW")

    def test_wrong_native_fx(self):
        self.assertEqual(self.plan(trade("THB", 2)).status, "STOP_FOR_REVIEW")

    def test_wrong_gross(self):
        row = list(trade())
        row[13] = 100
        self.assertEqual(self.plan(tuple(row)).status, "STOP_FOR_REVIEW")

    def test_wrong_cash(self):
        row = list(trade())
        row[14] = 100
        self.assertEqual(self.plan(tuple(row)).status, "STOP_FOR_REVIEW")

    def test_partial_frozen_inputs(self):
        row = list(trade())
        row[22] = Decimal("34.055")
        self.assertEqual(self.plan(tuple(row)).status, "STOP_FOR_REVIEW")

    def test_repeat_and_conflicting_replay(self):
        p = self.plan()
        row = list(trade())
        row[22], row[24] = [x[1] for x in p.inputs]
        row[23], row[25] = p.price_usd, "FX_REFERENCE_READY"
        self.assertEqual(self.plan(tuple(row)).status, "DUPLICATE_NOOP")
        self.assertEqual(self.plan(tuple(row),fx_lookup=lambda _: {**PROOF,"usdthb":"34.06"}).status, "STOP_FOR_REVIEW")

    def test_schema_projection_uses_real_legacy_parser(self):
        row = trade()
        legacy, _ = split_rows((HEADER, row, (None,)*26))
        self.assertEqual(legacy, (TRANSACTION_HEADERS, row[:22]))
        parsed = _table(legacy, TRANSACTION_HEADERS, "TRANSACTIONS")
        self.assertEqual(parsed[0]["Currency"], "THB")
        self.assertEqual(parsed[0]["FX Rate"], 1)

    def test_wrong_header(self):
        self.assertEqual(self.plan(matrix=(HEADER[:-1], trade())).status, "STOP_FOR_REVIEW")

    def test_orphan_and_interior_blank(self):
        self.assertEqual(self.plan(matrix=(HEADER, trade(), (None,)*22+(1,))).status, "STOP_FOR_REVIEW")
        self.assertEqual(self.plan(matrix=(HEADER, (None,)*26, trade())).status, "STOP_FOR_REVIEW")

    def test_port_exception(self):
        def broken(t):
            raise RuntimeError("offline")
        self.assertEqual(self.plan(fx_lookup=broken).status, "STOP_FOR_REVIEW")

    def test_dime_wrapper_separates_pending_broker_and_reporting(self):
        tables = CopySheetTables((HEADER, trade()), (), (), (), "fixture")
        reporting, shadow = prepare_dime_with_normalization(
            spreadsheet_id=COPY_ID,
            workbook_title="Capital Lineage COPY-ONLY fixture",
            tables=tables, image_bytes=b"\x89PNG\r\n\x1a\n", image_mime="image/png",
            source_id="SRC-0032", account="Best", broker_account_id="fixture",
            executed_at=TIME, timestamp_evidence="fixture", fx_lookup=lambda _: PROOF,
        )
        self.assertEqual(reporting.status, "COPY_REPORTING_READY")
        self.assertEqual(shadow.status, "SHADOW_UPDATE_PENDING")
        self.assertFalse(shadow.production_write_allowed)
        self.assertEqual(tables.transactions[0], HEADER)

    def test_dime_wrapper_rejects_production(self):
        reporting, shadow = prepare_dime_with_normalization(
            spreadsheet_id=PROD_ID,
            workbook_title="Capital Lineage COPY-ONLY fixture",
            tables=CopySheetTables((HEADER, trade()), (), (), (), "fixture"),
            image_bytes=b"", image_mime="image/png",
            source_id="SRC-0032", account="Best", broker_account_id="fixture",
        )
        self.assertEqual(reporting.status, "STOP_FOR_REVIEW")
        self.assertIsNone(shadow)


if __name__ == "__main__":
    unittest.main()
