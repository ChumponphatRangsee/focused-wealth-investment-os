"""Phase 2 offline fixtures; never connect to Sheets, Supabase or a broker."""

from dataclasses import replace
from decimal import Decimal as D
import unittest

from capital_lineage.partial_sell import (
    CanonicalSell, InvestedOrigin, LineageCalculationError, calculate_partial_sell,
)


def base_sell(**overrides):
    original = CanonicalSell(
        source_id="SRC-TEST-SELL", account="Best", asset="TTWO", currency="USD",
        quantity_before=D("100"), sell_quantity=D("25"),
        basis_before_thb=D("3000"), disposed_basis_thb=D("750"),
        net_proceeds_native=D("29.50"), net_cash_flow_thb=D("885"),
        realized_pnl_thb=D("135"), sell_fx_thb_per_native=D("30"),
        gross_proceeds_native=D("30"), fee_native=D("0.50"),
    )
    return replace(original, **overrides)


def mixed_origins():
    origins = []
    for id_, klass, src, native, thb in (
        ("A-NEW", "FRESH_CAPITAL", None, "20", "600"),
        ("B-PROFIT", "REALIZED_PROFIT", "NVDA", "60", "1800"),
        ("C-OLD", "LEGACY_UNKNOWN", None, "20", "600"),
    ):
        origins.append(InvestedOrigin(
            id_, "LOT-" + id_, "Best", "TTWO", "USD", klass, src,
            D(native), D(thb),
        ))
    return tuple(origins)


class PartialSellTests(unittest.TestCase):
    def assertClose(self, value, expected, tolerance="0.000000001"):
        self.assertLessEqual(abs(value - D(expected)), D(tolerance))

    def test_mixed_origin_partial_gain_and_native_fee(self):
        preview = calculate_partial_sell(base_sell(), mixed_origins())
        self.assertEqual(preview.status, "SHADOW_PREVIEW_ONLY")
        self.assertEqual(preview.quantity_remaining, D("75"))
        self.assertEqual(preview.basis_remaining_thb, D("2250"))
        self.assertClose(preview.returned_principal_native, "25")
        self.assertClose(preview.realized_profit_native, "4.5")
        self.assertEqual(preview.realized_profit_origin_asset, "TTWO")
        self.assertEqual(preview.realized_loss_thb, 0)
        self.assertEqual([x.origin_class for x in preview.dispositions],
                         ["FRESH_CAPITAL", "REALIZED_PROFIT", "LEGACY_UNKNOWN"])
        self.assertEqual([x.origin_asset for x in preview.dispositions], [None, "NVDA", None])
        self.assertEqual([x.returned_principal_native for x in preview.dispositions],
                         [D("5"), D("15"), D("5")])
        self.assertEqual([x.surviving_basis_thb for x in preview.dispositions],
                         [D("450"), D("1350"), D("450")])
        self.assertEqual([x.surviving_invested_native for x in preview.dispositions],
                         [D("15"), D("45"), D("15")])
        self.assertEqual(sum(x.returned_principal_native for x in preview.dispositions)
                         + preview.realized_profit_native, D("29.5"))

    def test_full_sell_zeroes_exposure_preserving_proportions(self):
        sell = base_sell(sell_quantity=D("100"), disposed_basis_thb=D("3000"),
                         gross_proceeds_native=D("130"), fee_native=D("1"),
                         net_proceeds_native=D("129"), net_cash_flow_thb=D("3870"),
                         realized_pnl_thb=D("870"))
        p = calculate_partial_sell(sell, mixed_origins())
        self.assertEqual(p.quantity_remaining, 0)
        self.assertEqual(p.basis_remaining_thb, 0)
        self.assertTrue(all(x.surviving_basis_thb == 0 and
                            x.surviving_invested_native == 0 for x in p.dispositions))
        self.assertClose(p.returned_principal_native, "100")
        self.assertClose(p.realized_profit_native, "29")

    def test_loss_haircuts_returned_cash_no_fabricated_profit(self):
        sell = base_sell(sell_quantity=D("50"), disposed_basis_thb=D("1500"),
                         gross_proceeds_native=D("31"), fee_native=D("1"),
                         net_proceeds_native=D("30"), net_cash_flow_thb=D("900"),
                         realized_pnl_thb=D("-600"))
        p = calculate_partial_sell(sell, mixed_origins())
        self.assertEqual(p.realized_profit_native, 0)
        self.assertEqual(p.realized_profit_origin_asset, None)
        self.assertEqual(p.realized_loss_thb, D("600"))
        self.assertClose(p.returned_principal_native, "30")
        self.assertEqual([x.returned_principal_native for x in p.dispositions],
                         [D("6"), D("18"), D("6")])
        self.assertEqual(p.basis_remaining_thb, D("1500"))
        self.assertEqual(sum(x.returned_principal_native for x in p.dispositions), D("30"))

    def test_zero_proceeds_full_loss(self):
        sell = base_sell(sell_quantity=D("100"), disposed_basis_thb=D("3000"),
                         gross_proceeds_native=D("0"), fee_native=D("0"),
                         net_proceeds_native=D("0"), net_cash_flow_thb=D("0"),
                         realized_pnl_thb=D("-3000"))
        p = calculate_partial_sell(sell, mixed_origins())
        self.assertEqual(p.returned_principal_native, 0)
        self.assertEqual(p.realized_profit_native, 0)
        self.assertTrue(all(x.returned_principal_native == 0 for x in p.dispositions))

    def test_fee_reduces_profit_to_zero_and_can_create_loss(self):
        # Gross native $26 would return $1 profit before a $2 charge; net $24 loses $1.
        sell = base_sell(gross_proceeds_native=D("26"), fee_native=D("2"),
                         net_proceeds_native=D("24"), net_cash_flow_thb=D("720"),
                         realized_pnl_thb=D("-30"))
        p = calculate_partial_sell(sell, mixed_origins())
        self.assertEqual(p.realized_profit_native, 0)
        self.assertEqual(p.realized_loss_thb, D("30"))
        self.assertEqual(p.returned_principal_native, D("24"))

    def test_fx_only_thb_realized_gain_uses_ledger_not_native_cost_shortcut(self):
        origin = InvestedOrigin("A", "LOT-A", "Best", "TTWO", "USD",
                                "LEGACY_UNKNOWN", None, D("100"), D("3000"))
        sell = base_sell(sell_quantity=D("100"), disposed_basis_thb=D("3000"),
                         net_proceeds_native=D("100"), net_cash_flow_thb=D("3500"),
                         realized_pnl_thb=D("500"), sell_fx_thb_per_native=D("35"),
                         gross_proceeds_native=D("100"), fee_native=D("0"))
        p = calculate_partial_sell(sell, (origin,))
        self.assertClose(p.realized_profit_native, str(D("500") / D("35")))
        self.assertClose(p.returned_principal_native, str(D("3000") / D("35")))
        self.assertClose(p.returned_principal_native + p.realized_profit_native, "100")
        self.assertEqual(p.dispositions[0].returned_principal_thb, D("3000"))

    def test_usdt_native_is_isolated_and_not_assumed_usd(self):
        o = replace(mixed_origins()[0], currency="USDT")
        single = base_sell(asset="TTWO", currency="USDT", basis_before_thb=D("600"),
                           disposed_basis_thb=D("150"), quantity_before=D("20"),
                           sell_quantity=D("5"), gross_proceeds_native=D("6"),
                           fee_native=D("0"), net_proceeds_native=D("6"),
                           net_cash_flow_thb=D("180"), realized_pnl_thb=D("30"))
        self.assertEqual(calculate_partial_sell(single, (o,)).currency, "USDT")
        with self.assertRaises(LineageCalculationError):
            calculate_partial_sell(replace(single, currency="USD"), (o,))

    def test_poor_quality_or_mismatched_ledger_fails_closed(self):
        broken = (
            dict(sell_quantity=D("101")), dict(sell_quantity=D("0")),
            dict(sell_quantity=D("10")), dict(disposed_basis_thb=D("760")),
            dict(realized_pnl_thb=D("140")), dict(net_cash_flow_thb=D("900")),
            dict(sell_fx_thb_per_native=D("0")), dict(net_proceeds_native=D("-1")),
            dict(gross_proceeds_native=D("31")), dict(fee_native=D("-1")),
            dict(fee_native=None), dict(source_id=""),
        )
        for change in broken:
            with self.subTest(change=change), self.assertRaises(LineageCalculationError):
                calculate_partial_sell(base_sell(**change), mixed_origins())

    def test_account_asset_and_currency_boundaries(self):
        for change in (dict(account="Mom"), dict(asset="NVDA"), dict(currency="USDT")):
            origins = (replace(mixed_origins()[0], **change),) + mixed_origins()[1:]
            with self.subTest(change=change), self.assertRaises(LineageCalculationError):
                calculate_partial_sell(base_sell(), origins)

    def test_negative_missing_duplicate_and_unknown_origins_fail_closed(self):
        originals = mixed_origins()
        failures = (
            tuple(), originals + (originals[0],),
            (replace(originals[0], thb_remaining=D("-1")),) + originals[1:],
            (replace(originals[0], native_remaining=D("-1")),) + originals[1:],
            (replace(originals[0], origin_class="MADE_UP"),) + originals[1:],
            (replace(originals[0], thb_remaining=D("50")),) + originals[1:],
        )
        for origins in failures:
            with self.subTest(origins=origins), self.assertRaises(LineageCalculationError):
                calculate_partial_sell(base_sell(), origins)

    def test_fails_closed_for_small_overdraw_even_if_within_reconciliation_tolerance(self):
        sell = base_sell(sell_quantity=D("100"), disposed_basis_thb=D("3000.01"),
                         gross_proceeds_native=D("100"), fee_native=D("0"),
                         net_proceeds_native=D("100"), net_cash_flow_thb=D("3000"),
                         realized_pnl_thb=D("-0.01"))
        with self.assertRaises(LineageCalculationError):
            calculate_partial_sell(sell, mixed_origins())

    def test_deterministic_for_same_inputs_independent_of_origin_order(self):
        original = mixed_origins()
        self.assertEqual(calculate_partial_sell(base_sell(), original),
                         calculate_partial_sell(base_sell(), tuple(reversed(original))))
        self.assertEqual(original[0].native_remaining, D("20"))
        self.assertEqual(original[0].thb_remaining, D("600"))

    def test_live_reference_case_frozen_ledger_src_0030_no_sheet_write(self):
        # Frozen source values from read-only Phase 1/SRC-0030; opening pre-SELL
        # exposure represented as Unknown, not asserted to be fresh/profit.
        before_qty = D("12.3056061")
        before_basis = D("55693.015595350305")
        disposed = D("9051.649328406555")
        sell = CanonicalSell(
            "SRC-0030", "Best", "NVDA", "USD", before_qty, D("2"),
            before_basis, disposed, D("481.30"), D("16184.43445"),
            D("7132.785121593446"), D("33.6265"),
            D("481.32"), D("0.02"),
        )
        origin = InvestedOrigin("OPEN-NVDA", "LOT-OPEN-NVDA", "Best", "NVDA",
                                "USD", "LEGACY_UNKNOWN", None,
                                D("1700"), before_basis)
        preview = calculate_partial_sell(sell, (origin,))
        self.assertClose(preview.basis_remaining_thb, "46641.36626694375", "0.00001")
        self.assertClose(preview.returned_principal_native
                         + preview.realized_profit_native, "481.30")
        self.assertEqual(preview.quantity_remaining, D("10.3056061"))
        self.assertEqual(preview.status, "SHADOW_PREVIEW_ONLY")


if __name__ == "__main__":
    unittest.main()
