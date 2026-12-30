"""Fixtures shared across app test packages."""

from collections.abc import Iterator
from datetime import UTC, datetime

import pytest
from _pytest.monkeypatch import MonkeyPatch
from django.utils import timezone
from freezegun import freeze_time
from pytest_django.fixtures import SettingsWrapper

#: Wider than the furthest bookable visit (`M1_SCHEDULED_MAX_DAYS`) plus slack.
_WIDE_OPEN_MINUTES = 30 * 24 * 60

#: Monday 2026-08-10, 10:00 in Asia/Kolkata: inside business hours and every seeded rota.
_MONDAY_MORNING = datetime(2026, 8, 10, 4, 30, tzinfo=UTC)


@pytest.fixture
def instant_bookings(monkeypatch: MonkeyPatch) -> Iterator[None]:
    """Make `_plan` book "as soon as possible", with every `_partner` online nearby.

    Only an instant booking is offered to Partners; a scheduled one is assigned directly and has
    no `PartnerOffer`. An instant booking needs an online Partner inside business hours, so the
    clock starts at a weekday morning and runs on from there.
    """
    monkeypatch.setattr("tests.carts.test_fulfilment_planning.default_booking_mode", "INSTANT")
    with freeze_time(_MONDAY_MORNING, tick=True):
        yield


@pytest.fixture
def replacement_search_waits(monkeypatch: MonkeyPatch) -> None:
    """Hold back the automatic search that follows a Partner handing a paid job back.

    A worker runs it moments later in real life. Tests run it at once, and with nobody else to
    find it cancels and refunds the visit before the test can look at the released state. The
    search itself is tested in `tests/fulfilment/test_replacement.py`.
    """

    def _not_yet(*, booking_id: object) -> None:
        del booking_id

    monkeypatch.setattr("apps.fulfilment.handlers.attempt_booking_replacement", _not_yet)


@pytest.fixture
def partner_gates_open(settings: SettingsWrapper) -> None:
    """Open the Partner en-route and arrival gates for tests that are about something else.

    Lifecycle tests drive a visit booked for tomorrow morning through en route and arrival to
    reach the state they actually exercise — cancellation, completion, refunds, recovery. The
    server-clock gates (`apps.fulfilment.gates`) would refuse those steps a day early, and the
    tests are not about the clock. Opting in is explicit, per module, so a reader can see it.

    Only the two command gates are widened. The address-disclosure gate is left alone, so a
    module opting in still sees the Partner projection withhold the Customer's door and number.
    The gates themselves are tested at production values in
    `tests/fulfilment/test_partner_time_gates.py`.
    """

    settings.M1_EN_ROUTE_OPENS_MINUTES = _WIDE_OPEN_MINUTES
    settings.M1_ARRIVAL_OPENS_MINUTES = _WIDE_OPEN_MINUTES


@pytest.fixture(autouse=True)
def _stay_contact_gate_off(request: pytest.FixtureRequest, monkeypatch: MonkeyPatch) -> None:
    """Let Stays tests about bookings skip the unlock step.

    Enquiries and visit requests are free; a paid reservation still needs the owner's contact
    unlocked first. Most flow tests are about what happens after that, so the check is off for
    them. Tests of the gate itself are marked ``@pytest.mark.contact_gate`` and keep it on
    (`tests/stay/test_contact_unlock.py`).
    """
    if request.node.get_closest_marker("contact_gate"):
        return

    def _allow(_customer: object, _prop: object) -> None:
        return None

    for module in ("apps.stay.services", "apps.stay.platform", "apps.stay.visits"):
        monkeypatch.setattr(f"{module}.require_unlocked", _allow)


@pytest.fixture(autouse=True)
def _stay_plan_limits_off(request: pytest.FixtureRequest, monkeypatch: MonkeyPatch) -> None:
    """Let Stays tests list as many properties and rooms as they need.

    The free plan allows one property and two rooms. Flow tests are not about plans, so the
    limits are off for them. Tests of the limits are marked ``@pytest.mark.plan_limits`` and keep
    them on (`tests/stay/test_stay_subscriptions.py`, `tests/stay/test_stay_pricing.py`).
    """
    if request.node.get_closest_marker("plan_limits"):
        return

    def _no_limits(_host: object) -> tuple[None, None]:
        return (None, None)

    monkeypatch.setattr("apps.stay.monetisation._plan_limits", _no_limits)


@pytest.fixture(autouse=True)
def _stay_contact_consent_given(request: pytest.FixtureRequest, monkeypatch: MonkeyPatch) -> None:
    """Let Stays tests publish without first agreeing to share the owner's number.

    An owner agrees once, on their first publish. Tests of that permission are marked
    ``@pytest.mark.contact_consent`` and keep it on (`tests/stay/test_stay_pricing.py`).
    """
    if request.node.get_closest_marker("contact_consent"):
        return

    monkeypatch.setattr("apps.stay.services.host_contact_consent", lambda _host: timezone.now())
