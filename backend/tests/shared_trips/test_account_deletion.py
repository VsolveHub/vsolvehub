"""Deleting an account that shared rides: what waits, what goes, and what stays."""

from datetime import datetime, timedelta

import pytest
from freezegun import freeze_time

from apps.identity.account_archive import move_to_archive
from apps.identity.account_deletion import deletion_holds
from apps.identity.models import AccountScope
from apps.shared_trips.access import require_active
from apps.shared_trips.care import suspend
from apps.shared_trips.erasure import (
    erase_driver,
    erase_rider,
    open_count,
    remember_suspension,
)
from apps.shared_trips.exceptions import SharedTripError
from apps.shared_trips.models import (
    RiderIdCheck,
    SharedBooking,
    SharedCar,
    SharedMessage,
    SharedPassenger,
    SharedRide,
)
from tests.rides.helpers import make_user
from tests.shared_trips.test_trip_day import dispute
from tests.shared_trips.world import (
    DRIVER,
    ME,
    Driver,
    Rider,
    book,
    finish_trip,
    key,
    operator,
    post_ride,
)

pytestmark = pytest.mark.django_db


def test_a_booked_seat_and_a_posted_ride_keep_both_accounts_open(
    driver: Driver, rider: Rider, leaves: datetime
) -> None:
    ride = post_ride(driver, leaves)
    book(rider, ride)

    assert open_count(rider.user, as_rider=True, as_driver=False) == 1
    assert open_count(driver.user, as_rider=False, as_driver=True) == 1
    # The other side of each account has nothing to wait for.
    assert open_count(rider.user, as_rider=False, as_driver=True) == 0
    assert open_count(driver.user, as_rider=True, as_driver=False) == 0
    assert deletion_holds(rider.user, AccountScope.CUSTOMER)
    assert deletion_holds(driver.user, AccountScope.PARTNER)


def test_an_open_dispute_keeps_both_accounts_open(
    driver: Driver, rider: Rider, leaves: datetime
) -> None:
    ride = post_ride(driver, leaves)
    booking = book(rider, ride)
    ends = finish_trip(driver, ride, booking, leaves)
    assert open_count(rider.user, as_rider=True, as_driver=True) == 0

    with freeze_time(ends + timedelta(hours=1)):
        assert dispute(rider, booking).status_code == 201

    assert open_count(rider.user, as_rider=True, as_driver=False) == 1
    assert open_count(driver.user, as_rider=False, as_driver=True) == 1


def test_names_phones_messages_and_the_car_go_and_the_fare_stays(
    driver: Driver, rider: Rider, leaves: datetime
) -> None:
    ride = post_ride(driver, leaves)
    booking = book(rider, ride)
    said = rider.api.post(
        f"{ME}/bookings/{booking['id']}/messages/",
        {"body": "I'm near gate 2"},
        format="json",
        **key(),
    )
    assert said.status_code == 201, said.json()
    answered = driver.api.post(
        f"{DRIVER}/bookings/{booking['id']}/messages/",
        {"body": "Ok, white car"},
        format="json",
        **key(),
    )
    assert answered.status_code == 201, answered.json()
    paid = SharedBooking.objects.get(pk=booking["id"]).seat_price_paise

    erase_rider(rider.user)

    assert set(SharedPassenger.objects.values_list("name", flat=True)) == {"Deleted"}
    assert SharedBooking.objects.get(pk=booking["id"]).seat_price_paise == paid
    assert RiderIdCheck.objects.get(user=rider.user).status == RiderIdCheck.Status.ERASED
    bodies = dict(SharedMessage.objects.values_list("sender_id", "body"))
    assert bodies == {rider.user.pk: "Deleted", driver.user.pk: "Ok, white car"}

    erase_driver(driver.partner)

    assert not SharedCar.objects.filter(partner=driver.partner).exists()
    assert SharedRide.objects.get().car_registration == "Deleted"
    assert set(SharedMessage.objects.values_list("body", flat=True)) == {"Deleted"}


def test_past_trips_move_with_the_account_that_made_them(
    driver: Driver, rider: Rider, leaves: datetime
) -> None:
    ride = post_ride(driver, leaves)
    booking = book(rider, ride)
    rider.api.post(
        f"{ME}/bookings/{booking['id']}/messages/", {"body": "Hello"}, format="json", **key()
    )

    archive = move_to_archive(user=rider.user, scope=AccountScope.CUSTOMER)

    assert SharedBooking.objects.get(pk=booking["id"]).rider_id == archive.pk
    assert SharedMessage.objects.get().sender_id == archive.pk
    assert RiderIdCheck.objects.get().user_id == archive.pk


def test_signing_up_again_does_not_undo_a_block(rider: Rider) -> None:
    suspend(operator=operator().user, user_id=rider.user.pk, reason="Threatened the driver")
    phone = rider.user.phone_number

    remember_suspension(rider.user)
    type(rider.user).objects.filter(pk=rider.user.pk).update(phone_number="erased-1")
    back = make_user("New name")
    type(back).objects.filter(pk=back.pk).update(phone_number=phone)
    back.refresh_from_db()

    with pytest.raises(SharedTripError) as refused:
        require_active(back)
    assert refused.value.error_code == "shared_account_paused"
