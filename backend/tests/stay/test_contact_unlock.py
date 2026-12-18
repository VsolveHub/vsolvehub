"""Customers unlock an owner's contact before they see who it is.

Covers what search and the property page hide, the two free contacts, paid contact packages
(with GST), one unlock covering every listing of the same owner, the daily limit, "wrong number"
reports, and enquiries staying free.
"""

from datetime import time, timedelta

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.catalog.models import ServiceVariant
from apps.commerce.models import PaymentAttempt
from apps.identity.models import Role, User, UserRole
from apps.partners.models import PartnerApplication, PartnerCapability, PartnerProfile
from apps.stay.models import (
    Property,
    StayContactPass,
    StayContactPlan,
    StayContactUnlock,
    StayMonetizationSettings,
    StayVisit,
    VisitSlot,
)
from apps.stay.monetisation import (
    assert_no_contact_details,
    complete_contact_plan_payment,
    contains_contact_details,
    flag_unlock,
    replace_unlock_credit,
    start_contact_plan_purchase,
    unlock_contact,
    unlock_state,
)
from apps.stay.serializers import StayVisitSerializer
from apps.stay.services import (
    StayStateError,
    create_enquiry,
    create_property,
    moderate_property,
    submit_property,
)
from apps.stay.visits import request_visit
from tests.helpers import force_role_client

pytestmark = [pytest.mark.django_db, pytest.mark.contact_gate]

COVER = "https://cdn.example.com/stay-cover.jpg"
HOST_PHONE = "+919944440001"
FREE_CONTACTS = 2
BASIC_PRICE = 9900
BASIC_TOTAL = 11682  # 9900 + 18% GST (1782)
BASIC_CREDITS = 3

_OWNER_SEQ = iter(range(1, 10_000))


def _other_owner(world) -> PartnerProfile:
    """Another approved stays owner: unlocks are counted per owner."""
    n = next(_OWNER_SEQ)
    user = User.objects.create(phone_number=f"+91966{n:07d}", full_name=f"Owner {n}")
    owner = PartnerProfile.objects.create(user=user, display_name=f"Owner {n} Stays")
    PartnerApplication.objects.create(partner=owner, status=PartnerApplication.Status.APPROVED)
    PartnerCapability.objects.create(
        partner=owner,
        variant=world["enquiry"],
        archetype=ServiceVariant.BookingArchetype.A9_STAY,
        status=PartnerCapability.Status.APPROVED,
    )
    return owner


def _live(
    world, title: str = "Sri Sai Luxury PG", *, host: PartnerProfile | None = None
) -> Property:
    owner = host or world["host"]
    owner.paid_stays_trusted_at = timezone.now()
    owner.save(update_fields=("paid_stays_trusted_at",))
    prop = create_property(
        host=owner,
        variant_id=world["enquiry"].id,
        title=title,
        location_text="Gachibowli, Hyderabad",
        nightly_rate_paise=150000,
        image_urls=[COVER],
        address="Plot 12, Road 4, Gachibowli",
    )
    submit_property(prop=prop, host=owner)
    # Approved by Operations: a submitted listing waits for review.
    prop.refresh_from_db()
    moderate_property(prop=prop, actor=owner.user, action="APPROVE", reason="Looks good")
    prop.refresh_from_db()
    return prop


def _elsewhere(world, title: str) -> Property:
    """A live listing of a different owner."""
    return _live(world, title, host=_other_owner(world))


_GUEST_SEQ = iter(range(10_000_000))


def _guest() -> User:
    return User.objects.create(phone_number=f"+91977{next(_GUEST_SEQ):07d}", full_name="Guest")


def _client(user: User | None) -> APIClient:
    if user is None:
        return APIClient()
    role, _ = Role.objects.get_or_create(code="customer", defaults={"name": "Customer"})
    UserRole.objects.get_or_create(user=user, role=role, revoked_at=None)
    return force_role_client(user=user, role_code="customer")


def _basic_plan() -> StayContactPlan:
    return StayContactPlan.objects.get(code="basic")


# --- what stays hidden ----------------------------------------------------------------------


def test_search_and_detail_hide_the_owner_and_property_name(world):
    prop = _live(world)

    listing = _client(None).get("/api/v1/stays").data
    detail = _client(None).get(f"/api/v1/stays/{prop.slug}").data

    for body in (next(row for row in listing if row["id"] == str(prop.id)), detail):
        assert "Sri Sai" not in body["title"]
        assert body["host_name"] == "Verified owner"
        assert not body.get("host_phone")
        assert "address" not in body
    assert detail["host_phone"] == ""
    assert "sri-sai" not in prop.slug


def test_search_text_does_not_match_the_hidden_property_name(world):
    _live(world)

    results = _client(None).get("/api/v1/stays", {"q": "Sri Sai"}).data

    assert results == []


def test_contact_endpoint_hides_details_until_unlocked(world):
    prop = _live(world)
    guest = _guest()

    anonymous = _client(None).get(f"/api/v1/stays/{prop.id}/contact")
    signed_in = _client(guest).get(f"/api/v1/stays/{prop.id}/contact")

    assert anonymous.data["contact"] is None
    assert anonymous.data["unlock_state"]["next_action"] == "SIGN_IN"
    assert "no-store" in anonymous["Cache-Control"]
    assert signed_in.data["contact"] is None
    assert signed_in.data["unlock_state"]["next_action"] == "USE_FREE"
    assert signed_in.data["unlock_state"]["free_remaining"] == FREE_CONTACTS


def test_unlock_reveals_name_phone_and_address(world):
    prop = _live(world)
    guest = _guest()

    response = _client(guest).post(f"/api/v1/stays/{prop.id}/unlock")

    assert response.status_code == 200
    contact = response.data["contact"]
    assert contact["property_name"] == "Sri Sai Luxury PG"
    assert contact["owner_name"] == "Publish Host Stays"
    assert contact["phone"] == HOST_PHONE
    assert contact["address"] == "Plot 12, Road 4, Gachibowli"
    assert response.data["unlock_state"]["next_action"] == "UNLOCKED"


def test_the_host_always_sees_their_own_contact(world):
    prop = _live(world)

    state = unlock_state(world["host_user"], prop)

    assert state["is_unlocked"] is True
    assert unlock_contact(customer=world["host_user"], prop=prop) is None


# --- free contacts and plans ----------------------------------------------------------------


def test_two_free_contacts_then_a_plan_is_required(world):
    guest = _guest()
    props = [_elsewhere(world, f"Stay {n}") for n in range(FREE_CONTACTS + 1)]

    for prop in props[:FREE_CONTACTS]:
        assert unlock_contact(customer=guest, prop=prop).source == StayContactUnlock.Source.FREE

    assert unlock_state(guest, props[-1])["next_action"] == "BUY_PLAN"
    with pytest.raises(StayStateError) as exc:
        unlock_contact(customer=guest, prop=props[-1])
    assert exc.value.code == "contact_plan_required"


def test_unlocking_the_same_property_twice_costs_once(world):
    guest = _guest()
    prop = _live(world)

    first = unlock_contact(customer=guest, prop=prop)
    again = unlock_contact(customer=guest, prop=prop)

    assert first.id == again.id
    assert StayContactUnlock.objects.filter(customer=guest).count() == 1
    assert unlock_state(guest, _elsewhere(world, "Other"))["free_remaining"] == FREE_CONTACTS - 1


def test_one_unlock_covers_every_listing_of_the_same_owner(world):
    guest = _guest()
    first = _live(world, "First")
    second = _live(world, "Second")

    unlock_contact(customer=guest, prop=first)

    state = unlock_state(guest, second)
    assert state["is_unlocked"] is True
    assert state["free_remaining"] == FREE_CONTACTS - 1
    assert unlock_contact(customer=guest, prop=second).property_id == first.id
    assert StayContactUnlock.objects.filter(customer=guest).count() == 1
    contact = _client(guest).get(f"/api/v1/stays/{second.id}/contact").data["contact"]
    assert contact["phone"] == HOST_PHONE


def test_free_contacts_follow_the_ops_setting(world):
    StayMonetizationSettings.objects.filter(pk=1).update(free_contacts=1)
    guest = _guest()

    unlock_contact(customer=guest, prop=_live(world, "One"))

    assert unlock_state(guest, _elsewhere(world, "Two"))["next_action"] == "BUY_PLAN"


def test_plan_purchase_unlocks_the_property_on_capture_and_leaves_the_rest(world):
    StayMonetizationSettings.objects.filter(pk=1).update(free_contacts=0)
    guest = _guest()
    prop = _live(world)
    plan = _basic_plan()

    contact_pass = start_contact_plan_purchase(
        customer=guest, plan=plan, prop=prop, idempotency_key="k1"
    )
    assert contact_pass.payment_attempt.purpose == PaymentAttempt.Purpose.A9_STAY_CONTACT_PLAN
    assert contact_pass.payment_attempt.amount_paise == BASIC_TOTAL
    assert (contact_pass.base_paise, contact_pass.gst_paise) == (BASIC_PRICE, 1782)
    assert unlock_state(guest, prop)["is_unlocked"] is False

    complete_contact_plan_payment(payment_attempt_id=contact_pass.payment_attempt_id)
    complete_contact_plan_payment(payment_attempt_id=contact_pass.payment_attempt_id)

    contact_pass.refresh_from_db()
    assert contact_pass.status == StayContactPass.Status.ACTIVE
    assert contact_pass.credits_used == 1
    assert unlock_state(guest, prop)["is_unlocked"] is True
    other = _elsewhere(world, "Next")
    assert unlock_state(guest, other)["next_action"] == "USE_PLAN"
    assert unlock_state(guest, other)["plan_credits_remaining"] == BASIC_CREDITS - 1


def test_starting_the_same_plan_twice_reuses_the_payment(world):
    guest = _guest()
    prop = _live(world)

    first = start_contact_plan_purchase(
        customer=guest, plan=_basic_plan(), prop=prop, idempotency_key="a"
    )
    second = start_contact_plan_purchase(
        customer=guest, plan=_basic_plan(), prop=prop, idempotency_key="b"
    )

    assert first.id == second.id


def test_plan_credits_end_with_the_plan(world):
    StayMonetizationSettings.objects.filter(pk=1).update(free_contacts=0)
    guest = _guest()
    StayContactPass.objects.create(
        customer=guest,
        plan=_basic_plan(),
        credits_total=BASIC_CREDITS,
        status=StayContactPass.Status.ACTIVE,
        starts_at=timezone.now() - timedelta(days=31),
        ends_at=timezone.now() - timedelta(minutes=1),
    )

    assert unlock_state(guest, _live(world))["next_action"] == "BUY_PLAN"


def test_inactive_plan_cannot_be_bought(world):
    plan = _basic_plan()
    plan.is_active = False
    plan.save(update_fields=("is_active",))

    with pytest.raises(StayStateError) as exc:
        start_contact_plan_purchase(
            customer=_guest(), plan=plan, prop=_live(world), idempotency_key="x"
        )
    assert exc.value.code == "plan_unavailable"


def test_a_customer_cannot_see_another_customers_plan_payment(world):
    guest = _guest()
    contact_pass = start_contact_plan_purchase(
        customer=guest, plan=_basic_plan(), prop=_live(world), idempotency_key="own"
    )

    response = _client(_guest()).get(f"/api/v1/payment-attempts/{contact_pass.payment_attempt_id}/")

    assert response.status_code in {403, 404}


# --- limits and abuse -----------------------------------------------------------------------


def test_daily_unlock_limit(world):
    StayMonetizationSettings.objects.filter(pk=1).update(daily_unlock_limit=1, free_contacts=5)
    guest = _guest()
    unlock_contact(customer=guest, prop=_live(world, "One"))

    with pytest.raises(StayStateError) as exc:
        unlock_contact(customer=guest, prop=_elsewhere(world, "Two"))
    assert exc.value.code == "daily_unlock_limit"


def test_a_paused_property_cannot_be_unlocked(world):
    prop = _live(world)
    Property.objects.filter(id=prop.id).update(listing_status=Property.ListingStatus.PAUSED)
    prop.refresh_from_db()

    with pytest.raises(StayStateError) as exc:
        unlock_contact(customer=_guest(), prop=prop)
    assert exc.value.code == "property_unavailable"


def test_contact_details_are_refused_in_public_text():
    assert contains_contact_details("Call 98765 43210 for rooms")
    assert contains_contact_details("mail owner@example.com")
    assert contains_contact_details("see wa.me/919876543210")
    assert not contains_contact_details("Rent 8500 a month, 2 sharing, near metro")
    with pytest.raises(StayStateError) as exc:
        assert_no_contact_details(description="WhatsApp 9876543210")
    assert exc.value.code == "contact_details_not_allowed"


def test_a_property_description_with_a_phone_number_is_refused(world):
    with pytest.raises(StayStateError):
        create_property(
            host=world["host"],
            variant_id=world["enquiry"].id,
            title="Stay",
            description="Call 9876543210",
            location_text="Gachibowli",
        )


# --- wrong number reports -------------------------------------------------------------------


def test_reported_contact_gets_one_credit_back(world):
    guest = _guest()
    unlock = unlock_contact(customer=guest, prop=_live(world))

    flag_unlock(unlock=unlock, customer=guest, reason="Number not reachable")
    replace_unlock_credit(unlock=unlock)

    unlock.refresh_from_db()
    assert unlock.flagged_at is not None
    assert unlock.credit_replaced_at is not None
    refund = StayContactPass.objects.get(customer=guest, plan__isnull=True)
    assert refund.credits_total == 1
    assert refund.status == StayContactPass.Status.ACTIVE
    with pytest.raises(StayStateError):
        replace_unlock_credit(unlock=unlock)


def test_flag_endpoint_and_my_unlocks(world):
    guest = _guest()
    prop = _live(world)
    unlock = unlock_contact(customer=guest, prop=prop)
    client = _client(guest)

    mine = client.get("/api/v1/me/stay-unlocks").data["results"]
    flagged = client.post(
        f"/api/v1/me/stay-unlocks/{unlock.id}/flag", {"reason": "Broker"}, format="json"
    )
    stranger = _client(_guest()).post(
        f"/api/v1/me/stay-unlocks/{unlock.id}/flag", {"reason": "x"}, format="json"
    )

    assert mine[0]["contact"]["phone"] == HOST_PHONE
    assert flagged.status_code == 200
    assert stranger.status_code == 404


# --- enquiries and visits stay free ---------------------------------------------------------


def test_enquiring_requires_unlock(world):
    guest = _guest()
    prop = _live(world)
    check_in = timezone.localdate() + timedelta(days=7)

    with pytest.raises(StayStateError) as error:
        create_enquiry(customer=guest, property_id=prop.id, check_in=check_in, length=3)
    assert error.value.code == "contact_locked"
    unlock_contact(customer=guest, prop=prop)
    enquiry = create_enquiry(customer=guest, property_id=prop.id, check_in=check_in, length=3)

    assert enquiry.property_id == prop.id
    assert StayContactUnlock.objects.filter(customer=guest).exists()
    assert unlock_state(guest, prop)["free_remaining"] == FREE_CONTACTS - 1
    from apps.stay.serializers import StayEnquirySerializer  # noqa: PLC0415

    assert StayEnquirySerializer(enquiry).data["host_phone"] == HOST_PHONE
    StayContactUnlock.objects.filter(customer=guest).delete()
    assert StayEnquirySerializer(enquiry).data["host_phone"] == ""


def test_enquire_endpoint_refuses_a_customer_who_has_not_unlocked(world):
    prop = _live(world)

    response = _client(_guest()).post(
        "/api/v1/stays/enquire",
        {
            "property_id": str(prop.id),
            "check_in": str(timezone.localdate() + timedelta(days=7)),
            "price_period": "MONTH",
            "stay_length": 3,
        },
        format="json",
    )

    assert response.status_code == 400


def test_visit_requires_unlock_and_serializer_checks_existing_record(world):

    prop = _live(world)
    prop.visits_enabled = True
    prop.save(update_fields=("visits_enabled",))
    guest = _guest()
    day = timezone.localdate() + timedelta(days=3)
    slot = VisitSlot.objects.create(
        property=prop,
        weekday=day.weekday(),
        start_time=time(10),
        end_time=time(11),
    )
    with pytest.raises(StayStateError) as error:
        request_visit(customer=guest, property_id=prop.id, slot_id=slot.id, visit_date=day)
    assert error.value.code == "contact_locked"
    unlock = unlock_contact(customer=guest, prop=prop)
    visit = request_visit(customer=guest, property_id=prop.id, slot_id=slot.id, visit_date=day)
    visit.status = StayVisit.Status.ACCEPTED
    assert StayVisitSerializer(visit).data["host_phone"] == HOST_PHONE
    unlock.delete()
    assert StayVisitSerializer(visit).data["host_phone"] == ""


# --- the plan payment through the shared payment flow ----------------------------------------


def _gateway(attempt: PaymentAttempt, *, payment_id: str, status: str, reason: str = "") -> None:
    from apps.commerce.providers import ProviderPayment  # noqa: PLC0415
    from apps.commerce.services import apply_provider_payment  # noqa: PLC0415

    apply_provider_payment(
        provider_code=attempt.provider,
        payment=ProviderPayment(
            provider_payment_id=payment_id,
            provider_order_id=attempt.provider_order_id,
            amount_paise=attempt.gateway_amount_paise,
            currency=attempt.currency,
            status=status,
            failure_reason=reason,
        ),
    )
    attempt.refresh_from_db()


def _plan_payment(world, key: str = "gw"):
    from apps.commerce.services import create_provider_order  # noqa: PLC0415

    StayMonetizationSettings.objects.filter(pk=1).update(free_contacts=0)
    guest = _guest()
    prop = _live(world)
    contact_pass = start_contact_plan_purchase(
        customer=guest, plan=_basic_plan(), prop=prop, idempotency_key=key
    )
    attempt = create_provider_order(attempt_id=contact_pass.payment_attempt_id)
    return guest, prop, contact_pass, attempt


def test_a_captured_plan_payment_activates_the_plan_once_even_when_replayed(world):
    guest, prop, contact_pass, attempt = _plan_payment(world)

    _gateway(attempt, payment_id="pay_ok", status="captured")
    _gateway(attempt, payment_id="pay_ok", status="captured")

    contact_pass.refresh_from_db()
    assert attempt.status == PaymentAttempt.Status.CAPTURED
    assert contact_pass.status == StayContactPass.Status.ACTIVE
    assert contact_pass.credits_used == 1
    assert unlock_state(guest, prop)["is_unlocked"] is True
    assert unlock_state(guest, _elsewhere(world, "Next"))["plan_credits_remaining"] == (
        BASIC_CREDITS - 1
    )


def test_a_late_failure_after_the_plan_was_paid_changes_nothing(world):
    guest, prop, contact_pass, attempt = _plan_payment(world)
    _gateway(attempt, payment_id="pay_ok", status="captured")

    _gateway(attempt, payment_id="pay_declined", status="failed", reason="Card declined")

    contact_pass.refresh_from_db()
    # Refunds go to this id, so a stale failure must not replace it.
    assert attempt.provider_payment_id == "pay_ok"
    assert attempt.status == PaymentAttempt.Status.CAPTURED
    assert attempt.failure_reason == ""
    assert contact_pass.status == StayContactPass.Status.ACTIVE
    assert unlock_state(guest, prop)["is_unlocked"] is True


def test_a_declined_plan_payment_unlocks_nothing_and_keeps_the_reason(world):
    guest, prop, contact_pass, attempt = _plan_payment(world)

    _gateway(attempt, payment_id="pay_declined", status="failed", reason="Card declined by bank")
    _gateway(attempt, payment_id="pay_declined", status="failed", reason="Card declined by bank")

    contact_pass.refresh_from_db()
    assert attempt.status == PaymentAttempt.Status.FAILED
    assert attempt.failure_reason == "Card declined by bank"
    assert contact_pass.status != StayContactPass.Status.ACTIVE
    assert unlock_state(guest, prop)["is_unlocked"] is False


def test_a_new_try_after_a_declined_plan_payment_can_still_be_paid(world):
    guest, prop, _first, attempt = _plan_payment(world, key="try-1")
    _gateway(attempt, payment_id="pay_declined", status="failed")

    from apps.commerce.services import create_provider_order  # noqa: PLC0415

    retry = start_contact_plan_purchase(
        customer=guest, plan=_basic_plan(), prop=prop, idempotency_key="try-2"
    )
    assert retry.payment_attempt_id != attempt.id
    second = create_provider_order(attempt_id=retry.payment_attempt_id)
    _gateway(second, payment_id="pay_ok", status="captured")

    retry.refresh_from_db()
    assert retry.status == StayContactPass.Status.ACTIVE
    assert unlock_state(guest, prop)["is_unlocked"] is True


def test_a_payment_for_a_different_amount_unlocks_nothing(world):
    from apps.commerce.providers import ProviderPayment  # noqa: PLC0415
    from apps.commerce.services import apply_provider_payment  # noqa: PLC0415

    guest, prop, contact_pass, attempt = _plan_payment(world)
    apply_provider_payment(
        provider_code=attempt.provider,
        payment=ProviderPayment(
            provider_payment_id="pay_short",
            provider_order_id=attempt.provider_order_id,
            amount_paise=attempt.gateway_amount_paise - 100,
            currency=attempt.currency,
            status="captured",
        ),
    )

    contact_pass.refresh_from_db()
    assert contact_pass.status != StayContactPass.Status.ACTIVE
    assert unlock_state(guest, prop)["is_unlocked"] is False
