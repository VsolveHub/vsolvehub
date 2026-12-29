"""Push through OneSignal (`MOBILE_PUSH_PROVIDER=onesignal`).

The defect this replaces: since the apps moved to OneSignal they register no Expo token, and the
only code that delivered PUSH intents sent to Expo tokens. Job offers, assignments and every
in-app notice therefore never reached a phone; the Partner saw an offer only by opening the app.
"""

from collections.abc import Iterator
from datetime import timedelta
from typing import Any
from unittest.mock import patch

import pytest
from django.test import override_settings
from django.utils import timezone

from apps.identity.models import User
from apps.mobile.onesignal_delivery import RING_ENDS_BEFORE_DEADLINE_SECONDS, offer_ring_seconds
from apps.notifications.models import NotificationDelivery, NotificationIntent
from apps.notifications.services import request_notification

pytestmark = pytest.mark.django_db(transaction=True)

SEND = "apps.notifications.onesignal.send_push_to_external_ids"
OFFER_ID = "11111111-1111-1111-1111-111111111111"


@pytest.fixture(autouse=True)
def onesignal_channel() -> Iterator[None]:
    with override_settings(
        MOBILE_PUSH_PROVIDER="onesignal",
        ONESIGNAL_PARTNER_APP_ID="partner-app",
        ONESIGNAL_PARTNER_REST_API_KEY="partner-key",
        ONESIGNAL_CUSTOMER_APP_ID="customer-app",
        ONESIGNAL_CUSTOMER_REST_API_KEY="customer-key",
        ONESIGNAL_PARTNER_OFFER_CHANNEL_ID="offers-channel",
        PARTNER_PORTAL_BASE_URL="https://partner.example",
    ):
        yield


def _accepted(**_kwargs: Any) -> dict[str, Any]:
    return {
        "success": True,
        "notification_id": "os-notification-1",
        "errors": [],
        "raw_response": {"id": "os-notification-1"},
        "http_status": 200,
    }


def _user(phone: str = "+919800000001") -> User:
    return User.objects.create_user(phone_number=phone)


def _offer_intent(user: User, *, expires_in: timedelta) -> NotificationIntent:
    return request_notification(
        recipient_id=user.id,
        purpose="partner.offer_created",
        channel=NotificationIntent.Channel.PUSH,
        audience=NotificationIntent.Audience.PARTNER,
        template_code="partner_offer_created",
        context={
            "offer_id": OFFER_ID,
            "expires_at": (timezone.now() + expires_in).isoformat(),
        },
        idempotency_key=f"offer-created:{OFFER_ID}",
    )


def test_a_job_offer_rings_the_partner_through_onesignal() -> None:
    user = _user()
    with patch(SEND, side_effect=_accepted) as send:
        intent = _offer_intent(user, expires_in=timedelta(seconds=45))

    intent.refresh_from_db()
    assert intent.status == NotificationIntent.Status.SENT
    kwargs = send.call_args.kwargs
    assert kwargs["external_ids"] == [str(user.id)]
    assert kwargs["app_id"] == "partner-app"
    assert kwargs["android_channel_id"] == "offers-channel"
    assert kwargs["ios_sound"] == "booking_alert.wav"
    assert 0 < kwargs["ttl"] <= 45
    assert kwargs["collapse_id"] == f"offer-{OFFER_ID}"
    assert kwargs["data"]["target"] == {"kind": "PARTNER_OFFERS", "id": OFFER_ID}
    # Not the dispatch screen's key: a unit offer opened /dispatch/{id}, a screen for another
    # kind of offer, when the Expo path set it.
    assert "dispatch_offer_id" not in kwargs["data"]
    delivery = NotificationDelivery.objects.get(intent=intent)
    assert delivery.provider == "onesignal"
    assert delivery.provider_message_id == "os-notification-1"


def test_a_job_offer_can_be_answered_from_the_alert_and_says_what_the_job_is() -> None:
    user = _user("+919800000002")
    with patch(SEND, side_effect=_accepted) as send:
        request_notification(
            recipient_id=user.id,
            purpose="partner.offer_created",
            channel=NotificationIntent.Channel.PUSH,
            audience=NotificationIntent.Audience.PARTNER,
            template_code="partner_offer_created",
            context={
                "offer_id": OFFER_ID,
                "expires_at": (timezone.now() + timedelta(seconds=45)).isoformat(),
                "service_label": "Cupboard / Hinge Repair",
                "area": "Hyderabad 500032",
                "net_paise": 20778,
            },
            idempotency_key=f"offer-created-rich:{OFFER_ID}",
        )

    kwargs = send.call_args.kwargs
    assert kwargs["buttons"] == [
        {"id": "accept", "text": "Accept"},
        {"id": "decline", "text": "Not for me"},
    ]
    assert kwargs["android_visibility"] == 1
    assert kwargs["heading"] == "New job · ₹207.78 to you"
    assert kwargs["body"] == "Cupboard / Hinge Repair · Hyderabad 500032"
    # What the phone's own full-screen alert reads, without opening the app.
    assert kwargs["data"]["service_label"] == "Cupboard / Hinge Repair"
    assert kwargs["data"]["area"] == "Hyderabad 500032"
    assert kwargs["data"]["net_paise"] == 20778
    assert kwargs["data"]["offer_id"] == OFFER_ID


def test_an_offer_without_the_new_facts_keeps_the_general_wording() -> None:
    user = _user("+919800000003")
    with patch(SEND, side_effect=_accepted) as send:
        _offer_intent(user, expires_in=timedelta(seconds=45))

    assert send.call_args.kwargs["heading"] == "New job offer"


def test_an_offer_that_already_lapsed_is_not_pushed() -> None:
    user = _user()
    with patch(SEND, side_effect=_accepted) as send:
        intent = _offer_intent(user, expires_in=timedelta(seconds=-5))

    send.assert_not_called()
    intent.refresh_from_db()
    assert intent.status == NotificationIntent.Status.FAILED
    assert NotificationDelivery.objects.get(intent=intent).failure_code == "offer_expired"


def test_nobody_subscribed_settles_the_intent_instead_of_retrying() -> None:
    user = _user()

    def no_device(**_kwargs: Any) -> dict[str, Any]:
        return {
            "success": False,
            "notification_id": "",
            "errors": ["All included players are not subscribed"],
            "raw_response": {},
            "http_status": 200,
        }

    with patch(SEND, side_effect=no_device):
        intent = _offer_intent(user, expires_in=timedelta(seconds=45))

    intent.refresh_from_db()
    assert intent.status == NotificationIntent.Status.FAILED
    assert NotificationDelivery.objects.get(intent=intent).failure_code == "no_subscribed_device"


def test_a_push_the_transport_writes_itself_is_not_sent_twice() -> None:
    """`OneSignalMessageTransport` creates its own PUSH intents and sends them itself."""
    user = _user()
    with patch(SEND, side_effect=_accepted) as send:
        request_notification(
            recipient_id=user.id,
            purpose="partner.offer",
            channel=NotificationIntent.Channel.PUSH,
            audience=NotificationIntent.Audience.PARTNER,
            template_code="partner.instant_dispatch_offer",
            context={},
        )

    send.assert_not_called()


def test_an_in_app_notice_is_copied_to_the_devices_once() -> None:
    user = _user()
    with patch(SEND, side_effect=_accepted) as send:
        notice = request_notification(
            recipient_id=user.id,
            purpose="partner.presence_ended",
            channel=NotificationIntent.Channel.IN_APP,
            audience=NotificationIntent.Audience.PARTNER,
            template_code="partner_went_offline",
            context={"reason": "You missed 2 job offers in a row."},
        )
        # Marking it read saves the row again, which fires the same signal.
        notice.read_at = timezone.now()
        notice.save(update_fields=("read_at",))

    assert send.call_count == 1
    assert send.call_args.kwargs["heading"] == "You are offline now"
    notice.refresh_from_db()
    assert notice.attempts == 1, "The copy is not a second delivery attempt."
    assert NotificationDelivery.objects.filter(intent=notice, provider="onesignal").count() == 1


def test_a_customer_notice_goes_to_the_customer_app() -> None:
    user = _user("+919800000002")
    with patch(SEND, side_effect=_accepted) as send:
        request_notification(
            recipient_id=user.id,
            purpose="booking.visit_progress",
            channel=NotificationIntent.Channel.IN_APP,
            audience=NotificationIntent.Audience.CUSTOMER,
            template_code="customer_visit_en_route",
            context={"partner_name": "Rohith", "service": "Door Repair"},
        )

    assert send.call_args.kwargs["app_id"] == "customer-app"


def test_a_coins_ready_notice_opens_the_customers_coins_in_the_browser() -> None:
    user = _user("+919800000003")
    with (
        override_settings(CUSTOMER_SITE_URL="https://vsolve.example"),
        patch(SEND, side_effect=_accepted) as send,
    ):
        request_notification(
            recipient_id=user.id,
            purpose="loyalty.coins_ready",
            channel=NotificationIntent.Channel.IN_APP,
            audience=NotificationIntent.Audience.CUSTOMER,
            template_code="customer_coins_ready",
            context={"coins": 50, "target_kind": "COINS", "target_id": OFFER_ID},
        )

    assert send.call_args.kwargs["url"] == "https://vsolve.example/account/coins"


# ---- Enquiry and visit offers ring like job offers ---------------------------------------------

ENQUIRY_PURPOSES = ("m2.invitation.received", "m2.fixed_visit_offer.received")


def _enquiry_notice(
    user: User, purpose: str, *, expires_in: timedelta | None, **extra: Any
) -> NotificationIntent:
    context: dict[str, Any] = {"amount": "₹1,200", **extra}
    if expires_in is not None:
        context["offer_id"] = OFFER_ID
        context["expires_at"] = (timezone.now() + expires_in).isoformat()
    return request_notification(
        recipient_id=user.id,
        purpose=purpose,
        channel=NotificationIntent.Channel.IN_APP,
        audience=NotificationIntent.Audience.PARTNER,
        template_code=purpose.replace(".", "_"),
        context=context,
        idempotency_key=f"{purpose}:{user.id}:{expires_in}",
    )


@pytest.mark.parametrize("purpose", ENQUIRY_PURPOSES)
def test_an_enquiry_offer_rings_on_the_loud_channel_with_both_buttons(purpose: str) -> None:
    user = _user("+919800000011")
    with patch(SEND, side_effect=_accepted) as send:
        _enquiry_notice(
            user,
            purpose,
            expires_in=timedelta(minutes=10),
            service_label="Cupboard Repair",
            area="Madhapur, Hyderabad",
            requested_start="2026-12-24T10:00:00+05:30",
            net_paise=120000,
        )

    kwargs = send.call_args.kwargs
    assert kwargs["android_channel_id"] == "offers-channel"
    assert kwargs["ios_sound"] == "booking_alert.wav"
    assert 0 < kwargs["ttl"] <= 600
    assert kwargs["collapse_id"] == f"offer-{OFFER_ID}"
    assert [button["id"] for button in kwargs["buttons"]] == ["accept", "decline"]
    data = kwargs["data"]
    assert data["purpose"] == purpose
    assert data["offer_id"] == OFFER_ID
    assert data["service_label"] == "Cupboard Repair"
    assert data["area"] == "Madhapur, Hyderabad"
    assert data["requested_start"] == "2026-12-24T10:00:00+05:30"
    assert data["net_paise"] == 120000
    assert data["expires_at"]
    assert "target" in data
    # Customer identity never rides in a push.
    assert not {"customer_name", "customer_phone", "address"} & set(data)


@pytest.mark.parametrize("purpose", ENQUIRY_PURPOSES)
def test_a_lapsed_enquiry_offer_is_not_pushed(purpose: str) -> None:
    user = _user("+919800000012")
    with patch(SEND, side_effect=_accepted) as send:
        notice = _enquiry_notice(user, purpose, expires_in=timedelta(seconds=-5))

    send.assert_not_called()
    # An in-app notice has its feed row and its push copy; the push copy is the one skipped.
    failure_codes = set(
        NotificationDelivery.objects.filter(intent=notice).values_list("failure_code", flat=True)
    )
    assert "offer_expired" in failure_codes


@pytest.mark.parametrize("purpose", ENQUIRY_PURPOSES)
def test_an_enquiry_without_a_deadline_is_an_ordinary_notice(purpose: str) -> None:
    user = _user("+919800000013")
    with patch(SEND, side_effect=_accepted) as send:
        _enquiry_notice(user, purpose, expires_in=None)

    kwargs = send.call_args.kwargs
    assert "buttons" not in kwargs
    assert "android_channel_id" not in kwargs
    assert "ios_sound" not in kwargs
    assert "offer_id" not in kwargs["data"]


def test_the_fixed_visit_title_names_the_earning() -> None:
    user = _user("+919800000014")
    with patch(SEND, side_effect=_accepted) as send:
        _enquiry_notice(user, "m2.fixed_visit_offer.received", expires_in=timedelta(minutes=10))

    assert send.call_args.kwargs["heading"] == "New visit offer: ₹1,200 to you"


def test_an_enquiry_offer_is_pushed_once_even_when_the_notice_is_saved_again() -> None:
    user = _user("+919800000015")
    with patch(SEND, side_effect=_accepted) as send:
        notice = _enquiry_notice(user, ENQUIRY_PURPOSES[0], expires_in=timedelta(minutes=10))
        notice.read_at = timezone.now()
        notice.save(update_fields=("read_at",))

    assert send.call_count == 1


def test_technician_and_crew_offers_keep_their_options() -> None:
    from apps.mobile.onesignal_delivery import CREW_OFFER_PURPOSE, _offer_options  # noqa: PLC0415

    soon = (timezone.now() + timedelta(minutes=2)).isoformat()
    crew = _offer_options({"offer_id": "x", "expires_at": soon}, is_crew_offer=True)
    technician = _offer_options({"offer_id": "x", "expires_at": soon})

    assert crew is not None
    assert "buttons" not in crew
    assert technician is not None
    assert [button["id"] for button in technician["buttons"]] == ["accept", "decline"]
    assert CREW_OFFER_PURPOSE == "m2.crew_offer.invited"


# ---- The phone rings for what the server marks, not for a list of its own --------------------
#
# The defect: the app kept its own list of job types that ring, and it fell behind the server's.
# Enquiry and crew offers went out as offers but reached 1.5.1 phones as a single beep.


def test_every_kind_of_offer_that_rings_has_a_heading_and_is_in_the_release_check() -> None:
    from apps.mobile.onesignal_delivery import _OFFER_PURPOSES, RING_LABELS  # noqa: PLC0415

    assert set(RING_LABELS) == _OFFER_PURPOSES


def test_a_job_offer_tells_the_phone_to_ring_and_for_how_long() -> None:
    user = _user("+919800000021")
    with patch(SEND, side_effect=_accepted) as send:
        _offer_intent(user, expires_in=timedelta(seconds=45))

    kwargs = send.call_args.kwargs
    data = kwargs["data"]
    assert data["ring"] is True
    assert data["ring_buttons"] is True
    assert data["ring_label"] == "New job"
    # The seconds left when it was sent, less the delivery margin: the phone counts them from the
    # moment it arrives and never reads its own clock, which can be minutes out.
    assert data["ring_seconds"] == kwargs["ttl"] - RING_ENDS_BEFORE_DEADLINE_SECONDS
    assert 0 < data["ring_seconds"] <= 45 - RING_ENDS_BEFORE_DEADLINE_SECONDS


# ---- The ring ends before the server's deadline ---------------------------------------------
#
# The defect: the phone rang for the offer's full TTL, counted from when the push landed (2 to 5 s
# after the server started the clock). An Accept in the last seconds of the ring reached the
# server after its deadline and was refused as "This offer has expired".


def test_a_visit_offer_stops_ringing_before_the_server_deadline() -> None:
    user = _user("+919800000024")
    with patch(SEND, side_effect=_accepted) as send:
        _enquiry_notice(user, "m2.fixed_visit_offer.received", expires_in=timedelta(seconds=45))

    kwargs = send.call_args.kwargs
    # The push may still be delivered for its whole lifetime; only the ring is shorter.
    assert 40 <= kwargs["ttl"] <= 45
    assert kwargs["data"]["ring_seconds"] == kwargs["ttl"] - RING_ENDS_BEFORE_DEADLINE_SECONDS


@pytest.mark.parametrize(
    ("ttl", "rings_for"),
    [(None, None), (45, 40), (6, 1), (5, 1), (1, 1)],
)
def test_offer_ring_seconds_ends_early_but_never_below_one_second(
    ttl: int | None, rings_for: int | None
) -> None:
    assert offer_ring_seconds(ttl) == rings_for


@pytest.mark.parametrize("purpose", ENQUIRY_PURPOSES)
def test_an_enquiry_offer_tells_the_phone_to_ring(purpose: str) -> None:
    user = _user("+919800000022")
    with patch(SEND, side_effect=_accepted) as send:
        _enquiry_notice(user, purpose, expires_in=timedelta(minutes=10))

    data = send.call_args.kwargs["data"]
    assert data["ring"] is True
    assert data["ring_buttons"] is True
    assert 0 < data["ring_seconds"] <= 600


def test_a_crew_offer_rings_without_answer_buttons() -> None:
    user = _user("+919800000023")
    with patch(SEND, side_effect=_accepted) as send:
        request_notification(
            recipient_id=user.id,
            purpose="m2.crew_offer.invited",
            channel=NotificationIntent.Channel.IN_APP,
            audience=NotificationIntent.Audience.PARTNER,
            template_code="m2_crew_offer_invited",
            context={
                "crew_size": "4 helpers",
                "days": 2,
                "amount": "₹4,800",
                "offer_id": OFFER_ID,
                "expires_at": (timezone.now() + timedelta(minutes=5)).isoformat(),
            },
            idempotency_key=f"crew-ring:{user.id}",
        )

    data = send.call_args.kwargs["data"]
    assert data["ring"] is True
    # Answered on its own screen, where the roster and the mix are checked first.
    assert data["ring_buttons"] is False
    assert data["ring_label"] == "New crew request"
    assert data["offer_id"] == OFFER_ID


@pytest.mark.parametrize("purpose", ENQUIRY_PURPOSES)
def test_an_ordinary_notice_never_rings(purpose: str) -> None:
    user = _user("+919800000024")
    with patch(SEND, side_effect=_accepted) as send:
        _enquiry_notice(user, purpose, expires_in=None)

    assert not {"ring", "ring_seconds", "ring_buttons"} & set(send.call_args.kwargs["data"])


def test_a_push_onesignal_sent_with_a_stale_subscription_listed_counts_as_sent() -> None:
    """OneSignal answers 200 with an id, and lists a stale subscription under `invalid_aliases`.

    Production, 22 December 2026: two partners' offers were recorded "no subscribed device" while
    one phone rang for both. The id is what says it went out.
    """
    import json  # noqa: PLC0415

    from apps.notifications import onesignal  # noqa: PLC0415

    user = _user("+919800000025")
    reply = {
        "id": "6655f3a0-60e0-4b13-84bf-ad167cdf5c28",
        "errors": {"invalid_aliases": {"external_id": [str(user.id)]}},
        "external_id": None,
    }
    # Outside the class: its `json` method would hide the module inside the class body.
    raw = json.dumps(reply).encode()

    class _Response:
        status_code = 200
        content = raw

        @staticmethod
        def json() -> dict[str, Any]:
            return reply

    with patch.object(onesignal, "_build_retry_session") as session:
        session.return_value.post.return_value = _Response()
        intent = _offer_intent(user, expires_in=timedelta(seconds=45))

    intent.refresh_from_db()
    assert intent.status == NotificationIntent.Status.SENT
    delivery = NotificationDelivery.objects.get(intent=intent)
    assert delivery.status == NotificationDelivery.Status.ACCEPTED
    assert delivery.provider_message_id == reply["id"]


_CARD = {
    "v": 1,
    "kind": "rental",
    "label": "New rental request",
    "chip": "TAXI RENTAL · CAB",
    "amount": "₹1,450",
}


def test_an_offer_push_carries_its_card_and_says_what_kind_of_offer_it_is() -> None:
    # Partner app 1.5.3 draws the card; a rental shares the ride's purpose, so its heading comes
    # from the card rather than from the purpose.
    user = _user("+919800000031")
    with patch(SEND, side_effect=_accepted) as send:
        request_notification(
            recipient_id=user.id,
            purpose="rides.rides_offer_new",
            channel=NotificationIntent.Channel.PUSH,
            audience=NotificationIntent.Audience.PARTNER,
            template_code="rides_offer_new",
            context={
                "ride_id": OFFER_ID,
                "offer_id": OFFER_ID,
                "amount": "₹1450",
                "pickup_distance_m": 2000,
                "pickup_km": "2.0",
                "trip_km": "40.0",
                "expires_at": (timezone.now() + timedelta(seconds=45)).isoformat(),
                "card": _CARD,
            },
            idempotency_key=f"rental-card:{user.id}",
        )

    data = send.call_args.kwargs["data"]
    assert data["card"] == _CARD
    assert data["ring_label"] == "New rental request"


def test_an_offer_without_a_card_keeps_the_purposes_heading() -> None:
    user = _user("+919800000032")
    with patch(SEND, side_effect=_accepted) as send:
        _offer_intent(user, expires_in=timedelta(seconds=45))

    data = send.call_args.kwargs["data"]
    assert "card" not in data
    assert data["ring_label"] == "New job"


def test_a_crew_offer_copied_from_the_feed_carries_its_card() -> None:
    user = _user("+919800000033")
    card = {"v": 1, "kind": "crew", "label": "New crew request", "amount": "₹6,000"}
    with patch(SEND, side_effect=_accepted) as send:
        request_notification(
            recipient_id=user.id,
            purpose="m2.crew_offer.invited",
            channel=NotificationIntent.Channel.IN_APP,
            audience=NotificationIntent.Audience.PARTNER,
            template_code="m2_crew_offer_invited",
            context={
                "crew_size": "3 workers",
                "days": 2,
                "amount": "₹6,000",
                "offer_id": OFFER_ID,
                "expires_at": (timezone.now() + timedelta(minutes=5)).isoformat(),
                "card": card,
            },
            idempotency_key=f"crew-card:{user.id}",
        )

    data = send.call_args.kwargs["data"]
    assert data["card"] == card
    assert data["ring_buttons"] is False
