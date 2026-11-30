"""Phase 6 acceptance: no Production write path, even after preview PASS."""
from dataclasses import replace
from decimal import Decimal as D
import json
import unittest

from capital_lineage.activation_preflight import (
    STATUS_BLOCKED, RECOVERY_WAIVER, assess_activation_read_only,
    audit_receipt_json,
)
from capital_lineage.shadow_processor import (
    MemoryShadowStore, ShadowEvent, run_isolated_on_demand,
    RESULT_APPLIED, RESULT_NOOP, RESULT_PENDING, RESULT_STOP,
)
from test_shadow_processor import buy_fixture, sell_fixture


CHECKS = (
    {"Check": "Overall Operational Status", "Status": "OK"},
    {"Check": "Capital Lineage Shadow Status", "Status": "OK"},
)


def assess(snapshot=None, event=None, proofs=None, cash=None, checks=CHECKS):
    e, p, c, s = buy_fixture()
    return assess_activation_read_only(
        snapshot if snapshot is not None else s, checks, event=event,
        proven_cash_lots=p if proofs is None else proofs,
        broker_cash=c if cash is None else cash,
    )


class Phase6ManualActivationGateTests(unittest.TestCase):
    def test_01_no_new_trade_records_no_go_with_audit_receipt(self):
        _, _, _, initial = buy_fixture()
        report = assess(initial)
        self.assertEqual(report.status, STATUS_BLOCKED)
        self.assertFalse(report.wrote_to_production)
        self.assertEqual(report.preview_status, "NOT_RUN")
        self.assertIn("NO_NEW_CANONICAL_TRADE_FOR_ON_DEMAND_DRY_RUN", report.reasons)
        self.assertEqual(report.production_recovery_drill, RECOVERY_WAIVER)
        self.assertEqual(json.loads(audit_receipt_json(report))["status"], STATUS_BLOCKED)

    def test_02_phase1_no_available_cash_blocks_buy_preflight(self):
        e, p, c, s = buy_fixture()
        empty = replace(s, lots=tuple({**r, "Status": "ALLOCATED"} for r in s.lots))
        report = assess(snapshot=empty, event=e, proofs=(), cash=c)
        self.assertEqual(report.status, STATUS_BLOCKED)
        self.assertEqual(report.available_lot_count, 0)
        self.assertEqual(report.preview_status, RESULT_PENDING)
        self.assertIn("NO_VERIFIED_AVAILABLE_CASH_LOTS_IN_SNAPSHOT", report.reasons)
        self.assertEqual(empty.lots[0]["Status"], "ALLOCATED")

    def test_03_synthetic_evidenced_buy_pass_still_cannot_activate(self):
        e, p, c, initial = buy_fixture()
        original = repr(initial)
        report = assess(initial, e, p, c)
        self.assertEqual(report.preview_status, RESULT_APPLIED)
        self.assertEqual(report.status, STATUS_BLOCKED)
        self.assertIn("PRODUCTION_GOOGLE_SHEETS_WRITE_ADAPTER_NOT_IMPLEMENTED",
                      report.reasons)
        self.assertIn("BROKER_EXECUTION_SETTLEMENT_FX_AUTHENTICATION_NOT_IMPLEMENTED",
                      report.reasons)
        self.assertFalse(report.wrote_to_production)
        self.assertEqual(repr(initial), original)

    def test_04_same_inputs_return_same_audit_digest(self):
        e, p, c, s = buy_fixture()
        first = assess(s, e, p, c)
        second = assess(s, e, p, c)
        self.assertEqual(first, second)
        self.assertEqual(len(first.audit_receipt_sha256), 64)

    def test_05_missing_broker_cash_or_proven_cash_returns_pending(self):
        e, p, c, s = buy_fixture()
        missing = assess_activation_read_only(s, CHECKS, event=e,
                                                proven_cash_lots=p,
                                                broker_cash=None)
        self.assertEqual(missing.preview_status, RESULT_PENDING)
        self.assertIn("DRY_RUN_PENDING:VERIFIED_CASH_EVIDENCE_MISSING",
                      missing.reasons)
        missing_lots = assess_activation_read_only(s, CHECKS, event=e,
                            broker_cash=c, proven_cash_lots=())
        self.assertEqual(missing_lots.preview_status, RESULT_PENDING)
        self.assertIn("DRY_RUN_PENDING:EVIDENCED_LOTS_INSUFFICIENT",
                      missing_lots.reasons)

    def test_06_core_operational_check_not_ok_fails_before_preview(self):
        e, p, c, s = buy_fixture()
        failed = ({"Check": "Overall Operational Status", "Status": "BLOCKED"},
                  CHECKS[1])
        report = assess(s, e, p, c, checks=failed)
        self.assertEqual(report.preview_status, "BASELINE_FAILED_CLOSED")
        self.assertIn("OVERALL_OPERATIONAL_STATUS_NOT_OK", report.reasons)

    def test_07_shadow_check_missing_or_duplicate_fails(self):
        e, p, c, s = buy_fixture()
        for checks in ((CHECKS[0],), CHECKS + (CHECKS[1],)):
            with self.subTest(checks=checks):
                report = assess(s, e, p, c, checks=checks)
                self.assertEqual(report.preview_status, "BASELINE_FAILED_CLOSED")
                self.assertIn("CAPITAL_LINEAGE_SHADOW_STATUS_NOT_OK", report.reasons)

    def test_08_invalid_or_duplicate_canonical_source_id_fails(self):
        e, p, c, s = buy_fixture()
        duplicate = replace(s, transactions=s.transactions + s.transactions)
        report = assess(duplicate, e, p, c)
        self.assertIn("CANONICAL_SOURCE_IDS_INVALID_OR_DUPLICATED", report.reasons)
        self.assertEqual(report.preview_status, "BASELINE_FAILED_CLOSED")

    def test_09_negative_lot_native_or_thb_blocks_preview(self):
        e, p, c, s = buy_fixture()
        for column, label in [
            ("Native Amount Remaining", "LOT_NATIVE_BALANCE_INVALID"),
            ("THB Attribution Remaining", "LOT_THB_ATTRIBUTION_INVALID"),
        ]:
            with self.subTest(column=column):
                first = {**s.lots[0], column: "-0.01"}
                altered = replace(s, lots=(first,) + s.lots[1:])
                report = assess(altered, e, p, c)
                self.assertEqual(report.preview_status, "BASELINE_FAILED_CLOSED")
                self.assertIn(label, report.reasons)

    def test_10_duplicate_lot_or_allocation_id_blocks_preview(self):
        e, p, c, s = buy_fixture()
        duplicate_lot = replace(s, lots=s.lots + (s.lots[0],))
        report = assess(duplicate_lot, e, p, c)
        self.assertIn("CAPITAL_LOT_IDS_INVALID_OR_DUPLICATED", report.reasons)
        sale, sell_state = sell_fixture()
        duplicate_allocation = replace(
            sell_state, allocations=sell_state.allocations + (sell_state.allocations[0],))
        report = assess(duplicate_allocation, sale)
        self.assertIn("CAPITAL_ALLOCATION_IDS_INVALID_OR_DUPLICATED", report.reasons)

    def test_11_tampered_canonical_data_check_blocks_preview(self):
        e, p, c, s = buy_fixture()
        rows = ({**s.transactions[0], "Data Check": "ERROR"},)
        report = assess(replace(s, transactions=rows), e, p, c)
        self.assertIn("CANONICAL_TRANSACTION_DATA_CHECK_NOT_OK", report.reasons)
        self.assertEqual(report.preview_status, "BASELINE_FAILED_CLOSED")

    def test_12_same_source_replay_would_be_noop_and_still_not_live(self):
        e, p, c, s = buy_fixture()
        simulated = MemoryShadowStore(s)
        self.assertEqual(run_isolated_on_demand(
            simulated, e, proven_cash_lots=p, broker_cash=c).status, RESULT_APPLIED)
        previous = simulated.read()
        result = assess(previous, e, p, c)
        self.assertEqual(result.preview_status, RESULT_NOOP)
        self.assertFalse(result.wrote_to_production)
        self.assertEqual(previous, simulated.read())

    def test_13_unmatched_or_changed_source_stops_instead_of_production_write(self):
        e, p, c, s = buy_fixture()
        mismatched = replace(e, source_id="SRC-UNRECORDED",
                             buy=replace(e.buy, source_id="SRC-UNRECORDED"))
        report = assess(s, mismatched, p, c)
        self.assertEqual(report.preview_status, RESULT_STOP)
        self.assertIn("DRY_RUN_STOP_FOR_REVIEW:CANONICAL_SOURCE_ID_NOT_EXACTLY_ONCE",
                      report.reasons)

    def test_14_live_recovery_waiver_is_never_marked_pass(self):
        e, p, c, s = buy_fixture()
        report = assess(s, e, p, c)
        receipt = json.loads(audit_receipt_json(report))
        self.assertEqual(receipt["production_recovery_drill"],
                         "SKIPPED_BY_USER_NOT_VERIFIED")
        self.assertNotEqual(receipt["production_recovery_drill"], "PASS")
        self.assertIn("PRODUCTION_TWO_TAB_CONCURRENCY_BACKUP_RECOVERY_NOT_VERIFIED",
                      report.reasons)

    def test_15_missing_protected_fingerprint_fails(self):
        e, p, c, s = buy_fixture()
        report = assess(replace(s, protected_fingerprint=""), e, p, c)
        self.assertIn("PROTECTED_ACCOUNTING_FINGERPRINT_MISSING", report.reasons)
        self.assertEqual(report.preview_status, "BASELINE_FAILED_CLOSED")


if __name__ == "__main__":
    unittest.main()
