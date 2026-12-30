"""Operations: watching rides, deciding problems, rules, routes and ID checks (O1 to O9)."""

from datetime import datetime, timedelta
from typing import Any

import pytest
from django.utils import timezone
from freezegun import freeze_time

from apps.commerce.models import Refund
from apps.commerce.services.refund_requests import retry_failed_refund
from apps.notifications.models import NotificationIntent
from apps.payouts.models import PartnerEarningHold, PartnerLedgerEntry
from apps.rides.models import RideSosEvent
from apps.shared_trips.models import (
    SharedDispute,
    SharedSuspension,
    SharedTripRules,
)
from tests.rides.test_constraints import make_ride
from tests.shared_trips.test_posting import listed_route
from tests.shared_trips.test_trip_day import dispute
from tests.shared_trips.world import (
    HYDERABAD,
    ME,
    OPS,
    RULES,
    VIJAYAWADA,
    Driver,
    Rider,
    act,
    arrive,
    board,
    book,
    booking_now,
    code_of,
    finish_trip,
    key,
    make_rider,
    operator,
    post_ride,
    ride_body,
    ride_now,
    start_trip,
    status_of,
    step,
)

pytestmark = pytest.mark.django_db


def post(ops: Rider, path: str, **body: Any) -> Any:
    return ops.api.post(f"{OPS}/{path}", body, format="json", **key())


def rows(ops: Rider, path: str, **query: Any) -> list[dict[str, Any]]:
    response = ops.api.get(f"{OPS}/{path}", query)
    assert response.status_code == 200, response.json()
    found: list[dict[str, Any]] = response.json()["results"]
    return found


class TestWho:
    @pytest.mark.parametrize("path", ["rides/", "sos/", "disputes/", "rules/"])
    def test_only_operations(self, rider: Rider, driver: Driver, path: str) -> None:
        for someone in (rider.api, driver.api):
            assert someone.get(f"{OPS}/{path}").status_code == 403

    def test_money_and_rules_need_a_fresh_code(self, driver: Driver, leaves: datetime) -> None:
        ride = post_ride(driver, leaves)
        ops = operator(stepped_up=False)

        assert post(ops, f"rides/{ride['id']}/cancel/", reason="Testing").status_code == 403
        assert post(ops, "rules/save/", base_version=1, platform_fee_paise=1).status_code == 403


class TestRides:
    def test_the_list_filters_by_status_day_and_route(
        self, driver: Driver, rider: Rider, leaves: datetime
    ) -> None:
        ride = post_ride(driver, leaves)
        book(rider, ride, seats=2)
        ops, route = operator(), listed_route()

        (row,) = rows(ops, "rides/", status="OPEN", leaving_on=leaves.date(), route=route.pk)
        assert (row["seats_booked"], row["bookings"], row["stops_between"]) == (2, 1, 1)
        assert rows(ops, "rides/", status="CANCELLED") == []
        assert rows(ops, "rides/", leaving_on=leaves.date() + timedelta(days=1)) == []

    def test_a_force_cancel_mid_trip_refunds_those_still_travelling(
        self, driver: Driver, rider: Rider, leaves: datetime
    ) -> None:
        ride = post_ride(driver, leaves)
        booked = book(rider, ride, seats=2)
        start_trip(driver, ride, leaves)
        ops = operator()
        shown = ops.api.get(f"{OPS}/rides/{ride['id']}/").json()
        assert shown["refund_if_cancelled_paise"] == booked["total_paise"]
        assert shown["passengers"][0]["person"]["phone_number"]

        done = post(ops, f"rides/{ride['id']}/cancel/", reason="Car broke down")

        assert done.status_code == 204
        after = ops.api.get(f"{OPS}/rides/{ride['id']}/").json()
        assert (after["status"], after["cancelled_by"]) == ("CANCELLED", "OPERATIONS")
        assert Refund.objects.get().amount_paise == booked["total_paise"]
        assert booking_now(rider, booked)["cancelled_by"] == "OPERATIONS"

    def test_a_cancel_part_way_pays_the_driver_for_those_already_carried(
        self, driver: Driver, rider: Rider, leaves: datetime
    ) -> None:
        ride = post_ride(driver, leaves)
        carried = book(rider, ride, end=1)
        absent = book(make_rider("Absent"), ride)
        going = book(make_rider("Going"), ride)
        start_trip(driver, ride, leaves)
        with freeze_time(leaves + timedelta(minutes=5)):
            assert board(driver, carried).status_code == 200
            assert board(driver, going).status_code == 200
            assert act(driver, absent, "no-show").status_code == 200
            assert step(driver, ride, "leave-stop", from_stop=0).status_code == 200
            assert arrive(driver, ride, 1).status_code == 200
            assert act(driver, carried, "drop-off").status_code == 200

        ops = operator()
        done = post(ops, f"rides/{ride['id']}/cancel/", reason="Car broke down")

        assert done.status_code == 204
        owed = carried["seat_price_paise"] + absent["seat_price_paise"]
        entries = PartnerLedgerEntry.objects.filter(partner=driver.partner)
        assert sorted(entries.values_list("net_paise", flat=True)) == sorted(
            [carried["seat_price_paise"], absent["seat_price_paise"]]
        )
        assert Refund.objects.get().amount_paise == going["total_paise"]
        assert ride_now(driver, ride)["earned_paise"] == owed
        shown = ops.api.get(f"{OPS}/rides/{ride['id']}/").json()
        assert shown["driver_earns_paise"] == owed

    def test_sos_shows_on_the_ride_until_resolved(
        self, driver: Driver, rider: Rider, leaves: datetime
    ) -> None:
        ride = post_ride(driver, leaves)
        booked = book(rider, ride)
        start_trip(driver, ride, leaves)
        rider.api.post(f"{ME}/bookings/{booked['id']}/sos/", {}, format="json")
        ops = operator()

        (alert,) = rows(ops, "sos/", status="OPEN")
        assert alert["raised_by"]["name"] == "Nisha Reddy"
        assert ops.api.get(f"{OPS}/counts/").json()["sos"] == 1
        assert post(ops, f"sos/{alert['id']}/resolve/", note="Called both").status_code == 204
        assert ops.api.get(f"{OPS}/rides/{ride['id']}/").json()["open_sos"] == []

    def test_the_sos_count_includes_private_rides(self) -> None:
        ride = make_ride()
        alert = RideSosEvent.objects.create(ride=ride, raised_by=ride.rider)
        ops = operator()

        assert ops.api.get(f"{OPS}/counts/").json()["sos"] == 1
        RideSosEvent.objects.filter(pk=alert.pk).update(
            status=RideSosEvent.Status.RESOLVED, resolved_by=ops.user, resolved_at=timezone.now()
        )
        assert ops.api.get(f"{OPS}/counts/").json()["sos"] == 0


class TestDisputes:
    @pytest.fixture
    def disputed(self, driver: Driver, rider: Rider, leaves: datetime) -> dict[str, Any]:
        ride = post_ride(driver, leaves)
        booked = book(rider, ride)
        ends = finish_trip(driver, ride, booked, leaves)
        with freeze_time(ends):
            assert dispute(rider, booked).status_code == 201
        return booked

    def test_refunding_returns_everything_and_takes_the_drivers_money(
        self, driver: Driver, rider: Rider, disputed: dict[str, Any]
    ) -> None:
        ops = operator()
        (row,) = rows(ops, "disputes/", status="OPEN")
        shown = ops.api.get(f"{OPS}/disputes/{row['id']}/").json()
        assert shown["held_paise"] == disputed["seat_price_paise"]
        assert shown["facts"]["arrived_distance_m"] == 0

        for _ in range(2):
            done = post(ops, f"disputes/{row['id']}/decide/", refund=True, note="Driver was early")
            assert done.status_code == 204

        assert Refund.objects.get().amount_paise == disputed["total_paise"]
        assert sum(PartnerLedgerEntry.objects.values_list("net_paise", flat=True)) == 0
        told = NotificationIntent.objects.filter(template_code__startswith="shared_dispute")
        assert {n.recipient_id for n in told} == {rider.user.pk, driver.user.pk}

    @pytest.mark.usefixtures("disputed")
    def test_keeping_the_charge_releases_the_money(self) -> None:
        ops, found = operator(), SharedDispute.objects.get()

        post(ops, f"disputes/{found.pk}/decide/", refund=False, note="Records are clear")

        assert not PartnerEarningHold.objects.filter(released_at__isnull=True).exists()
        assert Refund.objects.count() == 0
        again = post(ops, f"disputes/{found.pk}/decide/", refund=True, note="Changed my mind")
        assert code_of(again) == (409, "shared_wrong_moment")

    def test_a_missed_pickup_is_in_the_no_shows(self, disputed: dict[str, Any]) -> None:
        (row,) = rows(operator(), "no-shows/")

        assert (row["code"], row["dispute_status"]) == (disputed["code"], "OPEN")


class TestRefunds:
    def test_a_failed_refund_is_sent_again_once(
        self, driver: Driver, rider: Rider, leaves: datetime
    ) -> None:
        ride = post_ride(driver, leaves)
        booked = book(rider, ride)
        ops = operator()
        post(ops, f"rides/{ride['id']}/cancel/", reason="Bad weather")
        failed = Refund.objects.get()
        assert code_of(post(ops, f"refunds/{failed.pk}/retry/")) == (409, "shared_wrong_moment")
        Refund.objects.update(status=Refund.Status.FAILED)

        for _ in range(2):
            assert post(ops, f"refunds/{failed.pk}/retry/").status_code == 204

        assert Refund.objects.count() == 2
        assert [row["can_retry"] for row in rows(ops, "refunds/")] == [False, False]
        assert booking_now(rider, booked)["refund"]["amount_paise"] == booked["total_paise"]

    def test_finance_and_shared_trips_never_both_send_it_again(
        self, driver: Driver, rider: Rider, leaves: datetime
    ) -> None:
        ride = post_ride(driver, leaves)
        book(rider, ride)
        ops = operator()
        post(ops, f"rides/{ride['id']}/cancel/", reason="Bad weather")
        failed = Refund.objects.get()
        # Half of the payment, so there is money left that a second retry could take.
        half = failed.amount_paise // 2
        Refund.objects.update(
            status=Refund.Status.FAILED, amount_paise=half, gateway_refund_paise=half
        )

        sent = retry_failed_refund(refund_id=failed.pk, requested_by_id=None)
        assert post(ops, f"refunds/{failed.pk}/retry/").status_code == 204

        failed.refresh_from_db()
        assert failed.replaced_by_id == sent.pk
        assert Refund.objects.count() == 2


class TestReports:
    def test_blocking_a_driver_cancels_what_is_coming(
        self, driver: Driver, rider: Rider, leaves: datetime
    ) -> None:
        ride = post_ride(driver, leaves)
        booked = book(rider, ride)
        rider.api.post(
            f"{ME}/bookings/{booked['id']}/report/",
            {"kind": "SAFETY", "details": "Threatening messages"},
            format="json",
        )
        ops = operator()
        (row,) = rows(ops, "reports/", status="OPEN")
        assert (row["about_name"], row["about_side"]) == ("Arjun Mehta", "DRIVER")
        shown = ops.api.get(f"{OPS}/reports/{row['id']}/").json()
        assert shown["block_effect"] == {
            "rides": 1,
            "bookings": 0,
            "refund_paise": booked["total_paise"],
            "driving_now": False,
        }

        assert post(ops, f"reports/{row['id']}/block/", note="Confirmed by chat").status_code == 204

        assert status_of(booked) == "CANCELLED"
        body = ride_body(leaves + timedelta(days=2))
        refused = driver.api.post(
            "/api/v1/partner/shared-trips/rides/", body, format="json", **key()
        )
        assert code_of(refused) == (409, "shared_account_paused")
        (blocked,) = rows(ops, "blocked/")
        assert blocked["is_driver"] is True
        assert post(ops, f"blocked/{blocked['id']}/lift/", reason="Appeal won").status_code == 204
        assert SharedSuspension.objects.get().lift_reason == "Appeal won"

    def test_a_warning_never_says_who_reported(
        self, driver: Driver, rider: Rider, leaves: datetime
    ) -> None:
        booked = book(rider, post_ride(driver, leaves))
        rider.api.post(
            f"{ME}/bookings/{booked['id']}/report/",
            {"kind": "OTHER", "details": "Loud music"},
            format="json",
        )
        ops = operator()
        (row,) = rows(ops, "reports/")

        post(ops, f"reports/{row['id']}/decide/", outcome="WARNED", note="First warning")

        sent = NotificationIntent.objects.get(template_code="shared_warning")
        assert sent.recipient_id == driver.user.pk
        assert "Nisha" not in str(sent.context)


class TestRulesAndRoutes:
    def test_a_change_makes_a_version_and_leaves_bookings_alone(
        self, driver: Driver, rider: Rider, leaves: datetime
    ) -> None:
        ride = post_ride(driver, leaves)
        booked = book(rider, ride)
        ops = operator()

        saved = post(ops, "rules/save/", base_version=1, platform_fee_paise=5900)

        assert saved.status_code == 201, saved.json()
        assert saved.json()["note"] == "Platform fee ₹49 → ₹59"
        assert booking_now(rider, booked)["platform_fee_paise"] == 4900
        assert len(ops.api.get(f"{OPS}/rules/").json()["history"]) == 2
        stale = post(ops, "rules/save/", base_version=1, platform_fee_paise=6900)
        assert code_of(stale) == (409, "shared_rules_changed")

    def test_the_first_version_needs_everything(self) -> None:
        ops = operator()

        refused = post(ops, "rules/save/", base_version=0, platform_fee_paise=4900)
        assert code_of(refused) == (409, "shared_rules_incomplete")
        assert post(ops, "rules/save/", base_version=0, **RULES).status_code == 201
        assert SharedTripRules.objects.get().note == "First version"

    @pytest.mark.usefixtures("rules")
    def test_refund_times_must_make_sense(self) -> None:
        refused = post(operator(), "rules/save/", base_version=1, no_refund_hours=24)

        assert code_of(refused) == (409, "shared_rules_refund_times")

    @pytest.mark.usefixtures("rules")
    def test_a_route_once(self) -> None:
        ops = operator()
        stops = [{**HYDERABAD, "km_from_start": 0}, {**VIJAYAWADA, "km_from_start": 275}]

        made = post(ops, "routes/", road_name="NH 65", stops=stops)
        assert made.status_code == 201, made.json()
        assert made.json()["stops"][1]["suggested_paise"] == 42000
        assert made.json()["stops"][1]["maximum_paise"] == 50000
        back = [{**VIJAYAWADA, "km_from_start": 0}, {**HYDERABAD, "km_from_start": 275}]
        assert code_of(post(ops, "routes/", stops=back)) == (409, "shared_route_exists")
        off = ops.api.put(
            f"{OPS}/routes/{made.json()['id']}/",
            {"road_name": "NH 65", "is_active": False, "stops": stops},
            format="json",
        )
        assert off.json()["is_active"] is False


class TestCarOwners:
    def test_the_woman_check_opens_women_only_rides(self, driver: Driver, leaves: datetime) -> None:
        ops = operator()
        path = f"car-owners/{driver.partner.pk}/"
        assert ops.api.get(f"{OPS}/{path}").json()["woman_verified_at"] is None

        assert post(ops, f"{path}woman-check/", verified=True).json()["woman_verified_at"]

        post_ride(driver, leaves, women_only=True)
        taken_back = post(ops, f"{path}woman-check/", verified=False)
        assert code_of(taken_back) == (409, "shared_women_only_rides_open")
