"""Driving licences: what is refused, the gate to payment, and correcting or deleting one."""

from datetime import date, datetime, timedelta
from typing import Any

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone

from apps.foundation.storage import VerifiedObject
from apps.rental.services import RentalStateError
from apps.rental.vehicles import licences
from apps.rental.vehicles.models import DrivingLicence, LicencePhoto, RentalVehicle
from tests.rental.conftest import role_client
from tests.rental.vehicles.conftest import DIGEST, FILE, FakeStorage

URL = "/api/v1/rentals/vehicles/licence"
PHOTOS = f"{URL}/photos"
NUMBER = "TS0920180002481"

pytestmark = pytest.mark.django_db


@pytest.fixture
def store(monkeypatch: pytest.MonkeyPatch) -> FakeStorage:
    fake = FakeStorage(stored=VerifiedObject(len(FILE), "image/jpeg", DIGEST))
    monkeypatch.setattr(licences, "licence_storage", lambda: fake)
    return fake


@pytest.fixture
def renter(db: None) -> Any:  # noqa: ARG001
    return get_user_model().objects.create(phone_number="+919800000081", full_name="Rahul Kumar")


@pytest.fixture
def renter_client(renter: Any) -> Any:
    return role_client(renter, "customer")


def start(days_ahead: int = 3) -> datetime:
    moment = timezone.localtime() + timedelta(days=days_ahead)
    return moment.replace(hour=10, minute=0, second=0, microsecond=0)


def born(age: int, on: date | None = None) -> date:
    """Somebody who turns `age` on this day."""
    day = on or timezone.localdate()
    return day.replace(year=day.year - age, day=min(day.day, 28))


def upload(renter: Any, side: str) -> LicencePhoto:
    return licences.start_photo_upload(
        customer=renter,
        side=side,
        content_type="image/jpeg",
        size_bytes=len(FILE),
        sha256=DIGEST,
    ).photo


def send(renter: Any, vehicle: RentalVehicle, **changes: Any) -> DrivingLicence:
    details: dict[str, Any] = {
        "customer": renter,
        "vehicle": vehicle,
        "starts_at": start(),
        "days": 2,
        "licence_number": NUMBER,
        "expires_on": timezone.localdate() + timedelta(days=900),
        "date_of_birth": born(29),
        **changes,
    }
    return licences.submit_licence(
        **details,
        front_id=upload(renter, "FRONT").pk,
        back_id=upload(renter, "BACK").pk,
    )


def gate(renter: Any, vehicle: RentalVehicle, *, starts_at: datetime | None = None, days: int = 2):
    return licences.require_licence(
        customer=renter, vehicle=vehicle, starts_at=starts_at or start(), days=days
    )


def make_two_wheeler(vehicle: RentalVehicle, gearbox: str) -> RentalVehicle:
    RentalVehicle.objects.filter(pk=vehicle.pk).update(kind="BIKE", gearbox=gearbox)
    vehicle.refresh_from_db()
    return vehicle


# The gate ------------------------------------------------------------------------------------


@pytest.mark.usefixtures("store")
def test_a_licence_opens_the_payment_at_once_and_works_again(
    renter: Any, live: RentalVehicle
) -> None:
    with pytest.raises(RentalStateError) as none_yet:
        gate(renter, live)
    assert none_yet.value.code == "licence_required"

    licence = send(renter, live)
    assert gate(renter, live) == licence
    # And again for a later rental, with nothing sent again.
    assert gate(renter, live, starts_at=start(60)) == licence


@pytest.mark.usefixtures("store")
def test_the_licence_must_last_until_the_return_day(renter: Any, live: RentalVehicle) -> None:
    returned_on = timezone.localdate(start() + timedelta(days=2))
    send(renter, live, expires_on=returned_on)

    gate(renter, live, days=2)
    with pytest.raises(RentalStateError) as too_long:
        gate(renter, live, days=3)
    assert too_long.value.code == "licence_expires_before_return"


@pytest.mark.usefixtures("store")
def test_a_licence_stops_working_when_it_expires(renter: Any, live: RentalVehicle) -> None:
    licence = send(renter, live)
    DrivingLicence.objects.filter(pk=licence.pk).update(
        expires_on=timezone.localdate() - timedelta(days=1)
    )
    with pytest.raises(RentalStateError) as expired:
        gate(renter, live)
    assert expired.value.code == "licence_expired"


@pytest.mark.usefixtures("store")
def test_a_rule_that_raises_the_age_applies_to_a_licence_already_added(
    renter: Any, live: RentalVehicle, monkeypatch: pytest.MonkeyPatch
) -> None:
    send(renter, live)
    monkeypatch.setattr(licences, "minimum_age", lambda _kind, _rules: 30)
    with pytest.raises(RentalStateError) as young:
        gate(renter, live)
    assert young.value.code == "licence_under_age"


@pytest.mark.usefixtures("store")
def test_a_car_and_a_bike_each_need_their_own_class(renter: Any, live: RentalVehicle) -> None:
    for_car = send(renter, live)
    bike = make_two_wheeler(live, "GEARED")
    with pytest.raises(RentalStateError) as wrong:
        gate(renter, bike)
    assert wrong.value.code == "licence_wrong_class"

    for_bike = send(renter, bike)
    assert gate(renter, bike) == for_bike
    for_car.refresh_from_db()
    assert for_car.status == DrivingLicence.Status.ACTIVE


@pytest.mark.parametrize(
    ("held", "needed", "answer"),
    [
        ("LMV", "LMV", True),
        ("MCWG", "MCWOG", True),
        ("MCWOG", "MCWG", False),
        ("LMV", "MCWOG", False),
        ("MCWG", "LMV", False),
    ],
)
def test_which_class_covers_which(held: str, needed: str, answer: bool) -> None:
    assert licences.covers(held, needed) is answer


def test_age_changes_on_the_birthday() -> None:
    assert licences.age_on(date(2006, 1, 15), date(2027, 1, 14)) == 20
    assert licences.age_on(date(2006, 1, 15), date(2027, 1, 15)) == 21
    assert licences.age_on(date(2004, 2, 29), date(2025, 2, 28)) == 20


# Sending one ---------------------------------------------------------------------------------


@pytest.mark.usefixtures("store")
def test_an_expired_licence_and_a_young_driver_are_refused_at_once(
    renter: Any, live: RentalVehicle, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(licences, "minimum_age", lambda _kind, _rules: 21)
    yesterday = timezone.localdate() - timedelta(days=1)
    trip = timezone.localdate(start())
    for changes, code in (
        ({"expires_on": yesterday}, "licence_expired"),
        ({"expires_on": trip}, "licence_expires_before_return"),
        ({"date_of_birth": born(20)}, "licence_under_age"),
        ({"date_of_birth": yesterday + timedelta(days=2)}, "licence_birth_date_invalid"),
        ({"licence_number": "12345"}, "licence_number_invalid"),
    ):
        with pytest.raises(RentalStateError) as refused:
            send(renter, live, **changes)
        assert refused.value.code == code
    assert not DrivingLicence.objects.exists()


def test_the_customer_sends_one_and_sees_where_it_stands(
    renter_client: Any, live: RentalVehicle, store: FakeStorage
) -> None:
    ids = {}
    for side in ("FRONT", "BACK"):
        grant = renter_client.post(
            PHOTOS,
            {
                "side": side,
                "content_type": "image/jpeg",
                "size_bytes": len(FILE),
                "sha256": DIGEST,
            },
            format="json",
        )
        assert grant.status_code == 201, grant.content
        ids[side] = grant.json()["photo_id"]
    rental = {"starts_at": start().isoformat(), "days": 2}
    body = {
        "vehicle_id": str(live.pk),
        **rental,
        "front_id": ids["FRONT"],
        "back_id": ids["BACK"],
        "licence_number": "ts09 2018-0002481",
        "expires_on": "2099-05-31",
        "date_of_birth": born(29).isoformat(),
    }
    sent = renter_client.post(URL, body, format="json")
    assert sent.status_code == 201, sent.content
    assert sent.json()["state"] == "ADDED"
    assert sent.json()["vehicle"]["title"] == live.asset.title
    assert DrivingLicence.objects.get().licence_number == NUMBER
    # A second tap changes nothing.
    assert renter_client.post(URL, body, format="json").status_code == 201
    assert DrivingLicence.objects.count() == 1

    asked = renter_client.get(URL, {"vehicle": str(live.pk), **rental})
    assert (asked.json()["state"], asked.json()["needed_class"]) == ("ADDED", "LMV")
    assert NUMBER not in asked.content.decode()
    assert store.deleted == []


@pytest.mark.usefixtures("store")
def test_somebody_elses_photo_cannot_be_sent(renter: Any, live: RentalVehicle) -> None:
    stranger = get_user_model().objects.create(phone_number="+919800000082", full_name="Stranger")
    theirs = upload(stranger, "FRONT")
    with pytest.raises(RentalStateError) as refused:
        licences.submit_licence(
            customer=renter,
            vehicle=live,
            starts_at=start(),
            days=2,
            licence_number=NUMBER,
            expires_on=date(2099, 5, 31),
            date_of_birth=born(29),
            front_id=theirs.pk,
            back_id=upload(renter, "BACK").pk,
        )
    assert refused.value.code == "licence_photo_not_found"


def test_a_photo_that_is_not_the_declared_one_is_refused(
    renter: Any, live: RentalVehicle, store: FakeStorage
) -> None:
    store.stored = VerifiedObject(len(FILE), "image/jpeg", "0" * 64)
    with pytest.raises(RentalStateError) as refused:
        send(renter, live)
    assert refused.value.code == "licence_photo_mismatch"
    assert not DrivingLicence.objects.exists()


def test_only_photos_are_taken(renter: Any) -> None:
    with pytest.raises(RentalStateError) as refused:
        licences.start_photo_upload(
            customer=renter,
            side="FRONT",
            content_type="application/pdf",
            size_bytes=10,
            sha256=DIGEST,
        )
    assert refused.value.code == "licence_photo_type_invalid"


def test_a_new_one_replaces_the_old_even_with_an_earlier_expiry(
    renter: Any, live: RentalVehicle, store: FakeStorage
) -> None:
    """The first one had a mistyped expiry, so the newest must win."""
    first = send(renter, live)
    second = send(renter, live, expires_on=timezone.localdate() + timedelta(days=30))
    first.refresh_from_db()
    assert first.status == DrivingLicence.Status.SUPERSEDED
    assert gate(renter, live) == second

    # Nothing was rented on the first one, so its photos go.
    assert licences.delete_unwanted_photos() == 2
    assert set(store.deleted) == set(first.photos.values_list("object_key", flat=True))
    assert licences.delete_unwanted_photos() == 0


@pytest.mark.usefixtures("store")
def test_closed_self_drive_takes_no_licences(
    renter_client: Any, live: RentalVehicle, settings: Any
) -> None:
    settings.SELF_DRIVE_ACCESS = "off"
    answer = renter_client.get(URL, {"vehicle": str(live.pk)})
    assert answer.status_code == 403
    assert renter_client.post(PHOTOS, {}, format="json").status_code == 403


def test_signed_out_people_have_no_licence_pages(client: Any) -> None:
    assert client.get(URL).status_code in (401, 403)


# Deleting ------------------------------------------------------------------------------------


def test_deleting_the_account_blanks_the_details_and_deletes_the_photos(
    renter: Any, live: RentalVehicle, store: FakeStorage
) -> None:
    licence = send(renter, live)
    licences.erase_customer_licences(renter)

    licence.refresh_from_db()
    assert (licence.licence_number, licence.date_of_birth) == ("", None)
    with pytest.raises(RentalStateError):
        gate(renter, live)
    assert licences.delete_unwanted_photos() == 2
    assert len(store.deleted) == 2
