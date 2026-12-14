"""Host plans (0033): two free properties, Growth Host, grace, expiry and featured slots."""

import uuid
from datetime import timedelta

import pytest
from django.utils import timezone
from rest_framework import status

from apps.commerce.models import PaymentAttempt
from apps.identity.models import Role, User, UserRole
from apps.stay.models import (
    Property,
    StayFeaturedSlot,
    StayMonetizationSettings,
    StaySubscription,
    StaySubscriptionPlan,
)
from apps.stay.monetisation import (
    FEATURED_REASSIGN_COOLDOWN,
    assign_featured_slot,
    complete_featured_slot_payment,
    expire_monetisation,
    plan_usage,
    property_limit,
    start_featured_slot_purchase,
)
from apps.stay.services import (
    StayPlanCapError,
    StayStateError,
    complete_stay_subscription_payment,
    create_property,
    expire_stay_subscriptions,
    public_properties,
    set_property_listing,
    start_stay_subscription_purchase,
    submit_property,
)
from tests.helpers import force_role_client

pytestmark = pytest.mark.django_db

COVER = "https://cdn.example.com/stay-cover.jpg"
FREE_LIMIT = 2
GROWTH_PRICE = 49900
GROWTH_SLOTS = 2
GRACE_DAYS = 7
SLOT_PRICE = 19900


def _growth() -> StaySubscriptionPlan:
    return StaySubscriptionPlan.objects.get(code="growth-host")


def _draft(world, title: str) -> Property:
    return create_property(
        host=world["host"],
        variant_id=world["enquiry"].id,
        title=title,
        location_text="Madhapur, Hyderabad",
        nightly_rate_paise=150000,
        image_urls=[COVER],
    )


def _live(world, title: str) -> Property:
    return submit_property(prop=_draft(world, title), host=world["host"])


def _subscribe(world, *, days_left: int = 30, plan: StaySubscriptionPlan | None = None):
    now = timezone.now()
    sub = StaySubscription.objects.create(
        host=world["host"],
        plan=plan or _growth(),
        status=StaySubscription.Status.ACTIVE,
        starts_at=now - timedelta(days=30 - days_left),
        ends_at=now + timedelta(days=days_left),
        grace_ends_at=now + timedelta(days=days_left + GRACE_DAYS),
    )
    return sub


def _client(user: User, role_code: str):
    role, _ = Role.objects.get_or_create(code=role_code, defaults={"name": role_code.title()})
    UserRole.objects.get_or_create(user=user, role=role, revoked_at=None)
    return force_role_client(user=user, role_code=role_code)


def _pay_growth(world) -> StaySubscription:
    sub = start_stay_subscription_purchase(
        host=world["host"], plan=_growth(), idempotency_key=uuid.uuid4().hex
    )
    complete_stay_subscription_payment(payment_attempt_id=sub.payment_attempt_id)
    sub.refresh_from_db()
    return sub


# --- free hosts -----------------------------------------------------------------------------


def test_seeded_growth_plan_matches_the_agreed_terms():
    plan = _growth()

    assert plan.is_active
    assert plan.price_paise == GROWTH_PRICE
    assert plan.duration_days == 30
    assert plan.max_properties == 0
    assert plan.included_featured_slots == GROWTH_SLOTS
    assert list(StaySubscriptionPlan.objects.values_list("code", flat=True)) == ["growth-host"]


def test_free_host_lists_two_properties_then_must_upgrade(world):
    _live(world, "One")
    _live(world, "Two")
    third = _draft(world, "Three")

    with pytest.raises(StayPlanCapError) as exc:
        submit_property(prop=third, host=world["host"])

    assert exc.value.code == "plan_property_limit_reached"
    assert property_limit(world["host"]) == FREE_LIMIT


def test_drafts_and_paused_properties_do_not_count(world):
    _draft(world, "Draft one")
    _draft(world, "Draft two")
    first = _live(world, "One")
    set_property_listing(prop=first, host=world["host"], action="pause")

    _live(world, "Two")
    _live(world, "Three")

    assert plan_usage(world["host"])["active_properties"] == FREE_LIMIT


def test_resuming_a_paused_property_respects_the_limit(world):
    paused = _live(world, "One")
    set_property_listing(prop=paused, host=world["host"], action="pause")
    _live(world, "Two")
    _live(world, "Three")

    with pytest.raises(StayPlanCapError):
        set_property_listing(prop=paused, host=world["host"], action="resume")


def test_free_limit_follows_the_ops_setting(world):
    StayMonetizationSettings.objects.filter(pk=1).update(free_property_limit=1)
    _live(world, "One")

    with pytest.raises(StayPlanCapError):
        submit_property(prop=_draft(world, "Two"), host=world["host"])


# --- Growth Host ----------------------------------------------------------------------------


def test_growth_purchase_lifts_the_limit_and_issues_slots(world):
    sub = start_stay_subscription_purchase(host=world["host"], plan=_growth(), idempotency_key="g1")
    assert sub.payment_attempt.purpose == PaymentAttempt.Purpose.A9_STAY_SUBSCRIPTION
    assert sub.payment_attempt.amount_paise == GROWTH_PRICE

    complete_stay_subscription_payment(payment_attempt_id=sub.payment_attempt_id)
    complete_stay_subscription_payment(payment_attempt_id=sub.payment_attempt_id)

    sub.refresh_from_db()
    assert sub.status == StaySubscription.Status.ACTIVE
    assert sub.grace_ends_at == sub.ends_at + timedelta(days=GRACE_DAYS)
    assert property_limit(world["host"]) is None
    for n in range(4):
        _live(world, f"Stay {n}")
    included = StayFeaturedSlot.objects.filter(
        host=world["host"], source=StayFeaturedSlot.Source.INCLUDED
    )
    assert included.count() == GROWTH_SLOTS
    assert {slot.ends_at for slot in included} == {sub.grace_ends_at}


def test_renewing_early_keeps_the_days_left_and_the_slots(world):
    first = _pay_growth(world)
    prop = _live(world, "Featured")
    slot = StayFeaturedSlot.objects.filter(host=world["host"]).first()
    assign_featured_slot(host=world["host"], slot=slot, prop=prop)

    second = _pay_growth(world)

    first.refresh_from_db()
    assert first.status == StaySubscription.Status.EXPIRED
    assert second.ends_at >= first.ends_at + timedelta(days=29)
    slots = StayFeaturedSlot.objects.filter(
        host=world["host"], status=StayFeaturedSlot.Status.ACTIVE
    )
    assert slots.count() == GROWTH_SLOTS
    assert slots.filter(property=prop, subscription=second).exists()


def test_inactive_plan_cannot_be_bought(world):
    plan = StaySubscriptionPlan.objects.exclude(code="growth-host").first() or (
        StaySubscriptionPlan.objects.create(
            code="old", name="Old", price_paise=1, duration_days=30, is_active=False
        )
    )

    with pytest.raises(StayStateError) as exc:
        start_stay_subscription_purchase(host=world["host"], plan=plan, idempotency_key="x")
    assert exc.value.code == "plan_unavailable"


# --- grace and expiry -----------------------------------------------------------------------


def test_expiry_goes_through_grace_then_pauses_the_newest_properties(world):
    sub = _subscribe(world)
    oldest = _live(world, "Oldest")
    second = _live(world, "Second")
    newest = _live(world, "Newest")

    StaySubscription.objects.filter(id=sub.id).update(ends_at=timezone.now() - timedelta(hours=1))
    expire_stay_subscriptions()
    sub.refresh_from_db()
    assert sub.status == StaySubscription.Status.GRACE
    newest.refresh_from_db()
    assert newest.listing_status == Property.ListingStatus.LIVE

    StaySubscription.objects.filter(id=sub.id).update(
        grace_ends_at=timezone.now() - timedelta(minutes=1)
    )
    expire_stay_subscriptions()

    sub.refresh_from_db()
    assert sub.status == StaySubscription.Status.EXPIRED
    for prop, expected in (
        (oldest, Property.ListingStatus.LIVE),
        (second, Property.ListingStatus.LIVE),
        (newest, Property.ListingStatus.PAUSED),
    ):
        prop.refresh_from_db()
        assert prop.listing_status == expected


def test_expiry_ends_included_slots_but_not_bought_ones(world):
    sub = _pay_growth(world)
    bought = StayFeaturedSlot.objects.create(
        host=world["host"],
        source=StayFeaturedSlot.Source.PAID,
        status=StayFeaturedSlot.Status.ACTIVE,
        starts_at=timezone.now(),
        ends_at=timezone.now() + timedelta(days=20),
    )
    StaySubscription.objects.filter(id=sub.id).update(
        status=StaySubscription.Status.GRACE,
        grace_ends_at=timezone.now() - timedelta(minutes=1),
    )

    expire_stay_subscriptions()

    included = StayFeaturedSlot.objects.filter(subscription=sub)
    assert all(slot.status == StayFeaturedSlot.Status.EXPIRED for slot in included)
    bought.refresh_from_db()
    assert bought.status == StayFeaturedSlot.Status.ACTIVE


# --- featured slots -------------------------------------------------------------------------


def _active_slot(world) -> StayFeaturedSlot:
    slot = start_featured_slot_purchase(host=world["host"], idempotency_key=uuid.uuid4().hex)
    complete_featured_slot_payment(payment_attempt_id=slot.payment_attempt_id)
    slot.refresh_from_db()
    return slot


def test_free_host_can_buy_one_slot_per_live_property(world):
    prop = _live(world, "One")
    assert prop.units.filter(is_active=True).exists()

    slot = start_featured_slot_purchase(host=world["host"], idempotency_key="s1")
    assert slot.payment_attempt.amount_paise == SLOT_PRICE
    assert slot.payment_attempt.purpose == PaymentAttempt.Purpose.A9_STAY_FEATURED_SLOT
    complete_featured_slot_payment(payment_attempt_id=slot.payment_attempt_id)

    with pytest.raises(StayStateError) as exc:
        start_featured_slot_purchase(host=world["host"], idempotency_key="s2")
    assert exc.value.code == "featured_slot_limit_reached"


def test_featured_property_sorts_first_and_is_marked(world):
    plain = _live(world, "Plain")
    featured = _live(world, "Featured")
    Property.objects.filter(id=featured.id).update(created_at=plain.created_at - timedelta(days=1))
    assign_featured_slot(host=world["host"], slot=_active_slot(world), prop=featured)

    rows = list(public_properties())

    assert rows[0].id == featured.id
    assert rows[0].is_featured is True
    assert next(row for row in rows if row.id == plain.id).is_featured is False


def test_slot_property_changes_once_a_day(world):
    first = _live(world, "One")
    second = _live(world, "Two")
    slot = _active_slot(world)
    assign_featured_slot(host=world["host"], slot=slot, prop=first)

    with pytest.raises(StayStateError) as exc:
        assign_featured_slot(host=world["host"], slot=slot, prop=second)
    assert exc.value.code == "featured_slot_cooldown"

    StayFeaturedSlot.objects.filter(id=slot.id).update(
        assigned_at=timezone.now() - FEATURED_REASSIGN_COOLDOWN - timedelta(minutes=1)
    )
    assert assign_featured_slot(host=world["host"], slot=slot, prop=second).property_id == second.id


def test_a_property_holds_one_slot_at_a_time(world):
    prop = _live(world, "One")
    _live(world, "Two")
    assign_featured_slot(host=world["host"], slot=_active_slot(world), prop=prop)

    with pytest.raises(StayStateError) as exc:
        assign_featured_slot(host=world["host"], slot=_active_slot(world), prop=prop)
    assert exc.value.code == "property_already_featured"


def test_pausing_a_featured_property_frees_its_slot(world):
    prop = _live(world, "One")
    slot = _active_slot(world)
    assign_featured_slot(host=world["host"], slot=slot, prop=prop)

    set_property_listing(prop=prop, host=world["host"], action="pause")

    slot.refresh_from_db()
    assert slot.property_id is None


def test_slots_end_on_their_date(world):
    prop = _live(world, "One")
    slot = _active_slot(world)
    assign_featured_slot(host=world["host"], slot=slot, prop=prop)
    StayFeaturedSlot.objects.filter(id=slot.id).update(
        ends_at=timezone.now() - timedelta(seconds=1)
    )

    expire_monetisation()

    slot.refresh_from_db()
    assert slot.status == StayFeaturedSlot.Status.EXPIRED
    assert slot.property_id is None


# --- endpoints ------------------------------------------------------------------------------


def test_partner_plan_view_reports_usage_and_prices(world):
    _live(world, "One")
    client = _client(world["host_user"], "partner")

    body = client.get("/api/v1/partner/stays/subscription").data

    assert body["subscription"] is None
    assert body["usage"]["active_properties"] == 1
    assert body["usage"]["property_limit"] == FREE_LIMIT
    assert body["free_property_limit"] == FREE_LIMIT
    assert body["featured_slot_price_paise"] == SLOT_PRICE
    assert [plan["code"] for plan in body["available_plans"]] == ["growth-host"]

    bought = client.post(
        "/api/v1/partner/stays/subscription",
        {"plan_id": str(_growth().id)},
        format="json",
        HTTP_IDEMPOTENCY_KEY="p1",
    )
    assert bought.status_code == status.HTTP_201_CREATED
    assert bought.data["payment_attempt_id"]


def test_publish_endpoint_returns_the_limit_code(world):
    _live(world, "One")
    _live(world, "Two")
    third = _draft(world, "Three")
    client = _client(world["host_user"], "partner")

    response = client.post(f"/api/v1/partner/stays/properties/{third.id}/publish", format="json")

    assert response.status_code == status.HTTP_400_BAD_REQUEST
    assert response.data["error"]["code"] == "plan_property_limit_reached"


def test_ops_can_change_settings_and_list_subscriptions(world):
    _subscribe(world)
    client = _client(world["ops"], "operations")

    patched = client.patch(
        "/api/v1/ops/stays/monetization-settings", {"free_contacts": 5}, format="json"
    )
    refused = client.patch(
        "/api/v1/ops/stays/monetization-settings", {"grace_days": 0}, format="json"
    )
    subs = client.get("/api/v1/ops/stays/subscriptions").data["results"]

    assert patched.status_code == status.HTTP_200_OK
    assert StayMonetizationSettings.objects.get(pk=1).free_contacts == 5
    assert refused.status_code == status.HTTP_400_BAD_REQUEST
    assert subs[0]["host_name"] == "Publish Host Stays"


def test_ops_host_plan_crud_carries_featured_slots(world):
    client = _client(world["ops"], "operations")

    created = client.post(
        "/api/v1/ops/stay-subscription-plans",
        {
            "code": "growth-yearly",
            "name": "Growth Yearly",
            "price_paise": 499900,
            "duration_days": 365,
            "max_properties": 0,
            "included_featured_slots": 3,
            "is_active": True,
        },
        format="json",
    )

    assert created.status_code == status.HTTP_201_CREATED
    assert created.data["included_featured_slots"] == 3


def test_customer_cannot_use_partner_or_ops_endpoints():
    guest = User.objects.create(phone_number="+919955550001")
    client = _client(guest, "customer")

    assert client.get("/api/v1/partner/stays/featured-slots").status_code in {401, 403}
    assert client.get("/api/v1/ops/stays/unlocks").status_code in {401, 403}


# --- the host's own payments list -----------------------------------------------------------


def _captured(attempt: PaymentAttempt) -> None:
    """What payment capture does before activating the plan or slot."""
    PaymentAttempt.objects.filter(id=attempt.id).update(
        status=PaymentAttempt.Status.CAPTURED,
        captured_at=timezone.now(),
        provider_payment_id=f"pay_{attempt.id.hex[:10]}",
    )


def test_host_sees_what_they_paid_for_plans_and_slots(world):
    _live(world, "One")
    sub = _pay_growth(world)
    _captured(sub.payment_attempt)
    slot = _active_slot(world)
    _captured(slot.payment_attempt)
    # An unpaid purchase is not a payment.
    start_featured_slot_purchase(host=world["host"], idempotency_key="unpaid")

    client = _client(world["host_user"], "partner")
    rows = client.get("/api/v1/partner/stays/payments").data

    assert [row["kind"] for row in rows] == ["FEATURED_SLOT", "PLAN"]
    plan_row = rows[1]
    assert plan_row["item"] == "Growth Host"
    assert plan_row["amount_paise"] == _growth().price_paise
    assert plan_row["refunded_paise"] == 0
    assert plan_row["reference"].startswith("pay_")
    assert rows[0]["amount_paise"] == SLOT_PRICE
