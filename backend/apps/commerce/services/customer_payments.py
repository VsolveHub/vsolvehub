"""The one list of customer payments that can take a coupon or V Coins.

Brief: `docs/coupons-vcoins/README.md` §2.10. The coupon preview, payment start, refunds and
reports all read this list, and none of them repeats it. A purpose that is not in the list takes
neither: wallet top-ups, deposits, partner and employer plans, ride fares and stays.
"""

from collections.abc import Callable, Collection, Iterable, Mapping
from dataclasses import dataclass
from datetime import date
from enum import StrEnum
from typing import Any
from uuid import UUID

from django.utils import timezone

from apps.assignments.models import Reservation
from apps.carts.models import CheckoutSession, QuoteLine
from apps.catalog.models import ServiceVariant
from apps.commerce.models import PaymentAttempt
from apps.fulfilment.models import PriceRevision, ScopeAmendment, ScopeAmendmentLine
from apps.identity.models import User
from apps.loyalty.models import BookingType, PaymentKind
from apps.partners.models import PartnerProfile
from apps.rental.models import RentalAsset, RentalBooking
from apps.requirements.models import (
    BookingFee,
    CustomerRequirement,
    EngagementAmendment,
    EngagementStage,
    QuoteUnlock,
    RateCardBooking,
    SiteVisit,
    VisitPlan,
)


@dataclass(frozen=True)
class FundingRequest:
    """What the customer asked to pay with, besides money: a coupon code and V Coins."""

    coupon_code: str = ""
    coin_burn_amount: int = 0
    #: The "To pay" the client showed the customer, from the payment preview. Not a way to pay,
    #: so it does not make the request truthy.
    expected_to_pay_paise: int | None = None

    def __bool__(self) -> bool:
        return bool(self.coupon_code or self.coin_burn_amount)

    def idempotency_payload(self) -> dict[str, object]:
        """Added to a command's idempotency payload. Empty when neither was asked for, so
        requests from clients that predate coupons hash as they always did."""
        payload: dict[str, object] = {}
        if self:
            payload = {"coupon_code": self.coupon_code, "coin_burn_amount": self.coin_burn_amount}
        if self.expected_to_pay_paise is not None:
            payload["expected_to_pay_paise"] = self.expected_to_pay_paise
        return payload


NO_FUNDING = FundingRequest()


@dataclass(frozen=True)
class CustomerPaymentRule:
    #: `None` only for a payment no coupon can ever target (the quote unlock), so it has no
    #: booking type to tick.
    booking_type: BookingType | None
    kind: PaymentKind | None
    coupon_allowed: bool
    coins_allowed: bool


_P = PaymentAttempt.Purpose

CUSTOMER_PAYMENTS: dict[str, CustomerPaymentRule] = {
    _P.BOOKING_GROUP: CustomerPaymentRule(
        BookingType.FIXED_PRICE, PaymentKind.BOOKING, coupon_allowed=True, coins_allowed=True
    ),
    _P.SCOPE_AMENDMENT_REVISION: CustomerPaymentRule(
        BookingType.FIXED_PRICE, PaymentKind.EXTRA_WORK, coupon_allowed=True, coins_allowed=True
    ),
    _P.M2_BOOKING_FEE: CustomerPaymentRule(
        BookingType.CREW, PaymentKind.BOOKING_FEE, coupon_allowed=True, coins_allowed=True
    ),
    _P.M2_QUOTE_UNLOCK: CustomerPaymentRule(None, None, coupon_allowed=False, coins_allowed=True),
    _P.M2_VISIT_PLAN: CustomerPaymentRule(
        BookingType.PROJECT, PaymentKind.VISIT_PLAN, coupon_allowed=True, coins_allowed=True
    ),
    _P.M2_STAGE_FUNDING: CustomerPaymentRule(
        BookingType.PROJECT, PaymentKind.STAGE_PAYMENT, coupon_allowed=True, coins_allowed=True
    ),
    _P.M2_MATERIAL_ADVANCE: CustomerPaymentRule(
        BookingType.PROJECT, PaymentKind.MATERIAL_ADVANCE, coupon_allowed=True, coins_allowed=True
    ),
    _P.M2_SCOPE_AMENDMENT: CustomerPaymentRule(
        BookingType.PROJECT, PaymentKind.EXTRA_WORK, coupon_allowed=True, coins_allowed=True
    ),
    # The rental charge is rent + platform fee + deposit (+ transport). The coupon works on the
    # rent only and the coins on everything except the deposit; those bases come from the
    # rental's own amounts, not from this table.
    _P.A7_RENTAL_BOOKING: CustomerPaymentRule(
        BookingType.RENTAL, PaymentKind.RENT, coupon_allowed=True, coins_allowed=True
    ),
    # Seats on a shared ride. The fare is the driver's, so both come off the platform fee only.
    _P.SHARED_TRIP: CustomerPaymentRule(
        BookingType.SHARED_TRIP, PaymentKind.PLATFORM_FEE, coupon_allowed=True, coins_allowed=True
    ),
}


def customer_payment_rule(purpose: str) -> CustomerPaymentRule | None:
    """The rule for a purpose, or `None` when it takes neither a coupon nor V Coins."""
    return CUSTOMER_PAYMENTS.get(purpose)


def coupon_allowed(purpose: str) -> bool:
    rule = CUSTOMER_PAYMENTS.get(purpose)
    return rule is not None and rule.coupon_allowed


def coins_allowed(purpose: str) -> bool:
    rule = CUSTOMER_PAYMENTS.get(purpose)
    return rule is not None and rule.coins_allowed


# ---------------------------------------------------------------------------
# What one payment is made of, read from its reference before an attempt exists.
#
# These only read amounts, categories and partners. Whether the payment may start at all
# (state, holds, expiry) stays with that payment's own start function.
# ---------------------------------------------------------------------------


class ReferenceKind(StrEnum):
    """How a client names the payment it is about to make: the id its start endpoint takes."""

    CHECKOUT = "CHECKOUT"
    PLAN_QUOTE = "PLAN_QUOTE"
    SCOPE_AMENDMENT = "SCOPE_AMENDMENT"
    CREW_BOOKING_FEE = "CREW_BOOKING_FEE"  # requirement id
    QUOTE_UNLOCK = "QUOTE_UNLOCK"  # requirement id
    VISIT_PLAN = "VISIT_PLAN"  # requirement id
    STAGE = "STAGE"
    ENGAGEMENT_AMENDMENT = "ENGAGEMENT_AMENDMENT"
    RENTAL_BOOKING = "RENTAL_BOOKING"
    #: The same booking id, for a customer who collects it instead of taking the delivery price.
    RENTAL_BOOKING_COLLECT = "RENTAL_BOOKING_COLLECT"
    SHARED_TRIP = "SHARED_TRIP"  # shared booking id


@dataclass(frozen=True)
class DiscountPart:
    """An amount a coupon may come off, if the coupon covers every category listed."""

    category_ids: frozenset[UUID]
    amount_paise: int


@dataclass(frozen=True)
class PriceLine:
    """One line of the bill, as the Customer reads it before paying."""

    code: str
    label: str
    amount_paise: int


@dataclass(frozen=True)
class CustomerPayment:
    purpose: str
    #: The whole charge, before any coupon, coins or wallet.
    amount_paise: int
    #: The part of the charge that comes back as cash. No coupon or coins ever come off it.
    deposit_paise: int
    #: Empty when nothing in this payment can take a coupon.
    discount_parts: tuple[DiscountPart, ...]
    #: Phone numbers of the partners on this payment, for the self-booking check.
    partner_phones: frozenset[str]
    #: What the charge is made of, when it is more than one thing. They add up to it.
    lines: tuple[PriceLine, ...] = ()

    @property
    def coin_base_paise(self) -> int:
        """What coins may be spent on, before the coupon is taken off."""
        return self.amount_paise - self.deposit_paise

    def discount_base_paise(self, covered: Collection[UUID] | None) -> int:
        """What a coupon is worked out on. `covered=None` means "All categories"."""
        return sum(
            part.amount_paise
            for part in self.discount_parts
            if covered is None or part.category_ids <= set(covered)
        )


def _category_of(variant_id: UUID) -> UUID:
    category_id: UUID = ServiceVariant.objects.values_list(
        "service__subcategory__category_id", flat=True
    ).get(id=variant_id)
    return category_id


def _whole_amount(amount_paise: int, variant_id: UUID) -> tuple[DiscountPart, ...]:
    return (DiscountPart(frozenset({_category_of(variant_id)}), amount_paise),)


def _phones(partner_ids: Iterable[UUID | None]) -> frozenset[str]:
    ids = {partner_id for partner_id in partner_ids if partner_id is not None}
    if not ids:
        return frozenset()
    return frozenset(
        PartnerProfile.objects.filter(id__in=ids).values_list("user__phone_number", flat=True)
    )


def _checkout(reference_id: UUID, customer: User) -> CustomerPayment:
    checkout = CheckoutSession.objects.select_related("quote").get(
        id=reference_id, customer=customer
    )
    parts = quote_discount_parts(quote_id=checkout.quote_id)

    reservations = Reservation.objects.filter(
        status__in=(Reservation.Status.TENTATIVE, Reservation.Status.CONFIRMED)
    )
    partner_ids = set(
        reservations.filter(checkout_id=checkout.id).values_list("partner_id", flat=True)
    )
    if checkout.booking_group_id is not None:
        partner_ids |= set(
            reservations.filter(
                fulfilment_unit__booking_group_id=checkout.booking_group_id
            ).values_list("partner_id", flat=True)
        )
    return CustomerPayment(
        purpose=PaymentAttempt.Purpose.BOOKING_GROUP,
        amount_paise=checkout.quote.total_paise,
        deposit_paise=0,
        discount_parts=tuple(parts),
        partner_phones=_phones(partner_ids),
    )


def _plan_quote(reference_id: UUID, customer: User) -> CustomerPayment:
    from apps.carts.models import Quote  # noqa: PLC0415

    quote = Quote.objects.select_related("fulfilment_plan__plan_set__cart").get(
        id=reference_id,
        fulfilment_plan__plan_set__cart__customer=customer,
        fulfilment_plan__isnull=False,
    )
    plan = quote.fulfilment_plan
    if plan is None:
        raise ValueError("The quote is not a group booking quote.")
    if (
        quote.status != Quote.Status.ACTIVE
        or quote.expires_at <= timezone.now()
        or quote.cart_version != plan.plan_set.cart.version
    ):
        raise ValueError("Choose a fresh active booking quote before viewing or applying offers.")
    return CustomerPayment(
        purpose=PaymentAttempt.Purpose.BOOKING_GROUP,
        amount_paise=quote.total_paise,
        deposit_paise=0,
        discount_parts=quote_discount_parts(quote_id=quote.id),
        partner_phones=frozenset(),
    )


def quote_discount_parts(*, quote_id: UUID) -> tuple[DiscountPart, ...]:
    """The fixed-price discount base shared by a plan quote and its later checkout."""
    lines = list(
        QuoteLine.objects.filter(
            quote_unit__quote_id=quote_id,
            kind__in=(QuoteLine.Kind.SERVICE, QuoteLine.Kind.MINIMUM_VISIT_ADJUSTMENT),
        ).values_list(
            "quote_unit_id",
            "kind",
            "amount_paise",
            "plan_unit_item__cart_item__variant__service__subcategory__category_id",
        )
    )
    parts: list[DiscountPart] = []
    visit_categories: dict[UUID, set[UUID]] = {}
    for unit_id, kind, amount, category_id in lines:
        if kind == QuoteLine.Kind.SERVICE:
            if category_id is None:
                raise ValueError(f"Quote {quote_id} has a service line with no category.")
            parts.append(DiscountPart(frozenset({category_id}), amount))
            visit_categories.setdefault(unit_id, set()).add(category_id)
    for unit_id, kind, amount, _ in lines:
        if kind == QuoteLine.Kind.MINIMUM_VISIT_ADJUSTMENT:
            parts.append(DiscountPart(frozenset(visit_categories[unit_id]), amount))
    return tuple(parts)


def _scope_amendment(reference_id: UUID, customer: User) -> CustomerPayment:
    amendment = ScopeAmendment.objects.select_related("booking").get(
        id=reference_id, booking__customer=customer
    )
    lines = list(amendment.lines.filter(kind=ScopeAmendmentLine.Kind.TASK))
    categories: dict[UUID, UUID] = dict(
        ServiceVariant.objects.filter(
            id__in={line.snapshot["variant_id"] for line in lines}
        ).values_list("id", "service__subcategory__category_id")
    )
    parts = []
    for line in lines:
        category_id = categories.get(UUID(str(line.snapshot["variant_id"])))
        if category_id is None:
            raise ValueError(f"Scope amendment line {line.id} has no service category.")
        parts.append(DiscountPart(frozenset({category_id}), line.amount_paise))
    return CustomerPayment(
        purpose=PaymentAttempt.Purpose.SCOPE_AMENDMENT_REVISION,
        amount_paise=amendment.total_paise,
        deposit_paise=0,
        discount_parts=tuple(parts),
        partner_phones=_phones([amendment.proposed_by_id]),
    )


def _crew_booking_fee(reference_id: UUID, customer: User) -> CustomerPayment:
    booking = RateCardBooking.objects.select_related("requirement", "accepted_invitation").get(
        requirement_id=reference_id, requirement__customer=customer
    )
    lead = booking.accepted_invitation
    return CustomerPayment(
        purpose=PaymentAttempt.Purpose.M2_BOOKING_FEE,
        amount_paise=booking.booking_fee_paise,
        deposit_paise=0,
        discount_parts=_whole_amount(booking.booking_fee_paise, booking.requirement.variant_id),
        partner_phones=_phones([lead.partner_id if lead is not None else None]),
    )


def _quote_unlock(reference_id: UUID, customer: User) -> CustomerPayment:
    from apps.requirements import pricing  # noqa: PLC0415

    CustomerRequirement.objects.get(id=reference_id, customer=customer)
    return CustomerPayment(
        purpose=PaymentAttempt.Purpose.M2_QUOTE_UNLOCK,
        amount_paise=pricing.unlock_price().amount_paise,
        deposit_paise=0,
        discount_parts=(),
        partner_phones=frozenset(),
    )


def _visit_plan(reference_id: UUID, customer: User) -> CustomerPayment:
    plan = VisitPlan.objects.select_related("requirement").get(
        requirement_id=reference_id, requirement__customer=customer
    )
    amount_paise = plan.chargeable_paise
    held = SiteVisit.objects.filter(
        requirement_id=reference_id,
        status=SiteVisit.Status.REQUESTED,
        plan_share__isnull=False,
    )
    return CustomerPayment(
        purpose=PaymentAttempt.Purpose.M2_VISIT_PLAN,
        amount_paise=amount_paise,
        deposit_paise=0,
        discount_parts=_whole_amount(amount_paise, plan.requirement.variant_id),
        partner_phones=_phones(held.values_list("invitation__partner_id", flat=True)),
    )


def _stage(reference_id: UUID, customer: User) -> CustomerPayment:
    stage = EngagementStage.objects.select_related("engagement__requirement").get(
        id=reference_id, engagement__customer=customer
    )
    return CustomerPayment(
        purpose=(
            PaymentAttempt.Purpose.M2_MATERIAL_ADVANCE
            if stage.kind == EngagementStage.Kind.MATERIAL_ADVANCE
            else PaymentAttempt.Purpose.M2_STAGE_FUNDING
        ),
        amount_paise=stage.amount_paise,
        deposit_paise=0,
        discount_parts=_whole_amount(stage.amount_paise, stage.engagement.requirement.variant_id),
        partner_phones=_phones([stage.engagement.partner_id]),
    )


def _engagement_amendment(reference_id: UUID, customer: User) -> CustomerPayment:
    link = EngagementAmendment.objects.select_related("engagement__requirement").get(
        id=reference_id, engagement__customer=customer
    )
    if link.delta_paise <= 0:
        raise ValueError(f"Engagement amendment {link.id} has nothing to pay.")
    return CustomerPayment(
        purpose=PaymentAttempt.Purpose.M2_SCOPE_AMENDMENT,
        amount_paise=link.delta_paise,
        deposit_paise=0,
        discount_parts=_whole_amount(link.delta_paise, link.engagement.requirement.variant_id),
        partner_phones=_phones([link.engagement.partner_id]),
    )


def rental_price_lines(
    *, rent_paise: int, fee_paise: int, transport_paise: int, deposit_paise: int
) -> tuple[PriceLine, ...]:
    lines = (
        PriceLine("rent", "Rent", rent_paise),
        PriceLine("platform_fee", "Platform fee", fee_paise),
        PriceLine("transport", "Transport", transport_paise),
        PriceLine("deposit", "Refundable deposit", deposit_paise),
    )
    return tuple(line for line in lines if line.amount_paise)


def _rental_booking(
    reference_id: UUID, customer: User, *, with_quote: bool = True
) -> CustomerPayment:
    from apps.rental.models import RentalTransportRequest  # noqa: PLC0415
    from apps.rental.services import booking_amount_due  # noqa: PLC0415

    booking = RentalBooking.objects.select_related("asset", "deposit").get(
        id=reference_id, customer=customer
    )
    amount_paise = booking_amount_due(booking)
    if with_quote and booking.status == RentalBooking.Status.AWAITING_TRANSPORT_QUOTE:
        # The owner's price joins the booking only on accept, but the customer is shown the
        # total they would pay by accepting it.
        quote_paise = (
            RentalTransportRequest.objects.filter(
                booking_id=booking.id, status=RentalTransportRequest.Status.QUOTED
            )
            .values_list("quote_paise", flat=True)
            .first()
        )
        amount_paise += int(quote_paise or 0)
    rent_paise = int(booking.price_paise)
    fee_paise = int(booking.platform_fee_paise)
    deposit_paise = int(booking.deposit.amount_paise) if booking.deposit_id else 0
    return CustomerPayment(
        purpose=PaymentAttempt.Purpose.A7_RENTAL_BOOKING,
        amount_paise=amount_paise,
        deposit_paise=deposit_paise,
        lines=rental_price_lines(
            rent_paise=rent_paise,
            fee_paise=fee_paise,
            transport_paise=amount_paise - rent_paise - fee_paise - deposit_paise,
            deposit_paise=deposit_paise,
        ),
        discount_parts=_whole_amount(int(booking.price_paise), booking.asset.variant_id),
        partner_phones=_phones([booking.asset.partner_id]),
    )


def _rental_booking_collect(reference_id: UUID, customer: User) -> CustomerPayment:
    return _rental_booking(reference_id, customer, with_quote=False)


def _shared_trip(reference_id: UUID, customer: User) -> CustomerPayment:
    from apps.shared_trips.models import SharedBooking  # noqa: PLC0415

    booking = SharedBooking.objects.select_related("ride").get(id=reference_id, rider=customer)
    return CustomerPayment(
        purpose=PaymentAttempt.Purpose.SHARED_TRIP,
        amount_paise=booking.total_paise,
        # The fare belongs to the driver and can come back as cash, so nothing comes off it.
        deposit_paise=booking.fare_paise,
        discount_parts=(DiscountPart(frozenset(), booking.platform_fee_paise),),
        partner_phones=_phones([booking.ride.driver_id]),
        lines=(
            PriceLine("fare", "Fare", booking.fare_paise),
            PriceLine("platform_fee", "Platform fee", booking.platform_fee_paise),
        ),
    )


_LOADERS: dict[ReferenceKind, Callable[[UUID, User], CustomerPayment]] = {
    ReferenceKind.CHECKOUT: _checkout,
    ReferenceKind.PLAN_QUOTE: _plan_quote,
    ReferenceKind.SCOPE_AMENDMENT: _scope_amendment,
    ReferenceKind.CREW_BOOKING_FEE: _crew_booking_fee,
    ReferenceKind.QUOTE_UNLOCK: _quote_unlock,
    ReferenceKind.VISIT_PLAN: _visit_plan,
    ReferenceKind.STAGE: _stage,
    ReferenceKind.ENGAGEMENT_AMENDMENT: _engagement_amendment,
    ReferenceKind.RENTAL_BOOKING: _rental_booking,
    ReferenceKind.RENTAL_BOOKING_COLLECT: _rental_booking_collect,
    ReferenceKind.SHARED_TRIP: _shared_trip,
}


def load_customer_payment(
    *, kind: ReferenceKind, reference_id: UUID, customer: User
) -> CustomerPayment:
    """Describe the payment behind a reference.

    Every lookup is scoped to `customer`: somebody else's id raises the model's `DoesNotExist`,
    exactly like an id that does not exist.
    """
    return _LOADERS[kind](reference_id, customer)


#: A payment that was started and can still be paid.
OPEN_ATTEMPT_STATUSES = (
    PaymentAttempt.Status.PROVIDER_PENDING,
    PaymentAttempt.Status.CREATED,
    PaymentAttempt.Status.AUTHORIZED,
)


def _attempt_ids(kind: ReferenceKind, reference_id: UUID) -> Any:
    """The attempt ids a reference's own rows point at, as a subquery."""
    if kind == ReferenceKind.CHECKOUT:
        return PaymentAttempt.objects.filter(checkout_id=reference_id).values("id")
    if kind == ReferenceKind.PLAN_QUOTE:
        return PaymentAttempt.objects.none().values("id")
    rows: Any = {
        ReferenceKind.SCOPE_AMENDMENT: PriceRevision.objects.filter(amendment_id=reference_id),
        ReferenceKind.CREW_BOOKING_FEE: BookingFee.objects.filter(requirement_id=reference_id),
        ReferenceKind.QUOTE_UNLOCK: QuoteUnlock.objects.filter(requirement_id=reference_id),
        ReferenceKind.VISIT_PLAN: VisitPlan.objects.filter(requirement_id=reference_id),
        ReferenceKind.STAGE: EngagementStage.objects.filter(id=reference_id),
        ReferenceKind.ENGAGEMENT_AMENDMENT: EngagementAmendment.objects.filter(id=reference_id),
    }.get(kind)
    if kind == ReferenceKind.SHARED_TRIP:
        from apps.shared_trips.models import SharedBooking  # noqa: PLC0415

        rows = SharedBooking.objects.filter(id=reference_id)
    if rows is not None:
        return rows.values("payment_attempt_id")
    return RentalBooking.objects.filter(id=reference_id).values("deposit__payment_attempt_id")


def open_payment_attempt(*, kind: ReferenceKind, reference_id: UUID) -> PaymentAttempt | None:
    """The payment already started for this reference, if it can still be paid.

    Call it after `load_customer_payment`, which is what checks the reference is the customer's.
    """
    return (
        PaymentAttempt.objects.filter(
            id__in=_attempt_ids(kind, reference_id), status__in=OPEN_ATTEMPT_STATUSES
        )
        .order_by("-created_at")
        .first()
    )


def load_self_pickup_rental_payment(
    *, asset_id: UUID, start_date: date, end_date: date, quantity: int
) -> CustomerPayment:
    """The same, for a self-pickup rental the customer has not booked yet.

    Priced the way `rental.services.create_booking` prices it.
    """
    from apps.rental.services import (  # noqa: PLC0415
        current_platform_fee_percent,
        rental_platform_fee_paise,
    )

    if end_date <= start_date or quantity < 1:
        raise ValueError("A rental needs an end date after its start date and a quantity.")
    asset = RentalAsset.objects.get(id=asset_id)
    if asset.public_state != "PUBLISHED":
        # An item nobody can book has no price to show.
        raise RentalAsset.DoesNotExist
    rent_paise = asset.daily_rate_paise * (end_date - start_date).days * quantity
    fee_paise = rental_platform_fee_paise(rent_paise, current_platform_fee_percent())
    deposit_paise = asset.deposit_paise * quantity
    return CustomerPayment(
        purpose=PaymentAttempt.Purpose.A7_RENTAL_BOOKING,
        amount_paise=rent_paise + fee_paise + deposit_paise,
        deposit_paise=deposit_paise,
        lines=rental_price_lines(
            rent_paise=rent_paise,
            fee_paise=fee_paise,
            transport_paise=0,
            deposit_paise=deposit_paise,
        ),
        discount_parts=_whole_amount(rent_paise, asset.variant_id),
        partner_phones=_phones([asset.partner_id]),
    )


#: Names a self-pickup rental, which has no booking yet and so no `ReferenceKind`.
SELF_PICKUP_RENTAL = "SELF_PICKUP_RENTAL"


def load_requested_payment(
    data: Mapping[str, Any], *, customer: User
) -> tuple[CustomerPayment, PaymentAttempt | None]:
    """The payment a validated `PaymentReferenceSerializer` names, and its open attempt if any."""
    if data["kind"] == SELF_PICKUP_RENTAL:
        payment = load_self_pickup_rental_payment(
            asset_id=data["asset_id"],
            start_date=data["start_date"],
            end_date=data["end_date"],
            quantity=data["quantity"],
        )
        return payment, None
    kind = ReferenceKind(data["kind"])
    reference_id: UUID = data["reference_id"]
    payment = load_customer_payment(kind=kind, reference_id=reference_id, customer=customer)
    return payment, open_payment_attempt(kind=kind, reference_id=reference_id)


def booking_references_for_attempts(attempt_ids: Collection[UUID]) -> dict[UUID, tuple[str, UUID]]:
    """What each payment is for, as (kind, id), so Operations can open the booking behind it.

    One query per kind of booking, however many payments are asked about.
    """
    from apps.shared_trips.models import SharedBooking  # noqa: PLC0415

    ids = list(attempt_ids)
    sources: tuple[tuple[str, Any, str, str], ...] = (
        ("BOOKING_GROUP", PaymentAttempt.objects, "id", "checkout__booking_group_id"),
        ("BOOKING", PriceRevision.objects, "payment_attempt_id", "amendment__booking_id"),
        ("REQUIREMENT", BookingFee.objects, "payment_attempt_id", "requirement_id"),
        ("REQUIREMENT", QuoteUnlock.objects, "payment_attempt_id", "requirement_id"),
        ("REQUIREMENT", VisitPlan.objects, "payment_attempt_id", "requirement_id"),
        (
            "REQUIREMENT",
            EngagementStage.objects,
            "payment_attempt_id",
            "engagement__requirement_id",
        ),
        (
            "REQUIREMENT",
            EngagementAmendment.objects,
            "payment_attempt_id",
            "engagement__requirement_id",
        ),
        ("RENTAL_BOOKING", RentalBooking.objects, "deposit__payment_attempt_id", "id"),
        ("SHARED_TRIP", SharedBooking.objects, "payment_attempt_id", "ride_id"),
    )
    references: dict[UUID, tuple[str, UUID]] = {}
    for kind, manager, attempt_field, target_field in sources:
        rows = manager.filter(**{f"{attempt_field}__in": ids}).values_list(
            attempt_field, target_field
        )
        for attempt_id, target_id in rows:
            if target_id is not None:
                references[attempt_id] = (kind, target_id)
    return references
