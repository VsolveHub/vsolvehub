"""Rooms / PG / Hostel pricing: GST, plan periods, the free trial, room limits, owner consent,
featured options, the Ops change history, the new search filters and priority placement.
"""

import uuid
from datetime import timedelta

import pytest
from django.utils import timezone
from rest_framework import status

from apps.identity.models import AccessAuditEvent, Role, User, UserRole
from apps.notifications.models import NotificationIntent
from apps.stay.models import (
    Property,
    StayContactPass,
    StayContactPlan,
    StayFeaturedSlot,
    StayMonetizationSettings,
    StaySubscription,
    StaySubscriptionPlan,
    Unit,
)
from apps.stay.monetisation import (
    PRICING_CHANGE_ACTION,
    complete_featured_slot_payment,
    gst_breakup,
    notify_expiring_contact_credits,
    start_featured_slot_purchase,
)
from apps.stay.services import (
    StayPlanCapError,
    StayStateError,
    add_room,
    complete_stay_subscription_payment,
    create_property,
    public_properties,
    share_host_contact,
    start_stay_subscription_purchase,
    start_stay_trial,
    submit_property,
    trial_available,
)
from tests.helpers import force_role_client

pytestmark = [pytest.mark.django_db, pytest.mark.plan_limits]

COVER = "https://cdn.example.com/stay-cover.jpg"


def _draft(world, title: str = "Stay") -> Property:
    return create_property(
        host=world["host"],
        variant_id=world["enquiry"].id,
        title=title,
        location_text="Madhapur, Hyderabad",
        nightly_rate_paise=150000,
        image_urls=[COVER],
    )


def _live(world, title: str = "Stay") -> Property:
    """Published, and approved: a host's first listing waits for Operations."""
    prop = submit_property(prop=_draft(world, title), host=world["host"])
    if prop.moderation_status == Property.ModerationStatus.PENDING:
        prop.moderation_status = Property.ModerationStatus.APPROVED
        prop.save(update_fields=("moderation_status", "updated_at"))
    return prop


def _unit(prop: Property) -> Unit:
    return prop.units.get()


def _client(user: User, role_code: str):
    role, _ = Role.objects.get_or_create(code=role_code, defaults={"name": role_code.title()})
    UserRole.objects.get_or_create(user=user, role=role, revoked_at=None)
    return force_role_client(user=user, role_code=role_code)


def _plan(code: str) -> StaySubscriptionPlan:
    return StaySubscriptionPlan.objects.get(code=code)


# --- GST --------------------------------------------------------------------------------------


def test_gst_is_added_at_the_configured_rate_rounding_half_up():
    assert gst_breakup(19900) == {
        "base_paise": 19900,
        "gst_rate_bps": 1800,
        "gst_paise": 3582,
        "total_paise": 23482,
    }
    # 18% of 25 paise is 4.5 paise, which rounds half up to 5.
    assert gst_breakup(25)["gst_paise"] == 5


def test_gst_off_charges_the_price_alone():
    StayMonetizationSettings.objects.filter(pk=1).update(gst_enabled=False)

    assert gst_breakup(19900) == {
        "base_paise": 19900,
        "gst_rate_bps": 0,
        "gst_paise": 0,
        "total_paise": 19900,
    }


def test_a_contact_package_charges_its_price_plus_gst(world):
    customer = User.objects.create(phone_number="+919955551001", full_name="Guest")
    StayMonetizationSettings.objects.filter(pk=1).update(free_contacts=0)
    from apps.stay.monetisation import start_contact_plan_purchase  # noqa: PLC0415

    contact_pass = start_contact_plan_purchase(
        customer=customer,
        plan=StayContactPlan.objects.get(code="value"),
        prop=_live(world),
        idempotency_key="value-1",
    )

    assert contact_pass.payment_attempt.amount_paise == 19900 + 3582
    assert (contact_pass.base_paise, contact_pass.gst_paise) == (19900, 3582)
    assert contact_pass.credits_total == 7


# --- plan periods and the trial ---------------------------------------------------------------


def test_a_quarterly_plan_charges_its_price_and_runs_90_days(world):
    sub = start_stay_subscription_purchase(
        host=world["host"], plan=_plan("starter"), idempotency_key="q1", period="QUARTERLY"
    )
    assert sub.payment_attempt.amount_paise == 59700 + 10746
    assert sub.period == StaySubscription.Period.QUARTERLY

    complete_stay_subscription_payment(payment_attempt_id=sub.payment_attempt_id)

    sub.refresh_from_db()
    assert sub.ends_at - sub.starts_at == timedelta(days=90)


def test_a_period_the_plan_is_not_sold_for_is_refused(world):
    plan = _plan("starter")
    StaySubscriptionPlan.objects.filter(id=plan.id).update(annual_price_paise=None)
    plan.refresh_from_db()

    with pytest.raises(StayStateError) as exc:
        start_stay_subscription_purchase(
            host=world["host"], plan=plan, idempotency_key="a1", period="ANNUAL"
        )
    assert exc.value.code == "period_unavailable"


def _offer_trial() -> None:
    """Operations turns the trial on in settings; it is off by default."""
    StayMonetizationSettings.objects.filter(pk=1).update(trial_plan=_plan("starter"))


def test_no_free_trial_is_offered(world):
    assert trial_available(world["host"]) is False

    with pytest.raises(StayStateError) as exc:
        start_stay_trial(host=world["host"])
    assert exc.value.code == "trial_unavailable"


def test_the_free_trial_runs_once_per_owner(world):
    _offer_trial()
    assert trial_available(world["host"]) is True

    sub = start_stay_trial(host=world["host"])

    assert sub.status == StaySubscription.Status.ACTIVE
    assert sub.period == StaySubscription.Period.TRIAL
    assert sub.plan.code == "starter"
    assert sub.ends_at - sub.starts_at == timedelta(days=30)
    assert sub.payment_attempt_id is None
    assert trial_available(world["host"]) is False
    StaySubscription.objects.filter(id=sub.id).update(status=StaySubscription.Status.EXPIRED)
    with pytest.raises(StayStateError) as exc:
        start_stay_trial(host=world["host"])
    assert exc.value.code == "trial_used"


def test_no_trial_while_a_paid_plan_runs(world):
    _offer_trial()
    sub = start_stay_subscription_purchase(
        host=world["host"], plan=_plan("growth"), idempotency_key=uuid.uuid4().hex
    )
    complete_stay_subscription_payment(payment_attempt_id=sub.payment_attempt_id)

    with pytest.raises(StayStateError) as exc:
        start_stay_trial(host=world["host"])
    assert exc.value.code == "plan_already_active"


def test_trial_endpoint_starts_it_and_the_plan_view_stops_offering_it(world):
    _offer_trial()
    client = _client(world["host_user"], "partner")

    started = client.post("/api/v1/partner/stays/subscription/trial")
    again = client.post("/api/v1/partner/stays/subscription/trial")
    body = client.get("/api/v1/partner/stays/subscription").data

    assert started.status_code == status.HTTP_201_CREATED
    assert started.data["period"] == "TRIAL"
    assert again.status_code == status.HTTP_400_BAD_REQUEST
    assert body["trial_available"] is False
    assert body["usage"]["property_limit"] == 1
    assert body["usage"]["room_limit"] == 10


# --- room limits ------------------------------------------------------------------------------


def test_the_free_plan_allows_two_rooms(world):
    prop = _draft(world)
    add_room(unit=_unit(prop), host=world["host"], number="102")
    add_room(unit=_unit(prop), host=world["host"], number="103")

    with pytest.raises(StayPlanCapError) as exc:
        submit_property(prop=prop, host=world["host"])
    assert exc.value.code == "plan_room_limit_reached"


def test_adding_a_room_to_a_live_listing_counts_at_once(world):
    prop = _live(world)
    add_room(unit=_unit(prop), host=world["host"], number="102")

    with pytest.raises(StayPlanCapError) as exc:
        add_room(unit=_unit(prop), host=world["host"], number="103")
    assert exc.value.code == "plan_room_limit_reached"


def test_rooms_of_a_draft_do_not_count(world):
    draft = _draft(world, "Draft")
    add_room(unit=_unit(draft), host=world["host"], number="102")
    add_room(unit=_unit(draft), host=world["host"], number="103")

    from apps.stay.monetisation import plan_usage  # noqa: PLC0415

    assert plan_usage(world["host"])["active_rooms"] == 0


# --- owner consent ----------------------------------------------------------------------------


@pytest.mark.contact_consent
def test_a_first_listing_cannot_go_live_until_the_owner_agrees(world):
    prop = _draft(world)
    assert prop.contact_consent_at is None

    with pytest.raises(StayStateError) as exc:
        submit_property(prop=prop, host=world["host"])
    assert exc.value.code == "contact_consent_required"


@pytest.mark.contact_consent
def test_agreeing_once_covers_every_property_now_and_later(world):
    first, second = _draft(world, "One"), _draft(world, "Two")

    share_host_contact(host=world["host"])

    first.refresh_from_db()
    second.refresh_from_db()
    later = _draft(world, "Three")
    assert first.contact_consent_at is not None
    assert second.contact_consent_at == first.contact_consent_at
    assert later.contact_consent_at == first.contact_consent_at


@pytest.mark.contact_consent
def test_the_owner_can_agree_but_not_switch_it_off(world):
    prop = _draft(world)
    owner = _client(world["host_user"], "partner")
    stranger = User.objects.create(phone_number="+919955551002", full_name="Other Host")
    url = f"/api/v1/partner/stays/properties/{prop.id}"

    other = _client(stranger, "partner").post(f"{url}/share-contact")
    on = owner.post(f"{url}/share-contact")
    off = owner.post(f"{url}/stop-sharing-contact")

    assert other.status_code in {403, 404}
    assert on.status_code == status.HTTP_200_OK
    assert on.data["contact_consent_at"] is not None
    assert off.status_code == status.HTTP_400_BAD_REQUEST
    prop.refresh_from_db()
    assert prop.contact_consent_at is not None


# --- featured options -------------------------------------------------------------------------


def test_an_extra_featured_slot_costs_99_plus_gst_for_thirty_days(world):
    _live(world)

    slot = start_featured_slot_purchase(host=world["host"], idempotency_key="f30", days=30)
    assert slot.payment_attempt.amount_paise == 9900 + 1782
    assert (slot.days, slot.base_paise, slot.gst_paise) == (30, 9900, 1782)

    complete_featured_slot_payment(payment_attempt_id=slot.payment_attempt_id)
    slot.refresh_from_db()
    assert slot.status == StayFeaturedSlot.Status.ACTIVE
    assert slot.ends_at - slot.starts_at == timedelta(days=30)


def test_a_featured_length_that_is_not_offered_is_refused(world):
    _live(world)

    with pytest.raises(StayStateError) as exc:
        start_featured_slot_purchase(host=world["host"], idempotency_key="f5", days=5)
    assert exc.value.code == "featured_option_invalid"


def test_featured_purchase_endpoint_takes_the_days(world):
    _live(world)
    client = _client(world["host_user"], "partner")

    response = client.post(
        "/api/v1/partner/stays/featured-slots",
        {"days": 30},
        format="json",
        HTTP_IDEMPOTENCY_KEY="f30-api",
    )

    assert response.status_code == status.HTTP_201_CREATED
    assert response.data["days"] == 30


# --- Ops change history -----------------------------------------------------------------------


def test_every_pricing_change_is_recorded_with_old_and_new_values(world):
    client = _client(world["ops"], "operations")

    changed = client.patch(
        "/api/v1/ops/stays/monetization-settings",
        {"gst_rate_bps": 1200, "free_contacts": 2},
        format="json",
    )
    unchanged = client.patch(
        "/api/v1/ops/stays/monetization-settings", {"gst_rate_bps": 1200}, format="json"
    )
    plan = _plan("growth")
    client.patch(
        f"/api/v1/ops/stay-subscription-plans/{plan.id}", {"price_paise": 44900}, format="json"
    )

    assert changed.status_code == unchanged.status_code == status.HTTP_200_OK
    events = AccessAuditEvent.objects.filter(action=PRICING_CHANGE_ACTION).order_by("created_at")
    assert events.count() == 2
    assert events[0].metadata["changes"] == {"gst_rate_bps": {"old": 1800, "new": 1200}}
    assert events[1].metadata["changes"] == {"price_paise": {"old": 39900, "new": 44900}}
    assert events[1].actor_id == world["ops"].id

    history = client.get("/api/v1/ops/stays/pricing-history").data["results"]
    assert history[0]["object_name"] == "Growth"
    assert history[0]["changes"]["price_paise"]["new"] == 44900


def test_only_operations_read_the_pricing_history(world):
    response = _client(world["host_user"], "partner").get("/api/v1/ops/stays/pricing-history")

    assert response.status_code in {401, 403}


# --- search filters and priority --------------------------------------------------------------


def _allow_two_free_properties() -> None:
    """These tests compare two of one owner's listings, and are not about the free limit."""
    StayMonetizationSettings.objects.filter(pk=1).update(free_property_limit=2)


def _ids(**filters) -> set:
    return {prop.id for prop in public_properties(**filters)}


def test_search_filters_by_furnishing_bathroom_amenities_and_layout(world):
    _allow_two_free_properties()
    wifi_flat = _live(world, "Flat")
    plain = _live(world, "Plain")
    Property.objects.filter(id=wifi_flat.id).update(
        structured_fields={"wifi": True, "parking": "Yes", "layout": "1 BHK"}
    )
    Unit.objects.filter(property=wifi_flat).update(
        attributes={"bathroom": "Attached", "furnishing": "Semi-furnished"}
    )
    Unit.objects.filter(property=plain).update(
        attributes={"bathroom": "Shared", "furnishing": "Unfurnished"}
    )

    assert _ids(furnishing="semi") == {wifi_flat.id}
    assert _ids(furnishing="unfurnished") == {plain.id}
    assert _ids(attached_bathroom=True) == {wifi_flat.id}
    assert _ids(amenities=("wifi", "parking")) == {wifi_flat.id}
    assert _ids(layout="1 BHK") == {wifi_flat.id}
    assert _ids(amenities=("not_an_amenity",)) == {wifi_flat.id, plain.id}


def test_available_now_skips_a_listing_whose_rooms_are_all_taken(world):
    _allow_two_free_properties()
    free = _live(world, "Free")
    full = _live(world, "Full")
    full.rooms.update(status="BOOKED")

    assert _ids(available_now=True) == {free.id}


def test_search_endpoint_takes_the_new_filters(world):
    prop = _live(world)
    Unit.objects.filter(property=prop).update(attributes={"bathroom": "Attached"})
    client = _client(world["ops"], "customer")

    found = client.get("/api/v1/stays", {"attached_bathroom": "true"}).data
    none = client.get("/api/v1/stays", {"furnishing": "furnished"}).data

    assert [row["id"] for row in found] == [str(prop.id)]
    assert none == []


def test_an_owner_on_a_priority_plan_lists_above_free_owners(world, django_user_model):
    from apps.catalog.models import ServiceVariant  # noqa: PLC0415
    from apps.partners.models import (  # noqa: PLC0415
        PartnerApplication,
        PartnerCapability,
        PartnerProfile,
    )

    free_user = django_user_model.objects.create(phone_number="+919955551003", full_name="Free")
    free_host = PartnerProfile.objects.create(user=free_user, display_name="Free Host")
    PartnerApplication.objects.create(partner=free_host, status=PartnerApplication.Status.APPROVED)
    PartnerCapability.objects.create(
        partner=free_host,
        variant=world["enquiry"],
        archetype=ServiceVariant.BookingArchetype.A9_STAY,
        status=PartnerCapability.Status.APPROVED,
    )
    newer_free = submit_property(
        prop=create_property(
            host=free_host,
            variant_id=world["enquiry"].id,
            title="Free",
            location_text="Madhapur, Hyderabad",
            nightly_rate_paise=150000,
            image_urls=[COVER],
        ),
        host=free_host,
    )
    newer_free.moderation_status = Property.ModerationStatus.APPROVED
    newer_free.save(update_fields=("moderation_status", "updated_at"))
    sub = start_stay_subscription_purchase(
        host=world["host"], plan=_plan("growth"), idempotency_key=uuid.uuid4().hex
    )
    complete_stay_subscription_payment(payment_attempt_id=sub.payment_attempt_id)
    priority = _live(world, "Growth owner")
    Property.objects.filter(id=priority.id).update(
        created_at=newer_free.created_at - timedelta(days=2)
    )

    rows = list(public_properties())

    assert [row.id for row in rows[:2]] == [priority.id, newer_free.id]
    assert rows[0].is_priority is True


# --- reminders --------------------------------------------------------------------------------


def test_customers_are_reminded_once_before_unused_credits_expire(world):  # noqa: ARG001
    customer = User.objects.create(phone_number="+919955551004", full_name="Guest")
    ends = timezone.now() + timedelta(days=7)
    StayContactPass.objects.create(
        customer=customer,
        plan=StayContactPlan.objects.get(code="basic"),
        credits_total=3,
        credits_used=1,
        status=StayContactPass.Status.ACTIVE,
        starts_at=timezone.now() - timedelta(days=83),
        ends_at=ends,
    )

    first = notify_expiring_contact_credits()
    notify_expiring_contact_credits()

    reminders = NotificationIntent.objects.filter(template_code="stay_contact_credits_expiring")
    assert first == 1
    assert reminders.count() == 1
    assert reminders.get().recipient_id == customer.id
