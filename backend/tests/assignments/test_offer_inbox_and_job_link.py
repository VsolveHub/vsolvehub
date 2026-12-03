"""The offer inbox holds offers still waiting on the Partner; an accepted offer leads to its job.

Two defects from the field (owner report, 2 December 2026):

- Every accepted offer stayed in "Your offers" for ever, so a job accepted a month ago sat above
  the live offer the Partner was being rung about.
- "Take this job" left the Partner on a list, because the offer never said which job it became.
"""

from datetime import timedelta
from http import HTTPStatus

import pytest
from django.core.management import call_command
from django.utils import timezone
from freezegun import freeze_time
from rest_framework.test import APIClient

from apps.assignments.group_services import accept_unit_offer, reconcile_group_dispatch
from apps.assignments.models import PartnerOffer
from apps.assignments.serializers import OfferSerializer
from apps.assignments.views import ACCEPTED_OFFER_INBOX_GRACE
from apps.carts.models import CheckoutSession
from apps.commerce.models import Booking, PaymentAttempt
from apps.commerce.providers import ProviderPayment
from apps.commerce.services import apply_provider_payment
from apps.identity.models import User
from apps.partners.models import PartnerProfile
from tests.assignments.same_day_offers import FROZEN_NOW, online_partner, same_day_offer
from tests.assignments.test_group_dispatch import _partner_client

pytestmark = pytest.mark.django_db(transaction=True)

CUSTOMER = "+919876543211"


def _booked_same_day_offer(*, suffix: str, phone: str, key: str) -> tuple[PartnerOffer, Booking]:
    """A same-day offer the Partner took and the Customer then paid for. Call under FROZEN_NOW.

    Only an instant (same-day) job goes through an offer; a scheduled one is assigned directly
    and never has one, which is why `create_booked_group` cannot stand in here.
    """

    partner = online_partner(suffix=suffix, variant_slugs=("switch-socket-repair",))
    offer = same_day_offer(phone=phone, key=key)
    accepted = accept_unit_offer(offer_id=offer.id, partner=partner)
    accepted.undo_deadline = timezone.now() - timedelta(seconds=1)
    accepted.save(update_fields=("undo_deadline",))
    unit = offer.fulfilment_unit
    assert unit is not None
    reconcile_group_dispatch(group_id=unit.booking_group_id)
    checkout = CheckoutSession.objects.get(booking_group_id=unit.booking_group_id)
    customer = APIClient()
    customer.force_authenticate(User.objects.get(phone_number=phone))
    started = customer.post(
        "/api/v1/payment-attempts/",
        {"checkout_id": str(checkout.id), "expected_checkout_version": checkout.version},
        format="json",
        HTTP_IDEMPOTENCY_KEY=f"{key}-payment",
    )
    assert started.status_code == HTTPStatus.ACCEPTED, started.json()
    attempt = PaymentAttempt.objects.get(id=started.json()["id"])
    order = apply_provider_payment(
        provider_code="fake",
        payment=ProviderPayment(
            provider_payment_id=f"fake_payment_{key}",
            provider_order_id=attempt.provider_order_id,
            amount_paise=attempt.amount_paise,
            currency=attempt.currency,
            status="captured",
        ),
    )
    assert order is not None
    offer.refresh_from_db()
    return offer, Booking.objects.get(fulfilment_unit=unit)


@freeze_time(FROZEN_NOW)
def test_an_accepted_offer_stays_briefly_then_leaves_the_inbox() -> None:
    call_command("seed_technician_catalog")
    partner = online_partner(suffix="71", variant_slugs=("switch-socket-repair",))
    offer = same_day_offer(phone=CUSTOMER, key="inbox-accepted-grace")
    client = _partner_client(partner)
    accept_unit_offer(offer_id=offer.id, partner=partner)

    just_accepted = client.get("/api/v1/partner/offers/")
    assert just_accepted.status_code == HTTPStatus.OK
    assert [row["id"] for row in just_accepted.json()["results"]] == [str(offer.id)]

    with freeze_time(FROZEN_NOW + ACCEPTED_OFFER_INBOX_GRACE + timedelta(seconds=1)):
        later = client.get("/api/v1/partner/offers/")

    assert later.status_code == HTTPStatus.OK
    assert later.json()["results"] == []
    # Hidden from the inbox only: the offer and its commitment are untouched.
    assert PartnerOffer.objects.get(id=offer.id).status == PartnerOffer.Status.COMMITTED


@freeze_time(FROZEN_NOW)
def test_a_committed_offer_with_no_response_time_is_not_listed() -> None:
    """Rows committed before `responded_at` was written have no age to judge; they are old."""

    call_command("seed_technician_catalog")
    partner = online_partner(suffix="72", variant_slugs=("switch-socket-repair",))
    offer = same_day_offer(phone=CUSTOMER, key="inbox-legacy-committed")
    client = _partner_client(partner)
    PartnerOffer.objects.filter(id=offer.id).update(
        status=PartnerOffer.Status.COMMITTED, responded_at=None
    )

    response = client.get("/api/v1/partner/offers/")

    assert response.status_code == HTTPStatus.OK
    assert response.json()["results"] == []


@freeze_time(FROZEN_NOW)
def test_an_offer_waiting_for_payment_has_no_job_yet() -> None:
    call_command("seed_technician_catalog")
    partner = online_partner(suffix="73", variant_slugs=("switch-socket-repair",))
    offer = same_day_offer(phone=CUSTOMER, key="inbox-no-booking-yet")
    client = _partner_client(partner)

    accepted = client.post(
        f"/api/v1/partner/offers/{offer.id}/accept/", HTTP_IDEMPOTENCY_KEY="inbox-no-booking-yet"
    )

    assert accepted.status_code == HTTPStatus.OK, accepted.json()
    assert accepted.json()["status"] == PartnerOffer.Status.COMMITTED
    assert accepted.json()["booking_id"] is None


@freeze_time(FROZEN_NOW)
def test_a_booked_offer_names_its_job_and_only_for_the_partner_who_holds_it() -> None:
    call_command("seed_technician_catalog")
    offer, booking = _booked_same_day_offer(
        suffix="74", phone="+919876543274", key="offer-job-link"
    )

    assert offer.status == PartnerOffer.Status.COMMITTED
    assert OfferSerializer(offer).data["booking_id"] == str(booking.id)

    # Operations moved the job to somebody else: this Partner's old offer no longer leads to it.
    other = PartnerProfile.objects.create(
        user=User.objects.create_user(phone_number="+919876509974"), display_name="Other"
    )
    Booking.objects.filter(id=booking.id).update(partner=other)
    offer.refresh_from_db()
    assert OfferSerializer(offer).data["booking_id"] is None


@freeze_time(FROZEN_NOW)
def test_an_offer_still_waiting_never_names_a_job() -> None:
    call_command("seed_technician_catalog")
    offer, _booking = _booked_same_day_offer(
        suffix="75", phone="+919876543275", key="offer-job-link-open"
    )
    PartnerOffer.objects.filter(id=offer.id).update(
        status=PartnerOffer.Status.OFFERED, expires_at=timezone.now() + timedelta(minutes=1)
    )
    offer.refresh_from_db()

    assert OfferSerializer(offer).data["booking_id"] is None
