"""Synthetic-only acceptance for PNG/JPEG image intake and broker evidence gate.

No OCR provider, authenticated Dime API, Google Sheets mutations or trades.
"""
from dataclasses import replace
from decimal import Decimal as D
import unittest

from capital_lineage.dime_screenshot_intake import (
    ImageTradeFields, BrokerExecution, BrokerFunding,
    prepare_dime_image_copy_preview, CANONICAL_REQUIRED, PENDING, REVIEW,
)
from capital_lineage.copy_only_e2e import COPY_READY, COPY_NOOP
from capital_lineage.shadow_processor import ShadowEvent
from test_shadow_processor import buy_fixture, sell_fixture
from test_phase7_copy_only_e2e import tables_from_state

PNG = b"\x89PNG\r\n\x1a\n" + b"synthetic_image_bytes_not_an_actual_broker_capture"
JPEG = b"\xff\xd8\xff" + b"synthetic_jpeg_bytes_not_an_actual_broker_capture"


class ImageReader:
    def __init__(self, fields):
        self.fields = fields
        self.calls = 0

    def parse(self, blob, mime):
        self.calls += 1
        return self.fields


class FakeIndependentBroker:
    """FAKE only. This is not an authenticated production broker adapter."""
    def __init__(self, execution, funding=None):
        self.execution = execution
        self.funding = funding
        self.receipt_queries = []
        self.cash_queries = []

    def read_execution(self, receipt_id):
        self.receipt_queries.append(receipt_id)
        return self.execution

    def read_buy_funding(self, receipt_id):
        self.cash_queries.append(receipt_id)
        return self.funding


def data():
    event, lots, cash, snapshot = buy_fixture()
    # Existing Phase 4 fixture omits price; seed a coherent quote-currency
    # execution price solely in this synthetic test table.
    raw = tables_from_state(snapshot)
    rows = list(raw.transactions)
    price_idx = rows[0].index("Price")
    posted = list(rows[1])
    posted[price_idx] = 30
    rows[1] = tuple(posted)
    raw = replace(raw, transactions=tuple(rows))
    image = ImageTradeFields(
        event.execution_evidence_id, "TTWO", "BUY", D("3"),
        D("30"), "USD", D("0"), "Quote Currency", "Best",
        event.executed_at,
    )
    broker = BrokerExecution(
        event.execution_evidence_id, "TEST-BROKER-BEST", "TTWO",
        "BUY", D("3"), D("30"), "USD", D("0"),
        "Quote Currency", event.executed_at, D("35"), D("90"),
    )
    return raw, ImageReader(image), FakeIndependentBroker(
        broker, BrokerFunding(cash, lots)
    )


def run(tables=None, image_reader=None, trusted_broker=None, **kw):
    t, ir, br = data()
    return prepare_dime_image_copy_preview(
        t if tables is None else tables, kw.pop("image", PNG),
        kw.pop("mime", "image/png"),
        source_id=kw.pop("source_id", "SRC-TEST-BUY"),
        account=kw.pop("account", "Best"),
        broker_account_id=kw.pop("broker_account_id", "TEST-BROKER-BEST"),
        image_reader=ir if image_reader is None else image_reader,
        trusted_broker=br if trusted_broker is None else trusted_broker,
        **kw,
    )


class DimeIntakeTests(unittest.TestCase):
    def test_01_synthetic_buy_routes_to_existing_phase7_plan(self):
        tables, reader, broker = data()
        result = run(tables, reader, broker)
        self.assertEqual(result.status, COPY_READY, result.reason)
        self.assertEqual(result.copy_plan.created_allocations, 2)
        self.assertGreater(len(result.copy_plan.changes), 0)
        self.assertFalse(result.production_write_allowed)
        self.assertFalse(result.copy_plan.production_write_allowed)
        self.assertEqual(broker.receipt_queries, ["BROKER-TRADE-RECEIPT"])
        self.assertEqual(broker.cash_queries, ["BROKER-TRADE-RECEIPT"])
        self.assertEqual(reader.calls, 1)
        self.assertEqual(len(result.screenshot_sha256), 64)

    def test_02_broker_reader_required(self):
        t, ir, _ = data()
        result = prepare_dime_image_copy_preview(
            t, PNG, "image/png", source_id="SRC-TEST-BUY",
            account="Best", broker_account_id="TEST-BROKER-BEST",
            image_reader=ir)
        self.assertEqual(result.status, PENDING)
        self.assertIn("BROKER_READER_NOT_CONFIGURED", result.reason)

    def test_03_image_reader_required(self):
        t, _, br = data()
        result = prepare_dime_image_copy_preview(
            t, PNG, "image/png", source_id="SRC-TEST-BUY",
            account="Best", broker_account_id="TEST-BROKER-BEST",
            trusted_broker=br)
        self.assertEqual(result.status, PENDING)
        self.assertIn("IMAGE_READER_NOT_CONFIGURED", result.reason)
        self.assertEqual(br.receipt_queries, [])

    def test_04_forged_png_magic_refused(self):
        t, ir, br = data()
        result = run(t, ir, br, image=b"not a png", mime="image/png")
        self.assertEqual(result.status, REVIEW)
        self.assertEqual(result.reason, "IMAGE_MIME_MAGIC_MISMATCH")
        self.assertEqual(br.receipt_queries, [])

    def test_05_valid_jpeg_payload_accepted_only_with_proof(self):
        self.assertEqual(run(image=JPEG, mime="image/jpeg").status, COPY_READY)

    def test_06_explicit_account_mapping_enforced(self):
        self.assertEqual(
            run(broker_account_id="OTHER-BROKER-ACCOUNT").reason,
            "BROKER_ACCOUNT_ID_MISMATCH",
        )
        t, ir, br = data()
        ir.fields = replace(ir.fields, account="Mom")
        self.assertEqual(run(t, ir, br).reason, "SCREENSHOT_ACCOUNT_MISMATCH")

    def test_07_photo_amount_cannot_override_broker(self):
        t, ir, br = data()
        ir.fields = replace(ir.fields, quantity=D("33"))
        self.assertEqual(run(t, ir, br).reason, "BROKER_QUANTITY_MISMATCH")
        ir.fields = replace(ir.fields, quantity=D("3"), price=D("31"))
        self.assertEqual(run(t, ir, br).reason, "BROKER_PRICE_MISMATCH")

    def test_08_broker_fee_and_fx_reconciled_against_ledger(self):
        t, ir, br = data()
        br.execution = replace(br.execution, fee=D("1"))
        self.assertEqual(run(t, ir, br).reason, "BROKER_FEE_MISMATCH")
        t, ir, br = data()
        br.execution = replace(br.execution, fx_thb_per_native=D("36"))
        self.assertEqual(run(t, ir, br).reason, "CANONICAL_FX_RATE_MISMATCH")

    def test_09_timezone_and_receipt_identity_required(self):
        t, ir, br = data()
        br.execution = replace(br.execution, executed_at="2026-11-30T14:05:00")
        self.assertEqual(run(t, ir, br).reason, "EXECUTION_TIMEZONE_MISSING")
        t, ir, br = data()
        br.execution = replace(br.execution, receipt_id="DIFFERENT")
        self.assertEqual(run(t, ir, br).reason, "RECEIPT_ID_MISMATCH")

    def test_10_missing_independent_cash_chain_pending(self):
        t, ir, br = data()
        br.funding = None
        out = run(t, ir, br)
        self.assertEqual(out.status, PENDING)
        self.assertEqual(out.reason, "INDEPENDENT_CASH_ACTIVITY_CHAIN_MISSING")
        self.assertIsNone(out.copy_plan)

    def test_11_operator_verified_bool_not_accepted_as_source(self):
        t, ir, br = data()
        br.funding = True
        out = run(t, ir, br)
        self.assertEqual(out.status, PENDING)
        self.assertEqual(out.reason, "INDEPENDENT_CASH_ACTIVITY_CHAIN_MISSING")

    def test_12_unposted_ledger_must_use_existing_canonical_workflow(self):
        t, ir, br = data()
        out = run(t, ir, br, source_id="SRC-NEW-NOT-POSTED")
        self.assertEqual(out.status, CANONICAL_REQUIRED)
        self.assertIsNone(out.copy_plan)

    def test_13_untrusted_asset_ticker_reconciliation_stops(self):
        t, ir, br = data()
        br.execution = replace(br.execution, asset="NVDA")
        self.assertEqual(run(t, ir, br).reason, "BROKER_ASSET_MISMATCH")

    def test_14_no_cash_source_inferred_from_sell(self):
        event, state = sell_fixture()
        t = tables_from_state(state)
        rows = list(t.transactions)
        header = rows[0]
        posted = list(rows[1])
        posted[header.index("Price")] = 1.2
        posted[header.index("Fee")] = 0.5
        rows[1] = tuple(posted)
        t = replace(t, transactions=tuple(rows))
        img = ImageTradeFields(
            event.execution_evidence_id, "TTWO", "SELL", D("25"),
            D("1.2"), "USD", D("0.5"), "Quote Currency", "Best",
            event.executed_at,
        )
        broker_receipt = BrokerExecution(
            event.execution_evidence_id, "TEST-BROKER-BEST", "TTWO",
            "SELL", D("25"), D("1.2"), "USD", D("0.5"),
            "Quote Currency", event.executed_at, D("30"), D("29.5"),
        )
        broker = FakeIndependentBroker(broker_receipt)
        out = prepare_dime_image_copy_preview(
            t, PNG, "image/png", source_id=event.source_id,
            account="Best", broker_account_id="TEST-BROKER-BEST",
            image_reader=ImageReader(img), trusted_broker=broker)
        self.assertEqual(out.status, COPY_READY, out.reason)
        self.assertEqual(broker.cash_queries, [])
        status_writes = [
            c.after["stringValue"] for c in out.copy_plan.changes
            if c.cell.tab == "_Capital Lots" and c.cell.col == 14
        ]
        self.assertTrue(status_writes)
        self.assertTrue(all(v == "QUARANTINED_UNRESOLVED" for v in status_writes))

    def test_15_no_sheet_write_is_ever_called(self):
        result = run()
        self.assertIsNotNone(result.copy_plan)
        self.assertFalse(hasattr(result, "apply"))
        self.assertFalse(result.production_write_allowed)


if __name__ == "__main__":
    unittest.main()
