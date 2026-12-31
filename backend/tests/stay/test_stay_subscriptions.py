"""Owner plans: one free property, Starter / Growth / Premium, expiry and featured listings.

The client's Rooms / PG pricing: the free plan lists one property and two rooms; plans add more
properties and rooms; Premium includes one featured listing; a plan that ends drops to free on
its end day (no grace by default). Every charge is the price plus 18% GST.
"""

import uuid
from datetime import timedelta

import pytest
from django.utils import timezone
from rest_framework import status

from apps.commerce.models import PaymentAttempt
from apps.identity.models import Role, User, UserRole
from apps.stay import services as stay_services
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

pytestmark = [pytest.mark.django_db, pytest.mark.plan_limits]

COVER = "https://cdn.example.com/stay-cover.jpg"
FREE_LIMIT = 1
GROWTH_PRICE = 39900
GROWTH_TOTAL = 47082  # 39900 + 18% GST (7182)
GROWTH_PROPERTIES = 3
GROWTH_SLOTS = 1
PREMIUM_SLOTS = 3
GRACE_DAYS = 0
SLOT_PRICE = 9900
SLOT_TOTAL = 11682  # 9900 + 18% GST (1782)
WEEK_TOTAL = 4602  # 3900 + 18% GST (702)


def _growth() -> StaySubscriptionPlan:
    return StaySubscriptionPlan.objects.get(code="growth")


def _premium() -> StaySubscriptionPlan:
    return StaySubscriptionPlan.objects.get(code="premium")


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
    """Published, and approved: a host's first listing waits for Operations."""
    prop = submit_property(prop=_draft(world, title), host=world["host"])
    if prop.moderation_status == Property.ModerationStatus.PENDING:
        prop.moderation_status = Property.ModerationStatus.APPROVED
        prop.save(update_fields=("moderation_status", "updated_at"))
    return prop


def _subscribe(
    world,
    *,
    days_left: int = 30,
    plan: StaySubscriptionPlan | None = None,
    grace_days: int = GRACE_DAYS,
):
    now = timezone.now()
    sub = StaySubscription.objects.create(
        host=world["host"],
        plan=plan or _growth(),
        status=StaySubscription.Status.ACTIVE,
        starts_at=now - timedelta(days=30 - days_left),
        ends_at=now + timedelta(days=days_left),
        grace_ends_at=now + timedelta(days=days_left + grace_days),
    )
    return sub


def _client(user: User, role_code: str):
    role, _ = Role.objects.get_or_create(code=role_code, defaults={"name": role_code.title()})
    UserRole.objects.get_or_create(user=user, role=role, revoked_at=None)
    return force_role_client(user=user, role_code=role_code)


def _pay_growth(world, plan: StaySubscriptionPlan | None = None) -> StaySubscription:
    sub = start_stay_subscription_purchase(
        host=world["host"], plan=plan or _growth(), idempotency_key=uuid.uuid4().hex
    )
    complete_stay_subscription_payment(payment_attempt_id=sub.payment_attempt_id)
    sub.refresh_from_db()
    return sub


# --- free hosts -----------------------------------------------------------------------------


def test_seeded_plans_match_the_client_terms():
    active = StaySubscriptionPlan.objects.filter(is_active=True).order_by("price_paise")

    assert [plan.code for plan in active] == ["starter", "growth", "premium"]
    growth = _growth()
    assert growth.price_paise == GROWTH_PRICE
    assert growth.quarterly_price_paise == 119700
    assert growth.annual_price_paise == 399000
    assert growth.max_properties == GROWTH_PROPERTIES
    assert growth.max_rooms == 30
    assert "priority_listing" in growth.capabilities
    assert _growth().included_featured_slots == GROWTH_SLOTS
    assert _premium().included_featured_slots == PREMIUM_SLOTS
    # The old Growth Host was never bought here, so it is gone rather than only switched off.
    assert not StaySubscriptionPlan.objects.filter(code="growth-host").exists()


def test_free_host_lists_one_property_then_must_upgrade(world):
    _live(world, "One")
    second = _draft(world, "Two")

    with pytest.raises(StayPlanCapError) as exc:
        submit_property(prop=second, host=world["host"])

    assert exc.value.code == "plan_property_limit_reached"
    assert property_limit(world["host"]) == FREE_LIMIT


def test_drafts_and_paused_properties_do_not_count(world):
    _draft(world, "Draft one")
    _draft(world, "Draft two")
    first = _live(world, "One")
    set_property_listing(prop=first, host=world["host"], action="pause")

    _live(world, "Two")

    assert plan_usage(world["host"])["active_properties"] == FREE_LIMIT


def test_resuming_a_paused_property_respects_the_limit(world):
    paused = _live(world, "One")
    set_property_listing(prop=paused, host=world["host"], action="pause")
    _live(world, "Two")

    with pytest.raises(StayPlanCapError):
        set_property_listing(prop=paused, host=world["host"], action="resume")


def test_free_limit_follows_the_ops_setting(world):
    StayMonetizationSettings.objects.filter(pk=1).update(free_property_limit=2)
    _live(world, "One")
    _live(world, "Two")

    with pytest.raises(StayPlanCapError):
        submit_property(prop=_draft(world, "Three"), host=world["host"])


# --- paid plans -----------------------------------------------------------------------------


def test_growth_purchase_charges_gst_and_lifts_the_limit(world):
    sub = start_stay_subscription_purchase(host=world["host"], plan=_growth(), idempotency_key="g1")
    assert sub.payment_attempt.purpose == PaymentAttempt.Purpose.A9_STAY_SUBSCRIPTION
    assert sub.payment_attempt.amount_paise == GROWTH_TOTAL
    assert (sub.base_paise, sub.gst_paise) == (GROWTH_PRICE, GROWTH_TOTAL - GROWTH_PRICE)

    complete_stay_subscription_payment(payment_attempt_id=sub.payment_attempt_id)
    complete_stay_subscription_payment(payment_attempt_id=sub.payment_attempt_id)

    sub.refresh_from_db()
    assert sub.status == StaySubscription.Status.ACTIVE
    assert sub.grace_ends_at == sub.ends_at + timedelta(days=GRACE_DAYS)
    assert property_limit(world["host"]) == GROWTH_PROPERTIES
    for n in range(GROWTH_PROPERTIES):
        _live(world, f"Stay {n}")
    with pytest.raises(StayPlanCapError):
        _live(world, "One too many")


def test_premium_issues_its_included_featured_listing(world):
    sub = _pay_growth(world, _premium())

    included = StayFeaturedSlot.objects.filter(
        host=world["host"], source=StayFeaturedSlot.Source.INCLUDED
    )
    assert included.count() == PREMIUM_SLOTS
    assert {slot.ends_at for slot in included} == {sub.grace_ends_at}


def test_moving_to_a_smaller_plan_keeps_only_its_slots(world):
    _pay_growth(world, _premium())
    assert _active_included(world).count() == PREMIUM_SLOTS

    second = _pay_growth(world, _growth())

    assert _active_included(world).count() == GROWTH_SLOTS
    assert _active_included(world).get().subscription_id == second.id


def _active_included(world):
    return StayFeaturedSlot.objects.filter(
        host=world["host"],
        source=StayFeaturedSlot.Source.INCLUDED,
        status=StayFeaturedSlot.Status.ACTIVE,
    )


def test_renewing_early_keeps_the_days_left_and_the_slots(world):
    first = _pay_growth(world, _premium())
    prop = _live(world, "Featured")
    slot = StayFeaturedSlot.objects.filter(host=world["host"]).first()
    assign_featured_slot(host=world["host"], slot=slot, prop=prop)

    second = _pay_growth(world, _premium())

    first.refresh_from_db()
    assert first.status == StaySubscription.Status.EXPIRED
    assert second.ends_at >= first.ends_at + timedelta(days=29)
    slots = StayFeaturedSlot.objects.filter(
        host=world["host"], status=StayFeaturedSlot.Status.ACTIVE
    )
    assert slots.count() == PREMIUM_SLOTS
    assert slots.filter(property=prop, subscription=second).exists()


def test_inactive_plan_cannot_be_bought(world):
    plan = _growth()
    plan.is_active = False
    plan.save(update_fields=("is_active",))

    with pytest.raises(StayStateError) as exc:
        start_stay_subscription_purchase(host=world["host"], plan=plan, idempotency_key="x")
    assert exc.value.code == "plan_unavailable"


# --- grace and expiry -----------------------------------------------------------------------


def _three_live(world):
    return _live(world, "Oldest"), _live(world, "Second"), _live(world, "Newest")


def test_a_plan_ends_on_its_day_and_pauses_all_but_the_oldest(world):
    sub = _subscribe(world)
    oldest, second, newest = _three_live(world)
    StaySubscription.objects.filter(id=sub.id).update(
        ends_at=timezone.now() - timedelta(hours=1),
        grace_ends_at=timezone.now() - timedelta(hours=1),
    )

    expire_stay_subscriptions()

    sub.refresh_from_db()
    assert sub.status == StaySubscription.Status.EXPIRED
    for prop, expected in (
        (oldest, Property.ListingStatus.LIVE),
        (second, Property.ListingStatus.PAUSED),
        (newest, Property.ListingStatus.PAUSED),
    ):
        prop.refresh_from_db()
        assert prop.listing_status == expected


def test_grace_days_set_by_ops_keep_everything_live_until_they_end(world):
    StayMonetizationSettings.objects.filter(pk=1).update(grace_days=7)
    sub = _subscribe(world, grace_days=7)
    oldest, second, newest = _three_live(world)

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
    oldest.refresh_from_db()
    second.refresh_from_db()
    assert oldest.listing_status == Property.ListingStatus.LIVE
    assert second.listing_status == Property.ListingStatus.PAUSED


def test_expiry_ends_included_slots_but_not_bought_ones(world):
    sub = _pay_growth(world, _premium())
    bought = StayFeaturedSlot.objects.create(
        host=world["host"],
        source=StayFeaturedSlot.Source.PAID,
        payment_attempt=PaymentAttempt.objects.create(
            purpose=PaymentAttempt.Purpose.A9_STAY_FEATURED_SLOT,
            amount_paise=SLOT_TOTAL,
            provider="fake",
            status=PaymentAttempt.Status.CAPTURED,
        ),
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


def test_a_week_slot_costs_less_and_ends_after_seven_days(world):
    _live(world, "One")

    slot = start_featured_slot_purchase(host=world["host"], idempotency_key="w1", days=7)
    assert slot.payment_attempt.amount_paise == WEEK_TOTAL
    complete_featured_slot_payment(payment_attempt_id=slot.payment_attempt_id)
    slot.refresh_from_db()
    assert slot.ends_at - slot.starts_at == timedelta(days=7)


def test_leaving_the_month_payment_and_picking_a_week_charges_for_a_week(world):
    _live(world, "One")
    month = start_featured_slot_purchase(host=world["host"], idempotency_key="m1", days=30)

    week = start_featured_slot_purchase(host=world["host"], idempotency_key="w1", days=7)
    again = start_featured_slot_purchase(host=world["host"], idempotency_key="w2", days=7)

    assert week.id != month.id
    assert week.payment_attempt.amount_paise == WEEK_TOTAL
    assert again.id == week.id


def test_free_host_can_buy_one_slot_per_live_property(world):
    prop = _live(world, "One")
    assert prop.units.filter(is_active=True).exists()

    slot = start_featured_slot_purchase(host=world["host"], idempotency_key="s1")
    assert slot.payment_attempt.amount_paise == SLOT_TOTAL
    assert (slot.days, slot.base_paise) == (30, SLOT_PRICE)
    assert slot.payment_attempt.purpose == PaymentAttempt.Purpose.A9_STAY_FEATURED_SLOT
    complete_featured_slot_payment(payment_attempt_id=slot.payment_attempt_id)

    with pytest.raises(StayStateError) as exc:
        start_featured_slot_purchase(host=world["host"], idempotency_key="s2")
    assert exc.value.code == "featured_slot_limit_reached"


def test_featured_property_sorts_first_and_is_marked(world):
    _subscribe(world)
    plain = _live(world, "Plain")
    featured = _live(world, "Featured")
    Property.objects.filter(id=featured.id).update(created_at=plain.created_at - timedelta(days=1))
    assign_featured_slot(host=world["host"], slot=_active_slot(world), prop=featured)

    rows = list(public_properties())

    assert rows[0].id == featured.id
    assert rows[0].is_featured is True
    assert next(row for row in rows if row.id == plain.id).is_featured is False


def test_slot_property_changes_once_a_day(world):
    _subscribe(world)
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
    _subscribe(world)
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
    assert body["usage"]["active_rooms"] == 1
    assert body["usage"]["room_limit"] == 2
    assert body["free_property_limit"] == FREE_LIMIT
    assert body["featured_slot_price_paise"] == SLOT_PRICE
    assert [plan["code"] for plan in body["available_plans"]] == ["starter", "growth", "premium"]
    assert [option["days"] for option in body["featured_options"]] == [7, 30]
    assert [option["total_paise"] for option in body["featured_options"]] == [
        WEEK_TOTAL,
        SLOT_TOTAL,
    ]
    assert body["trial_available"] is False
    assert body["trial_plan_name"] == ""
    growth = next(plan for plan in body["available_plans"] if plan["code"] == "growth")
    assert [row["period"] for row in growth["period_prices"]] == ["MONTHLY", "QUARTERLY", "ANNUAL"]
    assert growth["period_prices"][0]["total_paise"] == GROWTH_TOTAL

    bought = client.post(
        "/api/v1/partner/stays/subscription",
        {"plan_id": str(_growth().id), "period": "QUARTERLY"},
        format="json",
        HTTP_IDEMPOTENCY_KEY="p1",
    )
    assert bought.status_code == status.HTTP_201_CREATED
    assert bought.data["payment_attempt_id"]
    assert bought.data["period"] == "QUARTERLY"
    assert bought.data["base_paise"] == 119700


def test_publish_endpoint_returns_the_limit_code(world, monkeypatch):
    _live(world, "One")
    second = _draft(world, "Two")
    # A room photo, so the publish gets past the photo rule to the plan limit.
    monkeypatch.setattr(stay_services, "partner_owns_stay_photo", lambda **_: True)
    stay_services.add_unit_media(
        unit=second.units.get(), host=world["host"], url="https://cdn.example.com/rooms/two.jpg"
    )
    client = _client(world["host_user"], "partner")

    response = client.post(f"/api/v1/partner/stays/properties/{second.id}/publish", format="json")

    assert response.status_code == status.HTTP_400_BAD_REQUEST
    assert response.data["error"]["code"] == "plan_property_limit_reached"


def test_ops_can_change_settings_and_list_subscriptions(world):
    _subscribe(world)
    client = _client(world["ops"], "operations")

    patched = client.patch(
        "/api/v1/ops/stays/monetization-settings", {"free_contacts": 5}, format="json"
    )
    refused = client.patch(
        "/api/v1/ops/stays/monetization-settings", {"gst_rate_bps": 6000}, format="json"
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
            "annual_price_paise": 4999000,
            "max_properties": 0,
            "max_rooms": 200,
            "included_featured_slots": 3,
            "is_active": True,
        },
        format="json",
    )

    assert created.status_code == status.HTTP_201_CREATED
    assert created.data["included_featured_slots"] == 3
    assert created.data["max_rooms"] == 200
    assert [row["period"] for row in created.data["period_prices"]] == ["MONTHLY", "ANNUAL"]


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
    # One property for Growth's own slot, one for the bought slot, one for the unpaid one.
    _live(world, "Two")
    _live(world, "Three")
    _captured(sub.payment_attempt)
    slot = _active_slot(world)
    _captured(slot.payment_attempt)
    # An unpaid purchase is not a payment.
    start_featured_slot_purchase(host=world["host"], idempotency_key="unpaid")

    client = _client(world["host_user"], "partner")
    rows = client.get("/api/v1/partner/stays/payments").data

    assert [row["kind"] for row in rows] == ["FEATURED_SLOT", "PLAN"]
    plan_row = rows[1]
    assert plan_row["item"] == "Growth"
    assert plan_row["amount_paise"] == GROWTH_TOTAL
    assert plan_row["refunded_paise"] == 0
    assert plan_row["reference"].startswith("pay_")
    assert rows[0]["amount_paise"] == SLOT_TOTAL


@pytest.mark.parametrize(
    "purchase", [start_featured_slot_purchase, start_stay_subscription_purchase]
)
def test_purchases_open_their_own_transaction(purchase):
    """The other tests already run inside one, so they cannot notice a missing decorator.

    Without it the host row lock fails for every real request.
    """
    assert hasattr(purchase, "__wrapped__")
