"""Offline Phase 3 deterministic funding policy and evidence boundary tests."""

from dataclasses import replace
from decimal import Decimal as D
import unittest

from capital_lineage.funding_allocation import (
    CashLot, PreBuyCashEvidence, ExplicitFundingLink, FundingRequest,
    allocate_verified_funding, PENDING, SUCCESS,
)


def buy(**kwargs):
    defaults = FundingRequest(
        source_id="SRC-TEST-BUY", account="Best", asset="TTWO", currency="USD",
        required_native=D("90"), cost_basis_thb=D("3150"),
        fx_thb_per_native=D("35"), executed_at="2026-11-30T14:05:00+07:00",
    )
    return replace(defaults, **kwargs)


def cash(**kwargs):
    defaults = PreBuyCashEvidence(
        account="Best", currency="USD", available_native=D("200"),
        observed_at="2026-11-30T13:50:00+07:00",
        reconciled_through="2026-11-30T14:05:00+07:00",
        evidence_id="BROKER-BALANCE-001", verified=True,
    )
    return replace(defaults, **kwargs)


def lots():
    return (
        CashLot("LOT-A", "Best", "USD", "FRESH_CAPITAL", None, D("40"),
                "AVAILABLE", "2026-11-30T13:00:00+07:00",
                "BROKER_CONFIRMED_DEPOSIT", "DEPOSIT-A"),
        CashLot("LOT-B", "Best", "USD", "REALIZED_PROFIT", "NVDA", D("60"),
                "AVAILABLE", "2026-11-30T13:10:00+07:00",
                "BROKER_SETTLED_SALE", "SALE-B"),
        CashLot("LOT-C", "Best", "USD", "LEGACY_UNKNOWN", None, D("100"),
                "AVAILABLE", "2026-11-30T13:10:00+07:00",
                "BROKER_VERIFIED_LEGACY_BALANCE", "LEGACY-C"),
    )


class FundingAllocationTests(unittest.TestCase):
    def good(self, request=None, pool=None, evidence=None):
        return allocate_verified_funding(
            request if request is not None else buy(),
            pool if pool is not None else lots(),
            evidence if evidence is not None else cash(),
        )

    def assert_pending(self, decision, reason):
        self.assertEqual(decision.status, PENDING)
        self.assertEqual(decision.reason, reason)
        self.assertEqual(decision.slices, ())
        self.assertEqual(decision.remaining_lots, ())
        self.assertEqual(decision.total_native, 0)
        self.assertEqual(decision.total_thb, 0)

    def test_fifo_origin_mix_and_conservation(self):
        result = self.good()
        self.assertEqual(result.status, SUCCESS)
        self.assertEqual([(s.lot_id, s.amount_native, s.origin_class) for s in result.slices], [
            ("LOT-A", D("40"), "FRESH_CAPITAL"),
            ("LOT-B", D("50"), "REALIZED_PROFIT"),
        ])
        self.assertEqual(result.slices[1].origin_asset, "NVDA")
        self.assertEqual(result.total_native, D("90"))
        self.assertEqual(result.total_thb, D("3150"))
        self.assertEqual(sum(s.attributed_thb for s in result.slices), D("3150"))
        self.assertEqual(dict(result.remaining_lots),
                         {"LOT-A": D("0"), "LOT-B": D("10"), "LOT-C": D("100")})

    def test_verified_explicit_link_takes_priority_then_fifo(self):
        req = buy(explicit_links=(ExplicitFundingLink("LOT-C", D("25"), "TRADE-LINK-7"),))
        result = self.good(req)
        self.assertEqual(result.status, SUCCESS)
        self.assertEqual([(s.lot_id, s.amount_native) for s in result.slices],
                         [("LOT-C", D("25")), ("LOT-A", D("40")), ("LOT-B", D("25"))])
        self.assertEqual(dict(result.remaining_lots)["LOT-C"], D("75"))

    def test_explicit_link_order_does_not_depend_on_input_permutation(self):
        a = ExplicitFundingLink("LOT-C", D("20"), "LINK-Z")
        b = ExplicitFundingLink("LOT-B", D("10"), "LINK-A")
        self.assertEqual(self.good(buy(explicit_links=(a, b))),
                         self.good(buy(explicit_links=(b, a))))

    def test_equal_timestamps_have_stable_lot_id_tie_break(self):
        pool = tuple(reversed(lots()))
        self.assertEqual(self.good(pool=pool), self.good(pool=lots()))

    def test_repeat_is_pure_and_deterministic(self):
        first = self.good()
        self.assertEqual(first, self.good())
        self.assertEqual(lots()[0].remaining_native, D("40"))

    def test_no_persisted_replay_is_claimed_and_next_request_cannot_overdraw_remaining(self):
        first = self.good()
        balances = dict(first.remaining_lots)
        reduced = tuple(replace(x, remaining_native=balances[x.lot_id]) for x in lots())
        second = buy(source_id="SRC-NEXT-BUY", required_native=D("120"),
                     cost_basis_thb=D("4200"))
        self.assert_pending(self.good(second, reduced, cash(available_native=D("110"))),
                            "VERIFIED_CASH_INSUFFICIENT")
        # Even if a bad operator supplies too-large cash evidence, verified lots cap the preview.
        self.assert_pending(self.good(second, reduced, cash(available_native=D("200"))),
                            "EVIDENCED_LOTS_INSUFFICIENT")

    def test_missing_cash_snapshot_fails_closed(self):
        self.assert_pending(allocate_verified_funding(buy(), lots(), None),
                            "VERIFIED_CASH_EVIDENCE_MISSING")
        self.assert_pending(self.good(evidence=cash(verified=False)),
                            "VERIFIED_CASH_EVIDENCE_MISSING")

    def test_new_deposit_cannot_be_inferred_from_buy_or_performance_day_only(self):
        # A dated Performance row does NOT establish a verified broker cash position.
        self.assert_pending(self.good(evidence=cash(observed_at="2026-11-30")),
                            "CASH_OBSERVED_EXACT_TIMESTAMP_REQUIRED")
        self.assert_pending(self.good(pool=(replace(lots()[0], available_at="2026-11-30"),)
                                      + lots()[1:]), "LOT_AVAILABLE_EXACT_TIMESTAMP_REQUIRED")

    def test_unsettled_and_quarantined_lots_cannot_fund(self):
        pool = (replace(lots()[0], status="QUARANTINED_UNRESOLVED"),)
        req = buy(required_native=D("1"), cost_basis_thb=D("35"))
        self.assert_pending(self.good(req, pool), "EVIDENCED_LOTS_INSUFFICIENT")
        req = replace(req, explicit_links=(ExplicitFundingLink("LOT-A", D("1"), "LINK-A"),))
        self.assert_pending(self.good(req, pool), "EXPLICIT_LINK_NOT_VERIFIED_AVAILABLE")

    def test_future_lot_or_stale_broker_cash_chain_fails(self):
        self.assert_pending(self.good(pool=(replace(lots()[0],
            available_at="2026-11-30T13:55:00+07:00"),) + lots()[1:]),
                            "LOT_AVAILABILITY_ORDER_UNVERIFIED")
        self.assert_pending(self.good(evidence=cash(reconciled_through="2026-11-30T14:00:00+07:00")),
                            "CASH_ACTIVITY_ORDER_UNVERIFIED")
        self.assert_pending(self.good(evidence=cash(observed_at="2026-11-30T14:10:00+07:00")),
                            "CASH_ACTIVITY_ORDER_UNVERIFIED")

    def test_mismatched_broker_account_or_native_currency_fails(self):
        self.assert_pending(self.good(evidence=cash(account="Mom")),
                            "CASH_ACCOUNT_CURRENCY_MISMATCH")
        self.assert_pending(self.good(evidence=cash(currency="USDT")),
                            "CASH_ACCOUNT_CURRENCY_MISMATCH")

    def test_other_account_or_usdt_lots_never_fund_usd_best(self):
        pool = (replace(lots()[0], account="Mom"),
                replace(lots()[1], currency="USDT"),
                replace(lots()[2], account="Loan Money"))
        self.assert_pending(self.good(pool=pool), "EVIDENCED_LOTS_INSUFFICIENT")
        link = ExplicitFundingLink("LOT-B", D("1"), "LINK-CROSS-CURRENCY")
        self.assert_pending(self.good(buy(explicit_links=(link,)), pool),
                            "EXPLICIT_LINK_NOT_VERIFIED_AVAILABLE")

    def test_currency_conversion_requires_explicit_receipt(self):
        transformed = replace(lots()[0], converted_from_currency="THB")
        pool = (transformed,) + lots()[1:]
        self.assert_pending(self.good(pool=pool), "CONVERSION_PROOF_MISSING")
        with_receipt = replace(transformed, conversion_receipt_id="FX-CONVERSION-123")
        self.assertEqual(self.good(pool=(with_receipt,) + lots()[1:]).status, SUCCESS)

    def test_broker_cash_after_verified_withdrawal_must_cover_buy(self):
        self.assert_pending(self.good(evidence=cash(available_native=D("30"))),
                            "VERIFIED_CASH_INSUFFICIENT")

    def test_lot_provenance_is_required_even_with_large_broker_balance(self):
        faulty = replace(lots()[0], source_evidence_id="")
        self.assert_pending(self.good(pool=(faulty,) + lots()[1:]), "SOURCE_EVIDENCE_MISSING")
        faulty = replace(lots()[0], source_kind="BUY_INFERRED_DEPOSIT")
        self.assert_pending(self.good(pool=(faulty,) + lots()[1:]),
                            "SOURCE_EVIDENCE_KIND_INVALID")

    def test_overallocated_explicit_link_and_duplicate_links_fail(self):
        link = ExplicitFundingLink("LOT-A", D("45"), "LINK1")
        self.assert_pending(self.good(buy(explicit_links=(link,))),
                            "EXPLICIT_LINK_EXCEEDS_LOT")
        link = ExplicitFundingLink("LOT-A", D("95"), "LINK1")
        self.assert_pending(self.good(buy(explicit_links=(link,))),
                            "EXPLICIT_LINK_AMOUNT_INVALID")
        link = ExplicitFundingLink("LOT-A", D("5"), "LINK1")
        self.assert_pending(self.good(buy(explicit_links=(link, link))),
                            "DUPLICATE_EXPLICIT_LINK")

    def test_negative_duplicate_or_nan_lots_do_not_create_cash(self):
        self.assert_pending(self.good(pool=lots() + (lots()[0],)),
                            "DUPLICATE_OR_MISSING_LOT_ID")
        bad = replace(lots()[0], remaining_native=D("-1"))
        self.assert_pending(self.good(pool=(bad,) + lots()[1:]), "NEGATIVE_LOT_BALANCE")
        bad = replace(lots()[0], remaining_native=D("NaN"))
        self.assert_pending(self.good(pool=(bad,) + lots()[1:]), "LOT_NATIVE_REMAINING_INVALID")

    def test_total_lot_shortfall_is_atomic_not_partial(self):
        req = buy(required_native=D("201"), cost_basis_thb=D("7035"))
        self.assert_pending(self.good(req, evidence=cash(available_native=D("500"))),
                            "EVIDENCED_LOTS_INSUFFICIENT")

    def test_canonical_buy_fx_fees_and_datetime_validation(self):
        self.assert_pending(self.good(buy(cost_basis_thb=D("3200"))),
                            "BUY_LEDGER_FX_MISMATCH")
        self.assert_pending(self.good(buy(executed_at="2026-11-30T14:05:00")),
                            "BUY_TIMEZONE_REQUIRED")
        self.assert_pending(self.good(buy(required_native=D("0"), cost_basis_thb=D("0"))),
                            "BUY_VALUES_NONPOSITIVE")
        self.assert_pending(self.good(buy(required_native=D("NaN"))),
                            "REQUIRED_NATIVE_INVALID")

    def test_source_origin_mismatch_is_not_promoted_to_profit_or_fresh(self):
        bad = replace(lots()[0], origin_class="REALIZED_PROFIT")
        self.assert_pending(self.good(pool=(bad,) + lots()[1:]),
                            "SOURCE_ORIGIN_CONFLICT")
        bad = replace(lots()[2], origin_class="FRESH_CAPITAL")
        self.assert_pending(self.good(pool=lots()[:2] + (bad,)),
                            "SOURCE_ORIGIN_CONFLICT")

    def test_unverified_truthy_string_is_not_a_verified_snapshot(self):
        self.assert_pending(self.good(evidence=cash(verified="YES")),
                            "VERIFIED_CASH_EVIDENCE_MISSING")
        self.assert_pending(self.good(evidence=cash(available_native=D("89.999999"))),
                            "VERIFIED_CASH_INSUFFICIENT")

    def test_no_available_lots_matches_real_phase1_safety_gate(self):
        self.assert_pending(self.good(pool=()), "EVIDENCED_LOTS_INSUFFICIENT")
        self.assert_pending(self.good(pool=tuple(replace(x, status="INVESTED") for x in lots())),
                            "EVIDENCED_LOTS_INSUFFICIENT")


if __name__ == "__main__":
    unittest.main()
