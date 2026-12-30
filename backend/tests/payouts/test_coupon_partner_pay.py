"""A coupon or V Coins never changes what the partner gets.

Row G9 of `docs/coupons-vcoins/README.md` section 3: the partners of A2, B1, C2, D1 and E1.
"""

from datetime import timedelta
from pathlib import Path
from typing import Any

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

import apps.payouts
from apps.carts.models import Quote
from apps.catalog.models import Category, Service, ServiceVariant, Subcategory
from apps.commerce.models import PaymentAttempt
from apps.commerce.providers import FakePaymentProvider
from apps.fulfilment.completion import confirm_completion, submit_completion
from apps.fulfilment.models import WorkTask
from apps.identity.models import User
from apps.partners.models import PartnerProfile
from apps.payouts.models import PartnerLedgerEntry
from apps.payouts.services import settle_rental_earning
from apps.rental.models import AssetReservation, RentalAsset, RentalBooking, RentalDeposit
from apps.requirements import booking_fees
from apps.requirements.access import settlement
from apps.requirements.access.visit_plans import _create_shares
from apps.requirements.engagements.funding import complete_stage_funding
from apps.requirements.models import (
    BookingFee,
    Engagement,
    EngagementStage,
    M2AccessPrice,
    RateCard,
    RateCardBooking,
    VendorInvitation,
    VisitPlan,
)
from tests.fulfilment.test_completion import _in_progress_booking
from tests.fulfilment.test_completion_settles_earnings import _all_outcomes, _entries
from tests.requirements.conftest import (  # noqa: F401 - `world` is a fixture
    M2World,
    draft_requirement,
    submitted_requirement,
    world,
)


def _discounts(*, coupon: int, coins: int = 0) -> dict[str, int]:
    """The funding columns of a payment. One coin is worth 10 paise."""
    return {
        "coupon_discount_paise": coupon,
        "coins_burned": coins,
        "coin_discount_paise": coins * 10,
    }


def _paid(purpose: str, amount: int, *, coupon: int, coins: int = 0) -> PaymentAttempt:
    return PaymentAttempt.objects.create(
        purpose=purpose,
        provider=FakePaymentProvider.code,
        status=PaymentAttempt.Status.CAPTURED,
        captured_at=timezone.now(),
        amount_paise=amount,
        **_discounts(coupon=coupon, coins=coins),
    )


@pytest.mark.django_db(transaction=True)
@pytest.mark.usefixtures("partner_gates_open")
def test_a2_a_fixed_price_partner_gets_the_job_less_commission() -> None:
    booked: Any = _in_progress_booking("g9-fixed-price")
    booking = booked.booking
    unit = booking.fulfilment_unit
    tasks = list(WorkTask.objects.filter(booking=booking).order_by("id"))
    assert tasks
    WorkTask.objects.filter(booking=booking).update(amount_paise=0)
    WorkTask.objects.filter(id=tasks[0].id).update(amount_paise=49_900)
    quote = unit.quote_unit.quote
    Quote.objects.filter(id=quote.id).update(
        pricing_policy_snapshot={
            **quote.pricing_policy_snapshot,
            "tax_basis": "EXCLUSIVE",
            "commission_basis_points": 2_000,
            "commission_floor_paise": 2_000,
            "commission_cap_paise": 50_000,
        }
    )
    attempt = PaymentAttempt.objects.filter(allocations__fulfilment_unit=unit).distinct().get()
    PaymentAttempt.objects.filter(id=attempt.id).update(
        amount_paise=57_613, **_discounts(coupon=5_000, coins=1_000)
    )
    attempt.refresh_from_db()
    assert attempt.gateway_amount_paise == 42_613

    submit_completion(
        booking_id=booking.id,
        partner_id=booked.partner.id,
        notes="All done.",
        safety_damage_declared=False,
        outcomes=_all_outcomes(booking, "COMPLETED"),
        expected_version=booking.version,
    )
    booking.refresh_from_db()
    confirm_completion(
        booking_id=booking.id,
        customer_id=booking.customer_id,
        expected_version=booking.version,
    )

    (earning,) = _entries(booking)
    assert (earning.gross_paise, earning.commission_paise, earning.net_paise) == (
        49_900,
        9_980,
        39_920,
    )


@pytest.mark.django_db
def test_b1_each_visiting_pro_gets_their_share_of_a_free_visit_plan(
    world: M2World,  # noqa: F811
) -> None:
    requirement = draft_requirement(
        world=world, archetype=ServiceVariant.BookingArchetype.A5_CUSTOM_PROJECT
    )
    price = M2AccessPrice.objects.create(
        kind=M2AccessPrice.Kind.A5_VISIT_PLAN,
        plan_size=2,
        amount_paise=12_900,
        vendor_payout_basis_points=8_000,
        effective_from=timezone.localdate() - timedelta(days=1),
    )
    attempt = _paid(PaymentAttempt.Purpose.M2_VISIT_PLAN, 12_900, coupon=12_900)
    assert attempt.gateway_amount_paise == 0
    plan = VisitPlan.objects.create(
        requirement=requirement,
        plan_size=2,
        price=price,
        price_paise=12_900,
        vendor_payout_basis_points=8_000,
        payment_attempt=attempt,
        status=VisitPlan.Status.PENDING,
    )

    pros = (world.vendor, world.other_vendor)
    for share, pro in zip(_create_shares(plan), pros, strict=True):
        earned = settlement._earn_share(share=share, partner=pro, reason_code="estimate_delivered")
        assert earned.ledger_entry is not None
        assert earned.ledger_entry.partner_id == pro.id
        assert earned.ledger_entry.net_paise == 5_160


@pytest.mark.django_db(transaction=True)
def test_c2_crew_wages_are_untouched(world: M2World) -> None:  # noqa: F811
    requirement = submitted_requirement(world=world)
    invitation = VendorInvitation.objects.get(requirement=requirement, partner=world.vendor)
    invitation.status = VendorInvitation.Status.ACCEPTED
    invitation.accepted_at = timezone.now()
    invitation.save(update_fields=("status", "accepted_at", "updated_at"))
    rate_card = RateCard.objects.create(
        service_area=world.area,
        skill=world.skill,
        worker_day_wage_paise=60_000,
        supervision_margin_paise=25_000,
        booking_fee_paise=5_000,
        customer_day_rate_paise=90_000,
        standard_day_hours=8,
        overtime_hourly_paise=11_250,
        add_on_rates={},
        inclusions=[],
        effective_from=timezone.localdate() - timedelta(days=1),
    )
    booking = RateCardBooking.objects.create(
        requirement=requirement,
        rate_card=rate_card,
        accepted_invitation=invitation,
        status=RateCardBooking.Status.OFFER_HELD,
        headcount=4,
        days=3,
        day_rate_paise=90_000,
        worker_day_wage_paise=60_000,
        supervision_margin_paise=25_000,
        booking_fee_component_paise=5_000,
        standard_day_hours=8,
        overtime_hourly_paise=11_250,
        add_on_rates={},
        inclusions=[],
        total_customer_paise=1_080_000,
        lead_receipt_paise=1_020_000,
        booking_fee_paise=60_000,
        wave=1,
        hold_expires_at=timezone.now() + timedelta(minutes=15),
    )
    attempt = _paid(PaymentAttempt.Purpose.M2_BOOKING_FEE, 60_000, coupon=10_000, coins=1_000)
    assert attempt.gateway_amount_paise == 40_000
    fee = BookingFee.objects.create(
        booking=booking,
        requirement=requirement,
        invitation=invitation,
        rate_card=rate_card,
        amount_paise=60_000,
        status=BookingFee.Status.PENDING,
        payment_attempt=attempt,
    )

    booking_fees.complete_booking_fee(payment_attempt_id=attempt.id)

    fee.refresh_from_db()
    assert fee.status == BookingFee.Status.ACTIVE
    engagement = Engagement.objects.get(requirement=requirement)
    assert engagement.total_paise == 1_020_000
    assert engagement.terms_snapshot["worker_day_wage_paise"] == 60_000
    assert engagement.terms_snapshot["lead_receipt_paise"] == 1_020_000
    # The Customer's receipt names the coupon; the Partner reads the same one without it.
    for reader, coupon_paise in ((world.customer, 10_000), (world.vendor.user, None)):
        client = APIClient()
        client.force_authenticate(user=reader)
        body = client.get(f"/api/v1/engagements/{engagement.id}/").json()
        receipt = body["access_receipt"]
        assert receipt["amount_paise"] == 60_000
        for summary in (receipt["payment_summary"], body["payment_summary"]):
            shown = summary["coupon_discount_paise"] if summary is not None else None
            assert shown == coupon_paise
    assert not PartnerLedgerEntry.objects.filter(partner=world.vendor).exists()


@pytest.mark.django_db
def test_d1_a_stage_is_funded_at_full_value(world: M2World) -> None:  # noqa: F811
    requirement = draft_requirement(
        world=world, archetype=ServiceVariant.BookingArchetype.A5_CUSTOM_PROJECT
    )
    engagement = Engagement.objects.create(
        requirement=requirement,
        partner=world.vendor,
        customer=world.customer,
        archetype=requirement.archetype,
        commercial_mode=Engagement.CommercialMode.MANAGED_PAYMENT_REQUIRED,
        total_paise=2_000_000,
        tax_basis="UNKNOWN",
        staged_total_paise=2_000_000,
    )
    attempt = _paid(PaymentAttempt.Purpose.M2_STAGE_FUNDING, 2_000_000, coupon=100_000)
    assert attempt.gateway_amount_paise == 1_900_000
    stage = EngagementStage.objects.create(
        engagement=engagement,
        position=1,
        label="Stage 1",
        amount_paise=2_000_000,
        kind=EngagementStage.Kind.WORK,
        funding_state=EngagementStage.FundingState.PENDING,
        payment_attempt=attempt,
    )

    complete_stage_funding(payment_attempt_id=attempt.id)

    stage.refresh_from_db()
    engagement.refresh_from_db()
    assert stage.funding_state == EngagementStage.FundingState.FUNDED
    assert stage.funded_paise == 2_000_000
    assert engagement.funded_total_paise == 2_000_000


def _returned_rental(attempt: PaymentAttempt) -> RentalBooking:
    """A returned rental: rent 1,000, platform fee 100, deposit 2,000."""
    category = Category.objects.create(slug="g9-rentals", name="Rentals")
    subcategory = Subcategory.objects.create(category=category, slug="g9-tools", name="Tools")
    service = Service.objects.create(
        subcategory=subcategory,
        slug="g9-generator",
        name="Generator",
        status=Service.Status.ACTIVE,
    )
    variant = ServiceVariant.objects.create(
        service=service,
        code="g9-generator-rent",
        name="Generator rental",
        pricing_strategy=ServiceVariant.PricingStrategy.FIXED,
        booking_archetype=ServiceVariant.BookingArchetype.A7_RENTAL,
        required_skill_code="rental",
        tax_category_code="rental",
    )
    owner = PartnerProfile.objects.create(
        user=User.objects.create_user(phone_number="+919876500901"),
        display_name="Rental owner",
        default_location_text="Kondapur",
    )
    asset = RentalAsset.objects.create(
        partner=owner,
        variant=variant,
        title="Generator",
        daily_rate_paise=100_000,
        deposit_paise=200_000,
    )
    deposit = RentalDeposit.objects.create(
        amount_paise=200_000, status=RentalDeposit.Status.HELD, payment_attempt=attempt
    )
    start_date = timezone.localdate() + timedelta(days=1)
    return RentalBooking.objects.create(
        asset=asset,
        customer=User.objects.create_user(phone_number="+919876500902"),
        deposit=deposit,
        reservation=AssetReservation.objects.create(
            asset=asset, start_date=start_date, end_date=start_date
        ),
        start_date=start_date,
        end_date=start_date,
        price_paise=100_000,
        platform_fee_percent=10,
        platform_fee_paise=10_000,
        status=RentalBooking.Status.RETURNED,
    )


@pytest.mark.django_db
def test_e1_a_rental_owner_gets_the_whole_rent() -> None:
    attempt = _paid(PaymentAttempt.Purpose.A7_RENTAL_BOOKING, 310_000, coupon=10_000, coins=2_000)
    assert attempt.gateway_amount_paise == 280_000
    booking = _returned_rental(attempt)

    earning = settle_rental_earning(rental_booking_id=booking.id)

    assert earning is not None
    assert (earning.gross_paise, earning.commission_paise, earning.net_paise) == (
        100_000,
        0,
        100_000,
    )


def test_no_payout_code_reads_the_amount_left_after_discounts() -> None:
    sources = [*Path(apps.payouts.__path__[0]).rglob("*.py"), Path(settlement.__file__)]
    offenders = [str(path) for path in sources if "gateway_amount_paise" in path.read_text("utf-8")]
    assert offenders == []
