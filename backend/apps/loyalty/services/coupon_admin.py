"""What Operations can do to a coupon: create, edit, activate, pause, resume and end it.

Brief: `docs/coupons-vcoins/README.md` section 2.4 and task 10. Every change locks the coupon row,
the same lock a payment takes to hold a use, and records who made it.
"""

from collections.abc import Mapping
from typing import Any
from uuid import UUID

from django.db import IntegrityError, transaction
from django.db.models import Count, Max, Sum
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.catalog.models import Category, ServiceVariant
from apps.identity.models import User
from apps.identity.services import record_access_event
from apps.loyalty import exceptions
from apps.loyalty.models import (
    PAYMENT_KINDS_BY_BOOKING_TYPE,
    BookingType,
    Coupon,
    CouponTarget,
    CouponUse,
)
from apps.pricing.selectors import current_pricing_policy
from apps.pricing.visit_price import platform_fee_per_visit_paise
from apps.rental.services import current_platform_fee_percent
from apps.requirements.exceptions import FinancialPolicyUnavailableError
from apps.requirements.financials import active_policy
from apps.requirements.pricing import available_visit_plan_tiers

S = Coupon.Status

#: action -> (the status it leads to, the statuses it is allowed from)
TRANSITIONS: dict[str, tuple[str, tuple[str, ...]]] = {
    "activate": (S.ACTIVE, (S.DRAFT,)),
    "pause": (S.PAUSED, (S.ACTIVE,)),
    "resume": (S.ACTIVE, (S.PAUSED,)),
    "end": (S.ENDED, (S.ACTIVE, S.PAUSED)),
}

_REFUSED = {
    "activate": "Only a draft coupon can be activated.",
    "pause": "Only an active coupon can be paused.",
    "resume": "Only a paused coupon can be resumed.",
    "end": "Only an active or paused coupon can be ended.",
}

#: Fixed once the coupon has any use, together with its targets.
LOCKED_FIELDS = (
    "code",
    "discount_type",
    "flat_paise",
    "percent",
    "max_discount_paise",
    "min_amount_paise",
)

_Archetype = ServiceVariant.BookingArchetype
_ARCHETYPES: dict[BookingType, tuple[str, ...]] = {
    BookingType.FIXED_PRICE: (_Archetype.LEGACY, _Archetype.A1_TASK_VISIT),
    BookingType.CREW: (_Archetype.A3_TIME_BLOCK,),
    BookingType.PROJECT: (_Archetype.A5_CUSTOM_PROJECT,),
    BookingType.RENTAL: (_Archetype.A7_RENTAL,),
    # Shared trips are not in the catalogue, so a coupon for them always covers all of them.
    BookingType.SHARED_TRIP: (),
}


def _percent(basis_points: int) -> str:
    whole, rest = divmod(basis_points, 100)
    return f"{whole}%" if rest == 0 else f"{whole}.{rest:02d}".rstrip("0") + "%"


def _rupees(paise: int) -> str:
    whole, rest = divmod(paise, 100)
    return f"\u20b9{whole:,}" if rest == 0 else f"\u20b9{whole:,}.{rest:02d}"


def _fixed_price_earnings() -> list[str]:
    policy = current_pricing_policy(code="m1-technician")
    if policy is None:
        return ["No pricing policy is active."]
    commission = (
        f"{_percent(policy.commission_basis_points)} commission "
        f"(minimum {_rupees(policy.commission_floor_paise)}, "
        f"maximum {_rupees(policy.commission_cap_paise)})"
    )
    per_visit = platform_fee_per_visit_paise(policy)
    fee = (
        f"{_rupees(per_visit)} per visit"
        if per_visit is not None
        else f"{_percent(policy.platform_fee_value)} platform fee"
    )
    return [f"{commission} + {fee}"]


def _project_earnings() -> list[str]:
    lines: list[str] = []
    tiers = available_visit_plan_tiers()
    shares = sorted(
        {
            10_000 - tier.vendor_payout_basis_points
            for tier in tiers
            if tier.vendor_payout_basis_points is not None
        }
    )
    if shares:
        label = " or ".join(_percent(share) for share in shares)
        lines.append(f"Visit plan: {label} of the plan price")
    else:
        lines.append("Visit plan: no price is active.")
    try:
        commission = int(active_policy().commission_bps or 0)
    except FinancialPolicyUnavailableError:
        lines.append("Stages: no commercial policy is active.")
    else:
        lines.append(f"Stages: {_percent(commission)} commission")
    return lines


def _rental_earnings() -> list[str]:
    return [f"{current_platform_fee_percent()}% platform fee on the rent"]


def _shared_trip_earnings() -> list[str]:
    from apps.shared_trips.access import current_rules  # noqa: PLC0415 - import cycle

    rules = current_rules()
    if rules is None:
        return ["No shared trip fee is set."]
    return [f"{_rupees(rules.platform_fee_paise)} platform fee per booking"]


def _earnings(booking_type: BookingType) -> list[str]:
    """What VSolveHub earns on a booking type today, for the create screen's review step."""
    if booking_type == BookingType.FIXED_PRICE:
        return _fixed_price_earnings()
    if booking_type == BookingType.PROJECT:
        return _project_earnings()
    if booking_type == BookingType.RENTAL:
        return _rental_earnings()
    if booking_type == BookingType.SHARED_TRIP:
        return _shared_trip_earnings()
    return ["The whole booking fee (less the lead's travel compensation if it's forfeited)"]


def booking_type_options() -> list[dict[str, Any]]:
    """What the create screen offers: each booking type with its payments and categories."""
    options: list[dict[str, Any]] = []
    for booking_type, kinds in PAYMENT_KINDS_BY_BOOKING_TYPE.items():
        with_services = ServiceVariant.objects.filter(
            is_active=True,
            service__status="ACTIVE",
            service__subcategory__is_active=True,
            booking_archetype__in=_ARCHETYPES[booking_type],
        ).values("service__subcategory__category_id")
        categories = Category.objects.filter(is_active=True, id__in=with_services)
        options.append(
            {
                "booking_type": booking_type.value,
                "label": booking_type.label,
                "live": True,
                "payment_kinds": [{"kind": kind.value, "label": kind.label} for kind in kinds],
                "categories": [{"id": c.id, "name": c.name} for c in categories],
                "we_earn": _earnings(booking_type),
            }
        )
    options.append(
        {
            "booking_type": "STAYS",
            "label": "Stays",
            "live": False,
            "payment_kinds": [],
            "categories": [],
            "we_earn": [],
        }
    )
    return options


def _is_over(coupon: Coupon) -> bool:
    return coupon.status == S.ENDED or coupon.ends_at <= timezone.now()


def _target_rules(targets: list[Mapping[str, Any]]) -> set[tuple[Any, ...]]:
    """Targets in a form that compares equal whatever order they arrive in."""
    return {
        (
            target["booking_type"],
            target["all_categories"],
            frozenset() if target["all_categories"] else frozenset(target["category_ids"]),
            frozenset(target["payment_kinds"]),
        )
        for target in targets
    }


def _stored_targets(coupon: Coupon) -> list[Mapping[str, Any]]:
    return [
        {
            "booking_type": target.booking_type,
            "all_categories": target.all_categories,
            "category_ids": [category.id for category in target.categories.all()],
            "payment_kinds": target.payment_kinds,
        }
        for target in coupon.targets.prefetch_related("categories")
    ]


def _replace_targets(coupon: Coupon, targets: list[Mapping[str, Any]]) -> None:
    coupon.targets.all().delete()
    for data in targets:
        target = CouponTarget.objects.create(
            coupon=coupon,
            booking_type=data["booking_type"],
            all_categories=data["all_categories"],
            payment_kinds=data["payment_kinds"],
        )
        if not data["all_categories"]:
            target.categories.set(data["category_ids"])


def _record(coupon: Coupon, actor: User, action: str, changed: Mapping[str, Any]) -> None:
    record_access_event(
        actor=actor,
        subject_user=None,
        action=f"loyalty.coupon.{action}",
        object_type="coupon",
        object_id=coupon.id,
        metadata={"code": coupon.code, "changed": dict(changed)},
    )


def _auditable(value: Any) -> Any:
    return value.isoformat() if hasattr(value, "isoformat") else value


def _code_taken() -> ValidationError:
    return ValidationError({"code": "A coupon with this code already exists."})


@transaction.atomic
def create_coupon(*, actor: User, data: Mapping[str, Any]) -> Coupon:
    """A new coupon, as a Draft. `data` is validated by `OpsCouponWriteSerializer`."""
    fields = {key: value for key, value in data.items() if key != "targets"}
    if Coupon.objects.filter(code=fields["code"]).exists():
        raise _code_taken()
    try:
        with transaction.atomic():
            coupon = Coupon.objects.create(created_by=actor, **fields)
    except IntegrityError as exc:
        # Two creates with the same code at once: the unique index picks the winner.
        if Coupon.objects.filter(code=fields["code"]).exists():
            raise _code_taken() from exc
        raise
    _replace_targets(coupon, data["targets"])
    _record(coupon, actor, "created", {})
    return coupon


def _check_limits_cover_uses(coupon: Coupon) -> None:
    counted = coupon.uses.filter(status__in=CouponUse.COUNTED_STATUSES)
    totals = counted.aggregate(uses=Count("id"), spent=Sum("discount_paise"))
    if coupon.total_uses is not None and coupon.total_uses < totals["uses"]:
        raise exceptions.limit_below_used(
            f"This coupon already has {totals['uses']} uses. Total uses can't be lower."
        )
    if coupon.budget_paise is not None and coupon.budget_paise < (totals["spent"] or 0):
        raise exceptions.limit_below_used("The budget can't be lower than what is already spent.")
    most = (
        counted.order_by()
        .values("customer_id")
        .annotate(uses=Count("id"))
        .aggregate(most=Max("uses"))["most"]
        or 0
    )
    if coupon.uses_per_customer < most:
        raise exceptions.limit_below_used(
            f"A customer has already used this coupon {most} times. "
            "Uses per customer can't be lower."
        )


@transaction.atomic
def update_coupon(*, coupon_id: UUID, actor: User, changes: Mapping[str, Any]) -> Coupon:
    """Apply `changes` (validated, only the fields that were sent) to one coupon."""
    coupon = Coupon.objects.select_for_update().get(id=coupon_id)
    if _is_over(coupon):
        raise exceptions.wrong_status("This coupon has ended and can't be edited.")

    targets = changes.get("targets")
    if targets is not None and _target_rules(targets) == _target_rules(_stored_targets(coupon)):
        targets = None
    changed = {
        key: value
        for key, value in changes.items()
        if key != "targets" and getattr(coupon, key) != value
    }
    if not changed and targets is None:
        return coupon

    locked_change = targets is not None or any(key in LOCKED_FIELDS for key in changed)
    if locked_change and coupon.uses.exists():
        raise exceptions.rules_locked()
    if "code" in changed and Coupon.objects.filter(code=changed["code"]).exists():
        raise _code_taken()

    audit: dict[str, Any] = {
        key: [_auditable(getattr(coupon, key)), _auditable(value)] for key, value in changed.items()
    }
    for key, value in changed.items():
        setattr(coupon, key, value)
    _check_limits_cover_uses(coupon)
    coupon.save(update_fields=[*changed, "updated_at"])
    if targets is not None:
        _replace_targets(coupon, targets)
        audit["targets"] = "replaced"
    _record(coupon, actor, "edited", audit)
    return coupon


@transaction.atomic
def change_status(*, coupon_id: UUID, actor: User, action: str) -> Coupon:
    """Activate, pause, resume or end a coupon. Asking for where it already is does nothing."""
    coupon = Coupon.objects.select_for_update().get(id=coupon_id)
    to_status, allowed_from = TRANSITIONS[action]
    if coupon.status == to_status:
        return coupon
    if coupon.status not in allowed_from:
        raise exceptions.wrong_status(_REFUSED[action])
    if action != "end" and _is_over(coupon):
        raise exceptions.wrong_status("This coupon is past its end date.")
    previous = coupon.status
    coupon.status = to_status
    coupon.save(update_fields=("status", "updated_at"))
    _record(coupon, actor, action, {"status": [previous, to_status]})
    return coupon
