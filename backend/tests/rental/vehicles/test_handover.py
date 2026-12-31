"""Handing a vehicle over: the order, the code, who sees what, and the tools' way unchanged."""

import json
from dataclasses import dataclass
from datetime import timedelta
from typing import Any

import pytest
from django.utils import timezone

from apps.foundation.storage import VerifiedObject
from apps.identity.models import AccessAuditEvent
from apps.notifications.models import NotificationIntent
from apps.notifications.templates_registry import render_notification
from apps.rental import transport
from apps.rental.models import RentalBooking, RentalTransportRequest
from apps.rental.services import (
    RentalStateError,
    cancel_booking,
    create_booking,
    handover_booking,
    return_booking,
)
from apps.rental.vehicles import bookings, conditions, handover, licences
from apps.rental.vehicles.models import (
    ConditionPhoto,
    ConditionRecord,
    RentalVehicle,
    VehicleBooking,
    VehiclePaper,
)
from apps.rental.vehicles.reminders import send_handover_reminders
from tests.rental.conftest import role_client
from tests.rental.test_transport_flow import _asset as make_tool
from tests.rental.vehicles.booking_helpers import ask_delivery, book, license_for, pay, person
from tests.rental.vehicles.conftest import DIGEST, FILE, FakeStorage

MINE = "/api/v1/me/rentals/vehicles"
THEIRS = "/api/v1/partner/rentals/vehicles/bookings"
CAR_ANGLES = ("FRONT", "REAR", "LEFT", "RIGHT", "INTERIOR", "DASHBOARD")
PHOTO = {"content_type": "image/jpeg", "size_bytes": len(FILE), "sha256": DIGEST}

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def photo_storage(monkeypatch: pytest.MonkeyPatch) -> FakeStorage:
    fake = FakeStorage(stored=VerifiedObject(len(FILE), "image/jpeg", DIGEST))
    monkeypatch.setattr(licences, "licence_storage", lambda: fake)
    monkeypatch.setattr(conditions, "condition_storage", lambda: fake)
    return fake


@pytest.fixture
def driver(live: RentalVehicle, photo_storage: FakeStorage) -> Any:  # noqa: ARG001
    customer = person("+919800000091", "Rahul Kumar")
    license_for(customer, live)
    return customer


def start_now(booking: RentalBooking, *, hours_ago: float = 1) -> RentalBooking:
    """The booked start time has come. Below zero: it is still that many hours away."""
    starts_at = timezone.now() - timedelta(hours=hours_ago)
    VehicleBooking.objects.filter(pk=booking.pk).update(
        starts_at=starts_at, ends_at=starts_at + timedelta(days=2)
    )
    return bookings.vehicle_bookings().get(pk=booking.pk)


@dataclass
class Handover:
    """Both sides of one paid booking, through the real addresses."""

    booking: RentalBooking
    partner: Any
    customer: Any

    def theirs(self, path: str = "") -> str:
        return f"{THEIRS}/{self.booking.pk}/handover{path}"

    def mine(self, path: str = "") -> str:
        return f"{MINE}/{self.booking.pk}/handover{path}"

    def check(self, *, matches: bool = True) -> Any:
        return self.partner.post(self.theirs("/licence"), {"matches": matches}, format="json")

    def photos(self, angles: tuple[str, ...] = CAR_ANGLES) -> list[str]:
        """Rows straight in the table, so a refusal under test is the record's own."""
        return [
            str(
                conditions.start_upload(
                    rental=self.booking.vehicle_rental, taken_by="PARTNER", angle=angle, **PHOTO
                ).photo.pk
            )
            for angle in angles
        ]

    def record(self, **changes: Any) -> Any:
        body = {
            "odometer_km": 24580,
            "fuel_percent": 100,
            "marks": "Small mark on left door",
            "items": ["PRIMARY_KEY", "VEHICLE_PAPERS"],
            **changes,
        }
        body.setdefault("photo_ids", self.photos())
        return self.partner.post(self.theirs("/condition"), body, format="json")

    def answer(self, *, matches: bool = True, **changes: Any) -> Any:
        record = handover.latest_record(self.booking)
        body = {"record_id": str(record.pk) if record else "", "matches": matches, **changes}
        return self.customer.post(self.mine(), body, format="json")

    def enter(self, code: str) -> Any:
        return self.partner.post(self.theirs(), {"code": code}, format="json")

    def stored_code(self) -> str:
        return RentalBooking.objects.get(pk=self.booking.pk).handover_pin_hash

    def seen(self) -> Any:
        return self.customer.get(self.mine()).json()

    def status(self) -> str:
        return RentalBooking.objects.get(pk=self.booking.pk).status


@pytest.fixture
def paid(live: RentalVehicle, driver: Any, owner_client: Any) -> Handover:
    return Handover(pay(book(driver, live)), owner_client, role_client(driver, "customer"))


@pytest.fixture
def ready(paid: Handover) -> Handover:
    paid.booking = start_now(paid.booking)
    return paid


def code_of(response: Any) -> str:
    assert response.status_code == 400, response.content
    return str(response.json()["error"]["code"])


def told(template: str) -> int:
    return NotificationIntent.objects.filter(template_code=template).count()


# The order -----------------------------------------------------------------------------------


def test_the_whole_handover(ready: Handover) -> None:
    assert ready.partner.get(ready.theirs()).json()["step"] == "LICENCE"
    assert ready.check().json()["step"] == "CONDITION"

    sent = ready.record()
    assert sent.status_code == 201, sent.content
    assert sent.json()["step"] == "WAITING"
    assert told("rental_condition_ready") == 1

    seen = ready.seen()
    assert seen["condition"]["odometer_km"] == 24580
    assert [photo["angle"] for photo in seen["condition"]["photos"]] == list(CAR_ANGLES)
    assert all(
        photo["url"].startswith("https://storage.test") for photo in seen["condition"]["photos"]
    )

    confirmed = ready.answer().json()
    assert confirmed["step"] == "CODE"
    assert len(confirmed["code"]) == 4
    assert told("rental_condition_confirmed") == 1

    done = ready.enter(confirmed["code"])
    assert done.status_code == 200, done.content
    assert done.json()["step"] == "DONE"
    assert ready.status() == "HANDOVER"
    assert VehicleBooking.objects.get(pk=ready.booking.pk).handed_over_at is not None
    assert told("rental_handed_over_customer") == 1
    # A used code is not shown again, and a double tap changes nothing.
    assert ready.seen()["code"] == ""
    assert ready.enter(confirmed["code"]).status_code == 200
    assert told("rental_handed_over_customer") == 1


def test_the_code_is_never_shown_or_taken_before_the_condition_is_confirmed(
    ready: Handover,
) -> None:
    def closed() -> None:
        assert ready.seen()["code"] == ""
        # Even the number stored in the booking does not work yet.
        assert code_of(ready.enter(ready.stored_code())) == "handover_not_ready"
        assert ready.status() == "CONFIRMED"

    at_booking = ready.stored_code()
    closed()
    ready.check()
    closed()
    ready.record()
    closed()
    ready.answer(matches=False, difference="Scratch on the rear bumper")
    closed()
    ready.record()
    closed()
    # Nor does any other address give it away.
    for client, url in (
        (ready.customer, f"{MINE}/{ready.booking.pk}"),
        (ready.customer, "/api/v1/me/rentals"),
        (ready.partner, ready.theirs()),
        (ready.partner, f"{THEIRS}/{ready.booking.pk}"),
    ):
        assert f'"{at_booking}"' not in client.get(url).content.decode()
    assert not NotificationIntent.objects.filter(context__has_key="pin").exists()

    assert ready.answer().json()["code"] == ready.stored_code()


def test_the_partner_never_receives_the_code(ready: Handover) -> None:
    ready.check()
    ready.record()
    code = ready.answer().json()["code"]
    assert f'"{code}"' not in ready.partner.get(ready.theirs()).content.decode()


def test_the_condition_waits_for_the_licence(ready: Handover) -> None:
    assert code_of(ready.record()) == "licence_check_first"
    upload = ready.partner.post(ready.theirs("/photos"), {"angle": "FRONT", **PHOTO}, format="json")
    assert code_of(upload) == "licence_check_first"
    assert not ConditionRecord.objects.exists()


def test_only_the_licence_opens_earlier_than_an_hour_before(paid: Handover) -> None:
    paid.booking = start_now(paid.booking, hours_ago=-1.05)
    assert paid.partner.get(paid.theirs()).json()["blocked"] == "handover_too_early"
    # The partner can look before they set off, but the original is checked at the handover.
    assert paid.partner.get(paid.theirs("/licence")).status_code == 200
    assert AccessAuditEvent.objects.filter(action=handover.LICENCE_VIEW_ACTION).count() == 1
    assert code_of(paid.check()) == "handover_too_early"
    assert code_of(paid.enter(paid.stored_code())) == "handover_too_early"


def test_the_checks_open_an_hour_before_but_the_rental_starts_on_time(paid: Handover) -> None:
    paid.booking = start_now(paid.booking, hours_ago=-0.95)
    assert paid.partner.get(paid.theirs()).json()["blocked"] == ""
    assert paid.seen()["code"] == ""
    paid.check()
    paid.record()
    assert paid.seen()["code"] == ""
    code = paid.answer().json()["code"]
    assert len(code) == 4

    # The code is ready, and is not taken until the start time. Trying early costs no tries.
    for _ in range(handover.CODE_TRIES + 1):
        assert code_of(paid.enter(code)) == "handover_too_early"
    assert paid.status() == "CONFIRMED"

    start_now(paid.booking, hours_ago=0)
    assert paid.enter(code).status_code == 200
    assert paid.status() == "HANDOVER"


def reminders() -> list[str]:
    return sorted(
        NotificationIntent.objects.filter(
            idempotency_key__contains="rental-handover-soon"
        ).values_list("template_code", flat=True)
    )


def test_both_sides_are_reminded_once_an_hour_before(paid: Handover) -> None:
    start_now(paid.booking, hours_ago=-1.05)
    assert send_handover_reminders() == 0
    start_now(paid.booking, hours_ago=-0.95)
    send_handover_reminders()
    send_handover_reminders()
    assert reminders() == ["rental_vehicle_handover_open", "rental_vehicle_pickup_soon"]

    told_customer = NotificationIntent.objects.get(template_code="rental_vehicle_pickup_soon")
    assert told_customer.recipient_id == paid.booking.customer_id
    shown = render_notification(
        template_code=told_customer.template_code, context=told_customer.context
    )
    assert shown.title.startswith("Pickup at ")


def test_no_reminder_once_started_or_cancelled(paid: Handover) -> None:
    start_now(paid.booking, hours_ago=0)
    assert send_handover_reminders() == 0
    start_now(paid.booking, hours_ago=-0.5)
    RentalBooking.objects.filter(pk=paid.booking.pk).update(status="CANCELLED")
    assert send_handover_reminders() == 0
    assert reminders() == []


def test_an_unpaid_booking_shows_no_licence(
    live: RentalVehicle, driver: Any, owner_client: Any
) -> None:
    unpaid = Handover(book(driver, live), owner_client, role_client(driver, "customer"))
    assert code_of(unpaid.partner.get(unpaid.theirs("/licence"))) == "handover_not_open"
    assert not AccessAuditEvent.objects.filter(action=handover.LICENCE_VIEW_ACTION).exists()


def test_nothing_opens_after_the_booked_time(paid: Handover) -> None:
    paid.booking = start_now(paid.booking, hours_ago=72)
    assert code_of(paid.check()) == "handover_too_late"


def test_a_vehicle_with_an_expired_paper_is_not_handed_over(ready: Handover) -> None:
    ready.check()
    ready.record()
    code = ready.answer().json()["code"]
    VehiclePaper.objects.filter(kind="INSURANCE").update(
        expires_on=timezone.localdate() - timedelta(days=1)
    )
    assert ready.seen()["code"] == ""
    assert code_of(ready.enter(code)) == "vehicle_papers_expired"


def test_a_delivery_must_be_out_first(live: RentalVehicle, driver: Any, owner_client: Any) -> None:
    booking = ask_delivery(driver, live)
    owner = live.asset.partner
    transport.quote_transport(
        booking=booking, partner=owner, amount_paise=40_000, trip="ROUND_TRIP"
    )
    bookings.answer_delivery(booking=booking, customer=driver, action="accept", terms_accepted=True)
    both = Handover(start_now(pay(booking)), owner_client, role_client(driver, "customer"))
    assert code_of(both.check()) == "handover_not_out"
    start_now(both.booking, hours_ago=-0.5)
    send_handover_reminders()
    assert reminders() == ["rental_vehicle_delivery_due", "rental_vehicle_delivery_soon"]
    start_now(both.booking)

    transport.mark_out_for_delivery(booking=both.booking, partner=owner)
    both.check()
    both.record()
    both.enter(both.answer().json()["code"])
    assert both.status() == "HANDOVER"
    assert (
        RentalTransportRequest.objects.get(booking=booking).status
        == RentalTransportRequest.Status.DELIVERED
    )


# A difference --------------------------------------------------------------------------------


def test_a_difference_needs_an_updated_record(ready: Handover) -> None:
    ready.check()
    photos = ready.photos()
    ready.record(photo_ids=photos)
    first = handover.latest_record(ready.booking)
    assert first is not None

    added = ready.customer.post(ready.mine("/photos"), PHOTO, format="json").json()["photo_id"]
    reported = ready.answer(matches=False, difference="Odometer is 24,600", photo_ids=[added])
    assert reported.json()["step"] == "DIFFERENT"
    assert told("rental_condition_different") == 1
    theirs = ready.partner.get(ready.theirs()).json()["condition"]
    assert theirs["difference"] == "Odometer is 24,600"
    assert theirs["photos"][-1]["taken_by"] == "CUSTOMER"

    # The customer cannot change their mind on the old record; it has to be updated.
    assert code_of(ready.answer()) == "condition_not_waiting"

    # Photos that did not change are sent again without a new upload.
    updated = ready.record(photo_ids=photos, odometer_km=24600).json()
    assert (updated["step"], updated["condition"]["revision"]) == ("WAITING", 2)
    late = {"record_id": str(first.pk), "matches": True}
    assert code_of(ready.customer.post(ready.mine(), late, format="json")) == "condition_updated"
    assert ready.answer().json()["step"] == "CODE"
    first.refresh_from_db()
    assert (first.odometer_km, first.answer) == (24580, "DIFFERENT")


def test_a_difference_has_to_be_described(ready: Handover) -> None:
    ready.check()
    ready.record()
    assert code_of(ready.answer(matches=False)) == "condition_difference_required"


def test_a_sent_or_confirmed_record_cannot_be_replaced(ready: Handover) -> None:
    ready.check()
    ready.record()
    assert code_of(ready.record(odometer_km=1)) == "condition_waiting"
    ready.answer()
    assert code_of(ready.record(odometer_km=1)) == "condition_confirmed"
    assert ConditionRecord.objects.count() == 1


@pytest.mark.parametrize(
    ("change", "code"),
    [
        ({"photo_ids": []}, "condition_photos_missing"),
        ({"items": ["HELMETS"]}, "condition_items_invalid"),
    ],
)
def test_an_incomplete_record_is_refused(
    ready: Handover, change: dict[str, Any], code: str
) -> None:
    ready.check()
    assert code_of(ready.record(**change)) == code


def test_a_photo_that_did_not_arrive_as_declared_is_refused(
    ready: Handover, photo_storage: FakeStorage
) -> None:
    ready.check()
    photos = ready.photos()
    photo_storage.stored = VerifiedObject(1, "image/jpeg", DIGEST)
    assert code_of(ready.record(photo_ids=photos)) == "condition_photo_mismatch"


def test_a_two_wheeler_needs_no_interior_photo_and_can_have_helmets(ready: Handover) -> None:
    RentalVehicle.objects.update(kind="BIKE", gearbox="GEARED", helmet_count=2)
    state = ready.partner.get(ready.theirs()).json()
    assert "INTERIOR" not in state["angles"]
    assert state["items"] == ["VEHICLE_PAPERS", "HELMETS", "PRIMARY_KEY"]


# The code ------------------------------------------------------------------------------------


def test_guessing_the_code_is_stopped(ready: Handover) -> None:
    ready.check()
    ready.record()
    code = ready.answer().json()["code"]
    wrong = "0000" if code != "0000" else "1111"
    answers = [code_of(ready.enter(wrong)) for _ in range(handover.CODE_TRIES)]
    assert answers == ["handover_pin_invalid"] * 4 + ["handover_code_locked"]
    assert code_of(ready.enter(code)) == "handover_code_locked"

    VehicleBooking.objects.update(code_locked_until=timezone.now())
    assert ready.enter(code).status_code == 200


# The licence ---------------------------------------------------------------------------------


def test_the_partner_sees_part_of_the_licence_and_each_look_is_recorded(ready: Handover) -> None:
    licence = ready.booking.vehicle_rental.licence
    assert licence is not None
    answer = ready.partner.get(ready.theirs("/licence"))
    body = answer.json()
    assert body["number"] == f"TS 09 •••• {licence.licence_number[-4:]}"
    assert body["licence_class"] == "LMV"
    assert body["date_of_birth"] == str(licence.date_of_birth)
    assert body["photo_url"]
    assert answer["Cache-Control"] == "no-store"
    assert licence.licence_number not in answer.content.decode()

    event = AccessAuditEvent.objects.get(action=handover.LICENCE_VIEW_ACTION)
    assert event.subject_user == ready.booking.customer
    assert licence.licence_number not in json.dumps(event.metadata)


def test_the_licence_closes_after_the_handover(ready: Handover) -> None:
    ready.check()
    ready.record()
    ready.enter(ready.answer().json()["code"])
    assert code_of(ready.partner.get(ready.theirs("/licence"))) == "handover_not_open"


def test_nobody_else_reaches_the_handover(ready: Handover) -> None:
    stranger = role_client(person("+919800000095", "Stranger"), "customer")
    assert stranger.get(ready.mine()).status_code == 404
    assert stranger.get(f"{MINE}/{ready.booking.pk}/papers").status_code == 404
    assert ready.customer.get(ready.theirs("/licence")).status_code == 403


def test_a_mismatch_stops_everything_until_operations_clears_it(ready: Handover, ops: Any) -> None:
    ready.check()
    ready.record()
    code = ready.answer().json()["code"]

    assert ready.check(matches=False).json()["blocked"] == "licence_mismatch"
    ready.check(matches=False)
    assert told("rental_licence_mismatch") == 1
    seen = ready.seen()
    assert (seen["code"], seen["on_hold"]) == ("", True)
    assert code_of(ready.enter(code)) == "licence_mismatch"
    # The partner cannot take it back alone.
    assert code_of(ready.check()) == "licence_mismatch"
    row = ops.get("/api/v1/ops/rentals/bookings").json()["results"][0]
    assert row["vehicle_details"]["licence_mismatch"] is True

    clear = f"/api/v1/ops/rentals/vehicles/bookings/{ready.booking.pk}/licence-mismatch/clear"
    assert ready.partner.post(clear).status_code == 403
    assert ops.post(clear).status_code == 204
    assert code_of(ops.post(clear)) == "licence_mismatch_missing"
    assert told("rental_licence_mismatch_cleared") == 1
    # The licence is checked again before anything else.
    assert code_of(ready.enter(code)) == "handover_not_ready"
    assert ready.check().json()["step"] == "CODE"
    assert ready.enter(code).status_code == 200


def test_operations_opens_only_a_reported_licence(ready: Handover, ops: Any) -> None:
    address = f"/api/v1/ops/rentals/vehicles/bookings/{ready.booking.pk}/licence"
    assert code_of(ops.get(address)) == "licence_mismatch_missing"
    assert not AccessAuditEvent.objects.filter(action=licences.REVEAL_ACTION).exists()

    ready.check(matches=False)
    licence = ready.booking.vehicle_rental.licence
    assert licence is not None
    opened = ops.get(address)
    assert opened.status_code == 200, opened.content
    assert opened.json()["licence_number"] == licence.licence_number
    assert opened.json()["front_url"] and opened.json()["back_url"]
    assert opened["Cache-Control"] == "no-store"
    assert ready.partner.get(address).status_code == 403

    event = AccessAuditEvent.objects.get(action=licences.REVEAL_ACTION)
    assert (event.subject_user, event.object_id) == (ready.booking.customer, licence.pk)
    assert licence.licence_number not in json.dumps(event.metadata)


def test_a_refused_licence_pays_for_nothing_else_until_a_new_one_is_added(
    ready: Handover, live: RentalVehicle
) -> None:
    customer = ready.booking.customer
    ready.check(matches=False)
    cancel_booking(booking=ready.booking, is_ops=True, reason="Not their licence")

    status = licences.licence_status(customer=customer)
    assert (status.state, status.problem) == (licences.NOT_VALID, "licence_mismatch")
    with pytest.raises(RentalStateError) as refused:
        book(customer, live)
    assert refused.value.code == "licence_mismatch"

    license_for(customer, live)
    assert book(customer, live).status == RentalBooking.Status.PENDING_PAYMENT


def test_correcting_a_licence_keeps_the_one_a_booking_was_paid_with(paid: Handover) -> None:
    before = paid.booking.vehicle_rental.licence
    license_for(paid.booking.customer, paid.booking.asset.vehicle)
    assert licences.delete_unwanted_photos() == 0
    paid.booking.vehicle_rental.refresh_from_db()
    assert paid.booking.vehicle_rental.licence == before
    assert paid.partner.get(paid.theirs("/licence")).json()["photo_url"]


# During the rental ---------------------------------------------------------------------------


def test_papers_and_the_number_are_shown_only_during_the_rental(ready: Handover) -> None:
    papers = f"{MINE}/{ready.booking.pk}/papers"
    assert code_of(ready.customer.get(papers)) == "vehicle_papers_closed"
    ready.check()
    ready.record()
    code = ready.answer().json()["code"]
    assert code_of(ready.customer.get(papers)) == "vehicle_papers_closed"
    assert ready.seen()["registration_number"] == ""

    ready.enter(code)
    assert [row["kind"] for row in ready.customer.get(papers).json()] == [
        "REGISTRATION",
        "INSURANCE",
    ]
    seen = ready.seen()
    assert seen["registration_number"].replace(" ", "") == "TS09AB1234"
    assert seen["km_included"] == 600

    RentalBooking.objects.filter(pk=ready.booking.pk).update(status="RETURNED")
    assert code_of(ready.customer.get(papers)) == "vehicle_papers_closed"
    assert ready.seen()["registration_number"] == ""


def test_the_old_return_call_is_refused_for_a_vehicle(ready: Handover) -> None:
    ready.check()
    ready.record()
    ready.enter(ready.answer().json()["code"])
    booking = RentalBooking.objects.get(pk=ready.booking.pk)
    with pytest.raises(RentalStateError) as refused:
        return_booking(booking=booking, partner=booking.asset.partner)
    assert refused.value.code == "rental_is_vehicle"
    assert ready.status() == "HANDOVER"


def test_a_cancelled_booking_has_no_code(ready: Handover) -> None:
    ready.check()
    ready.record()
    code = ready.answer().json()["code"]
    cancel_booking(booking=ready.booking, customer=ready.booking.customer)
    assert ready.seen()["code"] == ""
    assert code_of(ready.enter(code)) == "handover_not_open"


def test_photos_never_sent_are_deleted_and_records_keep_theirs(
    ready: Handover, photo_storage: FakeStorage
) -> None:
    ready.check()
    ready.record()
    unsent = ready.photos(("FRONT",))[0]
    ConditionPhoto.objects.update(upload_expires_at=timezone.now() - timedelta(days=60))
    assert conditions.delete_unsent_photos() == 1
    assert photo_storage.deleted == [ConditionPhoto.objects.get(pk=unsent).object_key]


def test_a_tool_is_still_handed_over_and_returned_with_its_pin_alone(rental_world: Any) -> None:
    tool = make_tool(rental_world)
    day = timezone.localdate() + timedelta(days=3)
    booking = pay(
        create_booking(
            customer=rental_world["customer"],
            asset_id=tool.pk,
            start_date=day,
            end_date=day + timedelta(days=1),
        )
    )
    owner = rental_world["partner"]
    with pytest.raises(RentalStateError):
        handover_booking(booking=booking, partner=owner, pin="")
    handover_booking(booking=booking, partner=owner, pin=booking.handover_pin_hash)
    booking.refresh_from_db()
    assert booking.status == RentalBooking.Status.HANDOVER
    assert told("rental_handed_over_customer") == 1
    assert return_booking(booking=booking, partner=owner).status == RentalBooking.Status.RETURNED
