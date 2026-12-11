"""A9 closure: reservations and upcoming visits block erasure; supply restores on cancel."""

from datetime import time, timedelta
from typing import Any

import pytest
from django.utils import timezone

from apps.identity.account_deletion import (
    AccountDeletionRefusedError,
    cancel_deletion_on_sign_in,
    erase_account,
    request_account_deletion,
)
from apps.identity.models import User
from apps.stay.models import StayReservation, StayVisit, UnitReservation
from apps.stay.services import add_room, moderate_property, public_properties, submit_property
from tests.stay.test_publish_review_rules import _property

pytestmark = pytest.mark.django_db


@pytest.mark.parametrize("kind", ["reservation", "visit"])
@pytest.mark.parametrize("as_host", [False, True])
def test_open_stay_work_blocks_both_accounts(
    world: dict[str, Any], kind: str, as_host: bool
) -> None:
    prop = _property(world, "enquiry")
    unit = prop.units.first()
    assert unit is not None
    customer = User.objects.create_user(phone_number="+919877777777")
    day = timezone.localdate() + timedelta(days=1)
    if kind == "reservation":
        reserved = UnitReservation.objects.create(
            unit=unit, check_in=day, check_out=day + timedelta(days=1)
        )
        StayReservation.objects.create(
            property=prop,
            unit=unit,
            unit_reservation=reserved,
            customer=customer,
            check_in=day,
            check_out=day + timedelta(days=1),
            total_paise=10000,
        )
    else:
        StayVisit.objects.create(
            property=prop,
            unit=unit,
            customer=customer,
            visit_date=day,
            start_time=time(10),
            end_time=time(11),
        )
    with pytest.raises(AccountDeletionRefusedError):
        request_account_deletion(
            user=world["host_user"] if as_host else customer, current_session_key=None
        )


def test_pending_deletion_hides_stays_without_destroying_published_state(
    world: dict[str, Any],
) -> None:
    prop = _property(world, "enquiry")
    prop.managed_floors = ["Ground"]
    prop.save(update_fields=("managed_floors",))
    unit = prop.units.first()
    assert unit is not None
    add_room(unit=unit, host=world["host"], number="101", floor="Ground")
    prop = submit_property(prop=prop, host=world["host"])
    prop = moderate_property(
        prop=prop, actor=world["ops"], action="APPROVE", reason="Verified test property"
    )
    assert public_properties().filter(pk=prop.pk).exists()
    request_account_deletion(user=world["host_user"], current_session_key=None)
    assert not public_properties().filter(pk=prop.pk).exists()
    cancel_deletion_on_sign_in(world["host_user"])
    assert public_properties().filter(pk=prop.pk).exists()


def test_erasure_removes_guest_details_from_a_finished_stay(world: dict[str, Any]) -> None:
    prop = _property(world, "enquiry")
    unit = prop.units.first()
    assert unit is not None
    customer = User.objects.create_user(phone_number="+919877777777")
    day = timezone.localdate() - timedelta(days=3)
    reserved = UnitReservation.objects.create(
        unit=unit, check_in=day, check_out=day + timedelta(days=1)
    )
    reservation = StayReservation.objects.create(
        property=prop,
        unit=unit,
        unit_reservation=reserved,
        customer=customer,
        status=StayReservation.Status.CHECKED_OUT,
        check_in=day,
        check_out=day + timedelta(days=1),
        total_paise=10000,
        guest_name="Ravi Kumar",
        guest_phone="+919877777777",
    )
    visit = StayVisit.objects.create(
        property=prop,
        unit=unit,
        customer=customer,
        status=StayVisit.Status.CANCELLED,
        visit_date=day,
        start_time=time(10),
        end_time=time(11),
        message="I am Ravi, call me on 98777 77777.",
    )
    privacy_request = request_account_deletion(user=customer, current_session_key=None)

    erase_account(privacy_request_id=privacy_request.id, actor=None)

    reservation.refresh_from_db()
    assert (reservation.guest_name, reservation.guest_phone) == ("", "")
    assert reservation.total_paise == 10000
    visit.refresh_from_db()
    assert visit.message == ""
