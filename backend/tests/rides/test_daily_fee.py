"""The daily fee: slabs, which day a trip belongs to, settling once, and ending duty."""

from datetime import date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

import pytest
from freezegun import freeze_time
from pytest_django.fixtures import SettingsWrapper

from apps.locations.models import ServiceArea
from apps.partners.models import PartnerProfile
from apps.rides import engine, selectors
from apps.rides.models import (
    CaptainDailyFee,
    CaptainDutySession,
    CaptainFeeSlab,
    CaptainPass,
    CaptainPassPlan,
    Ride,
    RideState,
)
from apps.rides.services import settle_daily_fees
from tests.rides.helpers import make_user, ready_captain
from tests.rides.parcel_world import at_drop, deliver
from tests.rides.ride_world import make_area, quote_for

pytestmark = pytest.mark.django_db

IST = ZoneInfo("Asia/Kolkata")
DAY = date(2026, 11, 9)


def at(day: int, hour: int, minute: int = 0, second: int = 0) -> datetime:
    return datetime(2026, 11, day, hour, minute, second, tzinfo=IST)


#: The morning after DAY.
NEXT_MORNING = at(10, 8)


@pytest.fixture
def area() -> ServiceArea:
    return make_area()


@pytest.fixture
def driver() -> PartnerProfile:
    user, _ = ready_captain()
    return PartnerProfile.objects.get(user=user)


@pytest.fixture
def slabs() -> None:
    """₹1 to ₹100 pays ₹9; from ₹101, ₹19."""
    for from_paise, fee_paise in ((100, 900), (10_100, 1900)):
        CaptainFeeSlab.objects.create(
            vehicle_type="BIKE", from_paise=from_paise, fee_paise=fee_paise
        )


def trip(
    driver: PartnerProfile,
    area: ServiceArea,
    *,
    paise: int,
    when: datetime | None = None,
    **overrides: Any,
) -> Ride:
    """A ride this captain completed (at noon on DAY unless the test says otherwise)."""
    rider = make_user("Priya Rider")
    quote = quote_for(rider, area)
    fields: dict[str, Any] = {
        "rider": rider,
        "quote": quote,
        "service_area": area,
        "vehicle_type": "BIKE",
        "pickup_latitude": quote.pickup_latitude,
        "pickup_longitude": quote.pickup_longitude,
        "pickup_label": "A",
        "drop_latitude": quote.drop_latitude,
        "drop_longitude": quote.drop_longitude,
        "drop_label": "B",
        "fare_paise": paise,
        "final_fare_paise": paise,
        "state": RideState.COMPLETED,
        "captain": driver,
        "completed_at": when or at(9, 12),
    }
    fields.update(overrides)
    return Ride.objects.create(**fields)


def settle(when: datetime = NEXT_MORNING) -> int:
    with freeze_time(when):
        return settle_daily_fees()


# --- the amount -------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("earned", "fee"),
    [(99, 0), (100, 900), (8000, 900), (10_000, 900), (10_099, 900), (10_100, 1900)],
)
@pytest.mark.usefixtures("slabs")
def test_the_highest_slab_reached_sets_the_fee(
    driver: PartnerProfile, area: ServiceArea, earned: int, fee: int
) -> None:
    trip(driver, area, paise=earned)

    assert settle() == 1

    row = CaptainDailyFee.objects.get(partner=driver)
    assert (row.day, row.vehicle_type, row.earned_paise, row.fee_paise) == (
        DAY,
        "BIKE",
        earned,
        fee,
    )


@pytest.mark.usefixtures("slabs")
def test_the_whole_day_is_added_up(driver: PartnerProfile, area: ServiceArea) -> None:
    trip(driver, area, paise=6000)
    trip(driver, area, paise=6000)

    settle()

    row = CaptainDailyFee.objects.get()
    assert (row.earned_paise, row.fee_paise) == (12_000, 1900)


def test_earning_nothing_costs_nothing(driver: PartnerProfile, area: ServiceArea) -> None:
    CaptainFeeSlab.objects.create(vehicle_type="BIKE", from_paise=0, fee_paise=900)
    trip(driver, area, paise=0)

    settle()

    assert CaptainDailyFee.objects.get().fee_paise == 0


def test_another_vehicles_slabs_do_not_apply(driver: PartnerProfile, area: ServiceArea) -> None:
    CaptainFeeSlab.objects.create(vehicle_type="CAB", from_paise=100, fee_paise=900)
    trip(driver, area, paise=8000)

    settle()

    assert CaptainDailyFee.objects.get().fee_paise == 0


@pytest.mark.usefixtures("slabs", "ride_redis")
def test_a_delivered_parcel_counts(area: ServiceArea, settings: SettingsWrapper) -> None:
    settings.RIDES_ROUTING_PROVIDER = "fake"
    with freeze_time(at(9, 12)):
        ride, parcel_driver = at_drop(make_user("Priya Rider"), area)
        Ride.objects.filter(pk=ride.pk).update(payment_status=Ride.PaymentStatus.COLLECTED)
        assert deliver(parcel_driver, ride, engine.parcel_delivery_pin(ride.id)).status_code == 200
    CaptainPass.objects.all().delete()  # the builder's captain holds a pass

    settle()

    row = CaptainDailyFee.objects.get(partner=parcel_driver)
    assert (row.earned_paise, row.fee_paise) == (ride.fare_paise + ride.waiting_paise, 900)


# --- which day --------------------------------------------------------------------------------


@pytest.mark.usefixtures("slabs")
def test_a_day_runs_midnight_to_midnight_in_india(
    driver: PartnerProfile, area: ServiceArea
) -> None:
    trip(driver, area, paise=8000, when=at(9, 0))
    trip(driver, area, paise=8000, when=at(9, 23, 59, 59))
    trip(driver, area, paise=500, when=at(10, 0))

    settle()

    assert CaptainDailyFee.objects.get().earned_paise == 16_000  # the 10th is not over yet


@pytest.mark.usefixtures("slabs")
def test_a_day_settles_a_minute_after_midnight(driver: PartnerProfile, area: ServiceArea) -> None:
    trip(driver, area, paise=8000)

    assert settle(at(10, 0, 0, 59)) == 0
    assert settle(at(10, 0, 1)) == 1


@pytest.mark.usefixtures("slabs")
def test_missed_days_are_caught_up_within_the_lookback(
    driver: PartnerProfile, area: ServiceArea, settings: SettingsWrapper
) -> None:
    settings.RIDES_FEE_LOOKBACK_DAYS = 2
    for day in (7, 8, 9):
        trip(driver, area, paise=8000, when=at(day, 12))

    assert settle() == 2
    assert set(CaptainDailyFee.objects.values_list("day", flat=True)) == {
        DAY,
        DAY - timedelta(days=1),
    }


# --- settled once -----------------------------------------------------------------------------


def test_a_settled_day_never_changes(driver: PartnerProfile, area: ServiceArea) -> None:
    """Settled free while no slabs were set: switching the fee on never charges the past."""
    trip(driver, area, paise=8000)
    assert settle() == 1

    CaptainFeeSlab.objects.create(vehicle_type="BIKE", from_paise=100, fee_paise=900)

    assert settle() == 0
    assert CaptainDailyFee.objects.get().fee_paise == 0


# --- captains who still hold a pass -----------------------------------------------------------


@pytest.mark.usefixtures("slabs")
@pytest.mark.parametrize(
    ("status", "starts", "ends", "fee"),
    [
        ("ACTIVE", at(8, 10), at(12, 10), 0),
        ("EXPIRED", at(8, 10), at(9, 10), 0),  # ran out during the day: the day is free
        ("EXPIRED", at(7, 10), at(8, 10), 900),
        ("CANCELLED", at(8, 10), at(12, 10), 900),
    ],
)
def test_a_day_with_a_pass_is_free(
    *,
    driver: PartnerProfile,
    area: ServiceArea,
    status: str,
    starts: datetime,
    ends: datetime,
    fee: int,
) -> None:
    plan = CaptainPassPlan.objects.create(
        code="week", name="Week", price_paise=10_000, duration_hours=168
    )
    CaptainPass.objects.create(
        partner=driver, plan=plan, status=status, starts_at=starts, ends_at=ends
    )
    trip(driver, area, paise=8000)

    settle()

    assert CaptainDailyFee.objects.get().fee_paise == fee


# --- duty -------------------------------------------------------------------------------------


@pytest.mark.usefixtures("slabs")
def test_a_fee_due_ends_duty_and_a_free_day_does_not(
    driver: PartnerProfile, area: ServiceArea
) -> None:
    free = PartnerProfile.objects.get(user=ready_captain("Free Captain")[0])
    for partner, paise in ((driver, 8000), (free, 50)):
        CaptainDutySession.objects.create(partner=partner, started_at=at(9, 9))
        trip(partner, area, paise=paise)

    settle()

    ended = CaptainDutySession.objects.get(partner=driver)
    assert (ended.end_reason, ended.ended_at) == ("FEE_DUE", NEXT_MORNING)
    assert selectors.open_duty_session(free) is not None


@pytest.mark.usefixtures("slabs")
def test_a_ride_in_progress_finishes_before_duty_ends(
    driver: PartnerProfile, area: ServiceArea
) -> None:
    CaptainDutySession.objects.create(partner=driver, started_at=at(9, 9))
    trip(driver, area, paise=8000)
    running = trip(
        driver,
        area,
        paise=5000,
        state=RideState.IN_TRIP,
        final_fare_paise=None,
        completed_at=None,
    )

    settle()
    assert selectors.open_duty_session(driver) is not None

    Ride.objects.filter(pk=running.pk).update(
        state=RideState.COMPLETED, final_fare_paise=5000, completed_at=NEXT_MORNING
    )
    settle(NEXT_MORNING + timedelta(minutes=1))
    assert selectors.open_duty_session(driver) is None
