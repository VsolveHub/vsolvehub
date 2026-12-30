"""Two people, one vehicle, the same moment. Run against real PostgreSQL, with nothing mocked."""

from concurrent.futures import ThreadPoolExecutor
from importlib import import_module
from threading import Barrier
from typing import Any

import pytest
from django.apps import apps as django_apps
from django.db import close_old_connections, connections

from apps.catalog.models import ServiceVariant
from apps.commerce.models import PaymentAttempt, Refund
from apps.foundation.storage import VerifiedObject
from apps.rental.models import RentalBooking
from apps.rental.services import RentalStateError, cancel_booking
from apps.rental.vehicles import licences
from apps.rental.vehicles.models import SelfDriveRulesVersion
from tests.rental.vehicles.booking_helpers import book, license_for, pay, person
from tests.rental.vehicles.conftest import DIGEST, FILE, FakeStorage

pytestmark = pytest.mark.django_db(transaction=True)


@pytest.fixture
def ready(request: pytest.FixtureRequest, monkeypatch: pytest.MonkeyPatch) -> Any:
    """A vehicle on sale. An earlier transaction test may have emptied the first rows."""
    request.getfixturevalue("transactional_db")
    first_rows = import_module("apps.rental.migrations.0024_self_drive_rules_and_kinds")
    if not SelfDriveRulesVersion.objects.exists():
        first_rows.add_first_rules(django_apps, None)
    if not ServiceVariant.objects.filter(code="self-drive-car").exists():
        first_rows.add_vehicle_kinds(django_apps, None)
    store = FakeStorage(stored=VerifiedObject(len(FILE), "image/jpeg", DIGEST))
    monkeypatch.setattr(licences, "licence_storage", lambda: store)
    return request.getfixturevalue("live")


def together(*jobs: Any) -> list[Any]:
    """Run them at the same moment. A refusal comes back as its code."""
    barrier = Barrier(len(jobs))

    def run(job: Any) -> Any:
        close_old_connections()
        try:
            barrier.wait(timeout=15)
            return job()
        except RentalStateError as exc:
            return exc.code
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=len(jobs)) as pool:
        return [done.result(timeout=30) for done in [pool.submit(run, job) for job in jobs]]


def test_only_one_of_two_simultaneous_bookings_succeeds(ready: Any) -> None:
    people = [person("+919800000095", "First"), person("+919800000096", "Second")]
    for customer in people:
        license_for(customer, ready)

    results = together(*(lambda who=who: book(who, ready) for who in people))

    assert [result for result in results if isinstance(result, str)] == ["vehicle_unavailable"]
    assert RentalBooking.objects.count() == 1
    assert PaymentAttempt.objects.count() == 1


def test_two_simultaneous_cancels_refund_once(ready: Any) -> None:
    customer = person("+919800000097", "Cancels")
    license_for(customer, ready)
    booking = pay(book(customer, ready))

    def cancel() -> None:
        cancel_booking(booking=RentalBooking.objects.get(pk=booking.pk), customer=customer)

    together(cancel, cancel)

    refund = Refund.objects.get()
    assert refund.amount_paise == refund.payment_attempt.amount_paise
