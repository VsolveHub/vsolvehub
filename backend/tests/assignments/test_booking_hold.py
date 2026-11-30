"""How long a found professional is held for the Customer to pay (owner decision 2026-11-29)."""

from dataclasses import dataclass
from datetime import datetime, timedelta

import pytest
from django.conf import settings
from django.test import override_settings
from django.utils import timezone

from apps.assignments.group_services import accept_unit_offer, commit_unit_offer
from apps.assignments.models import PartnerOffer, Reservation
from apps.carts.models import BookingGroup, CheckoutSession
from tests.assignments.test_group_dispatch import _checkout, _quote
from tests.carts.test_fulfilment_planning import _add_item, _customer_context, _partner, _plan

pytestmark = pytest.mark.django_db(transaction=True)


@dataclass
class HeldBooking:
    group: BookingGroup
    reservation: Reservation
    #: The clock just before the booking was placed and just after the professional was held:
    #: the hold was set between the two, whichever way the professional was found.
    started: datetime
    finished: datetime


def _held_booking(*, key: str) -> HeldBooking:
    client, _customer, address_id, version = _customer_context()
    cart = _add_item(client, slug="switch-socket-repair", cart_version=version)
    _partner(suffix="48", variant_slugs=("switch-socket-repair",))
    plan = _plan(client, address_id=address_id, cart_version=int(cart["version"]))["plans"][0]
    quote = _quote(client, plan["id"], key=f"{key}-quote")
    started = timezone.now()
    checkout = _checkout(client, quote["id"], key=f"{key}-checkout")
    group = BookingGroup.objects.get(id=checkout["booking_group"]["id"])
    # An instant booking reserves the professional directly; otherwise they accept an offer and
    # commit to it. Both set the hold.
    offer = (
        PartnerOffer.objects.select_related("partner")
        .filter(fulfilment_unit__booking_group=group)
        .first()
    )
    if offer is not None:
        accept_unit_offer(offer_id=offer.id, partner=offer.partner)
        commit_unit_offer(offer_id=offer.id, partner=offer.partner)
    finished = timezone.now()
    group.refresh_from_db()
    reservation = Reservation.objects.get(
        fulfilment_unit__booking_group=group, status=Reservation.Status.TENTATIVE
    )
    return HeldBooking(group=group, reservation=reservation, started=started, finished=finished)


def test_a_found_professional_is_held_ten_minutes_by_default() -> None:
    assert settings.M1_BOOKING_HOLD_SECONDS == 600

    held = _held_booking(key="hold-default")

    assert held.group.status == BookingGroup.Status.PAYMENT_PENDING
    hold = timedelta(seconds=600)
    assert held.started + hold <= held.reservation.expires_at <= held.finished + hold


@override_settings(M1_BOOKING_HOLD_SECONDS=900)
def test_the_hold_follows_the_setting_and_the_checkout_follows_the_hold() -> None:
    held = _held_booking(key="hold-setting")

    hold = timedelta(seconds=900)
    assert held.started + hold <= held.reservation.expires_at <= held.finished + hold
    # Payment can be started until the hold ends, not only for the shared five-minute window.
    checkout = CheckoutSession.objects.get(booking_group=held.group)
    assert checkout.expires_at == held.reservation.expires_at
