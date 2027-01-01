"""The daily fee: slabs, which day a trip belongs to, settling once, and ending duty."""

import threading
from datetime import date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

import pytest
from django.db import connection
from django.utils import timezone
from freezegun import freeze_time
from pytest_django.fixtures import SettingsWrapper

from apps.commerce.models import PaymentAttempt
from apps.commerce.services.simulation import attempt_belongs_to, simulate_capture
from apps.locations.models import ServiceArea
from apps.notifications.models import NotificationIntent
from apps.partners.models import PartnerProfile
from apps.rides import engine, selectors
from apps.rides.exceptions import NoFeeDueError
from apps.rides.models import (
    CaptainDailyFee,
    CaptainDutySession,
    CaptainFeeSlab,
    CaptainPass,
    CaptainPassPlan,
    Ride,
    RideState,
)
from apps.rides.services import (
    complete_fee_payment,
    pay_fees,
    replace_fee_slabs,
    settle_daily_fees,
    start_duty,
)
from tests.rides.helpers import make_user, partner_client, ready_captain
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


@pytest.mark.usefixtures("slabs", "ride_redis")
@pytest.mark.parametrize(("status", "charged"), [("DUE", True), ("UNPAID", False)])
def test_parcel_money_not_marked_received_still_counts(
    *, area: ServiceArea, settings: SettingsWrapper, status: str, charged: bool
) -> None:
    """Marking it received after midnight must not avoid the fee; "Not paid" is left out."""
    settings.RIDES_ROUTING_PROVIDER = "fake"
    with freeze_time(at(9, 12)):
        ride, parcel_driver = at_drop(make_user("Priya Rider"), area)
        assert deliver(parcel_driver, ride, engine.parcel_delivery_pin(ride.id)).status_code == 200
        Ride.objects.filter(pk=ride.pk).update(payment_status=status)
        assert selectors.captain_earnings(parcel_driver, period="today").earned_paise == 0
    CaptainPass.objects.all().delete()  # the builder's captain holds a pass

    settle()

    row = CaptainDailyFee.objects.get(partner=parcel_driver)
    expected = (ride.fare_paise + ride.waiting_paise, 900) if charged else (0, 0)
    assert (row.earned_paise, row.fee_paise) == expected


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


@pytest.mark.usefixtures("slabs")
def test_new_slabs_never_reach_back_to_finished_days(
    driver: PartnerProfile, area: ServiceArea
) -> None:
    """Saved before yesterday was settled: yesterday pays by the slabs it was worked under."""
    trip(driver, area, paise=8000)
    trip(driver, area, paise=8000, when=at(10, 0, 0, 10))

    with freeze_time(at(10, 0, 0, 30)):
        replace_fee_slabs(
            operator=driver.user,
            vehicle_type="BIKE",
            slabs=[{"from_paise": 100, "fee_paise": 5000}],
        )
    settle(at(11, 8))

    assert dict(CaptainDailyFee.objects.values_list("day", "fee_paise")) == {
        DAY: 900,
        DAY + timedelta(days=1): 5000,
    }


@pytest.mark.django_db(transaction=True)
def test_two_operators_saving_at_once_take_turns() -> None:
    """The first slabs of a vehicle: no rows to lock, yet one whole table wins."""
    operator = make_user("Ops Person")
    tables = [[(100, 900), (500, 1900)], [(100, 2900), (700, 3900)]]
    start = threading.Barrier(2)
    errors: list[Exception] = []

    def save(table: list[tuple[int, int]]) -> None:
        try:
            start.wait()
            replace_fee_slabs(
                operator=operator,
                vehicle_type="CAB",
                slabs=[{"from_paise": a, "fee_paise": b} for a, b in table],
            )
        except Exception as error:
            errors.append(error)
        finally:
            connection.close()

    threads = [threading.Thread(target=save, args=(table,)) for table in tables]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(timeout=30)

    assert errors == []
    assert list(CaptainFeeSlab.objects.values_list("from_paise", "fee_paise")) in tables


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
    # Only the captain taken off duty hears about it, and only once.
    settle(NEXT_MORNING + timedelta(minutes=1))
    notice = NotificationIntent.objects.get(template_code="rides_duty_ended_fee")
    assert (notice.recipient_id, notice.channel) == (driver.user_id, "PUSH")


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


# --- paying -----------------------------------------------------------------------------------


def owe(driver: PartnerProfile, day: date = DAY, fee_paise: int = 900) -> CaptainDailyFee:
    return CaptainDailyFee.objects.create(
        partner=driver, day=day, vehicle_type="BIKE", earned_paise=8000, fee_paise=fee_paise
    )


def test_paying_covers_every_day_owed_and_opens_duty(driver: PartnerProfile) -> None:
    owe(driver)
    owe(driver, DAY - timedelta(days=1), 1900)
    owe(driver, DAY - timedelta(days=2), 0)  # a free day is not part of the payment

    attempt = pay_fees(partner=driver, idempotency_key="k-1")

    assert (attempt.purpose, attempt.amount_paise) == ("RIDE_DAILY_FEE", 2800)
    assert selectors.due_fees().count() == 2  # starting a payment is not paying

    simulate_capture(attempt_id=attempt.id, customer_id=driver.user_id)

    attempt.refresh_from_db()
    assert attempt.status == PaymentAttempt.Status.CAPTURED
    assert not attempt.refunds.exists()
    assert not selectors.due_fees().exists()
    assert start_duty(partner=driver).ended_at is None


def test_nothing_due_is_refused(driver: PartnerProfile) -> None:
    owe(driver, fee_paise=0)

    with pytest.raises(NoFeeDueError):
        pay_fees(partner=driver, idempotency_key="k-1")
    assert not PaymentAttempt.objects.exists()


def test_tapping_again_returns_the_same_payment(driver: PartnerProfile) -> None:
    owe(driver)

    first = pay_fees(partner=driver, idempotency_key="tap-1")
    second = pay_fees(partner=driver, idempotency_key="tap-2")

    assert second.id == first.id


@pytest.mark.parametrize("status", ["FAILED", "EXPIRED"])
def test_a_payment_that_failed_can_be_tried_again(driver: PartnerProfile, status: str) -> None:
    owe(driver)
    first = pay_fees(partner=driver, idempotency_key="k-1")
    PaymentAttempt.objects.filter(pk=first.pk).update(status=status)

    second = pay_fees(partner=driver, idempotency_key="k-2")

    assert second.id != first.id
    assert complete_fee_payment(payment_attempt_id=second.id)


def test_a_replaced_payment_is_sent_back(driver: PartnerProfile) -> None:
    """Another day falls due while the first payment hangs: the new payment covers both."""
    owe(driver, DAY - timedelta(days=1))
    old = pay_fees(partner=driver, idempotency_key="k-1")
    owe(driver)
    new = pay_fees(partner=driver, idempotency_key="k-2")

    assert new.amount_paise == 1800
    assert complete_fee_payment(payment_attempt_id=old.id) is False  # Commerce refunds it
    assert selectors.due_fees().count() == 2
    assert complete_fee_payment(payment_attempt_id=new.id) is True
    assert not selectors.due_fees().exists()


def test_a_slow_payment_is_not_replaced(driver: PartnerProfile) -> None:
    """Confirmed after the 30 minute window: the same order stays, so it cannot be paid twice."""
    owe(driver)
    first = pay_fees(partner=driver, idempotency_key="k-1")
    PaymentAttempt.objects.filter(pk=first.pk).update(
        status="CREATED", created_at=timezone.now() - timedelta(hours=2)
    )

    assert pay_fees(partner=driver, idempotency_key="k-2").id == first.id
    assert complete_fee_payment(payment_attempt_id=first.id) is True


def test_an_authorised_payment_is_kept_when_another_day_falls_due(driver: PartnerProfile) -> None:
    owe(driver, DAY - timedelta(days=1))
    first = pay_fees(partner=driver, idempotency_key="k-1")
    PaymentAttempt.objects.filter(pk=first.pk).update(status="AUTHORIZED")
    owe(driver)

    assert pay_fees(partner=driver, idempotency_key="k-2").id == first.id
    assert complete_fee_payment(payment_attempt_id=first.id) is True
    assert selectors.due_fees().get().day == DAY  # only the new day is left
    assert pay_fees(partner=driver, idempotency_key="k-3").amount_paise == 900


def test_a_payment_stuck_without_an_order_is_given_up_on(driver: PartnerProfile) -> None:
    owe(driver)
    first = pay_fees(partner=driver, idempotency_key="k-1")
    PaymentAttempt.objects.filter(pk=first.pk).update(
        status="PROVIDER_PENDING", created_at=timezone.now() - timedelta(hours=2)
    )

    assert pay_fees(partner=driver, idempotency_key="k-2").id != first.id


def test_a_replaced_payment_stays_linked_to_its_captain(driver: PartnerProfile) -> None:
    owe(driver, DAY - timedelta(days=1))
    old = pay_fees(partner=driver, idempotency_key="k-1")
    owe(driver)
    new = pay_fees(partner=driver, idempotency_key="k-2")

    assert new.retry_of_id == old.id
    assert attempt_belongs_to(attempt=old, customer_id=driver.user_id)
    assert not attempt_belongs_to(attempt=old, customer_id=make_user("Other").id)

    for attempt in (new, old):
        simulate_capture(attempt_id=attempt.id, customer_id=driver.user_id)
    old.refresh_from_db()
    assert old.duplicate_of_id == new.id
    assert old.refunds.get().amount_paise == old.amount_paise
    assert not new.refunds.exists()


def test_completing_twice_keeps_the_first_time(driver: PartnerProfile) -> None:
    fee = owe(driver)
    attempt = pay_fees(partner=driver, idempotency_key="k-1")

    assert complete_fee_payment(payment_attempt_id=attempt.id) is True
    fee.refresh_from_db()
    first_paid_at = fee.paid_at
    assert complete_fee_payment(payment_attempt_id=attempt.id) is True

    fee.refresh_from_db()
    assert fee.paid_at == first_paid_at


def test_only_the_captain_owns_the_payment(driver: PartnerProfile) -> None:
    owe(driver)
    attempt = pay_fees(partner=driver, idempotency_key="k-1")

    assert attempt_belongs_to(attempt=attempt, customer_id=driver.user_id)
    assert not attempt_belongs_to(attempt=attempt, customer_id=make_user("Other").id)


def test_one_captain_never_pays_for_another(driver: PartnerProfile) -> None:
    other = PartnerProfile.objects.get(user=ready_captain("Other Captain")[0])
    owe(driver)
    owe(other)

    attempt = pay_fees(partner=driver, idempotency_key="k-1")
    complete_fee_payment(payment_attempt_id=attempt.id)

    assert attempt.amount_paise == 900
    assert list(selectors.due_fees().values_list("partner_id", flat=True)) == [other.id]


# --- the captain's API ------------------------------------------------------------------------

FEES = "/api/v1/partner/rides/fees/"
PAY = f"{FEES}pay/"


def test_the_fee_list_is_mine_newest_day_first(driver: PartnerProfile) -> None:
    owe(PartnerProfile.objects.get(user=ready_captain("Other Captain")[0]))
    owe(driver)
    owe(driver, DAY - timedelta(days=1), 0)

    rows = partner_client(driver.user).get(FEES).json()["results"]

    assert [(row["day"], row["fee_paise"], row["paid_at"]) for row in rows] == [
        ("2026-11-09", 900, None),
        ("2026-11-08", 0, None),
    ]


def test_pay_starts_a_payment_and_a_retry_replays_it(driver: PartnerProfile) -> None:
    owe(driver)
    client = partner_client(driver.user)

    first = client.post(PAY, HTTP_IDEMPOTENCY_KEY="same")
    second = client.post(PAY, HTTP_IDEMPOTENCY_KEY="same")

    attempt = PaymentAttempt.objects.get()
    assert first.status_code == 201
    assert first.json() == {"payment_attempt_id": str(attempt.id), "amount_paise": 900}
    assert second.json() == first.json()
    assert second["Idempotent-Replay"] == "true"


def test_pay_refuses_without_a_key_or_a_fee(driver: PartnerProfile) -> None:
    client = partner_client(driver.user)

    nothing = client.post(PAY, HTTP_IDEMPOTENCY_KEY="k-1")
    owe(driver)
    no_key = client.post(PAY)

    assert (nothing.status_code, nothing.json()["error"]["code"]) == (409, "no_fee_due")
    assert no_key.status_code == 400
    assert not PaymentAttempt.objects.exists()
