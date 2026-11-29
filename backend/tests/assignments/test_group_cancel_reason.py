"""Why a customer cancelled a booking before paying is kept with the booking (contract 1.120.0)."""

from http import HTTPStatus

import pytest
from rest_framework.response import Response
from rest_framework.test import APIClient

from apps.carts.models import BookingGroup
from tests.assignments.test_group_dispatch import _checkout, _quote
from tests.carts.test_fulfilment_planning import _add_item, _customer_context, _partner, _plan

pytestmark = pytest.mark.django_db(transaction=True)


def _searching_group(*, key: str) -> tuple[APIClient, BookingGroup]:
    client, _customer, address_id, version = _customer_context()
    cart = _add_item(client, slug="switch-socket-repair", cart_version=version)
    _partner(suffix="47", variant_slugs=("switch-socket-repair",))
    plan = _plan(client, address_id=address_id, cart_version=int(cart["version"]))["plans"][0]
    quote = _quote(client, plan["id"], key=f"{key}-quote")
    checkout = _checkout(client, quote["id"], key=f"{key}-checkout")
    return client, BookingGroup.objects.get(id=checkout["booking_group"]["id"])


def _cancel(
    client: APIClient, group: BookingGroup, body: dict[str, object], *, key: str
) -> Response:
    response: Response = client.post(
        f"/api/v1/booking-groups/{group.id}/cancel/",
        {"expected_version": group.version, **body},
        format="json",
        HTTP_IDEMPOTENCY_KEY=key,
    )
    return response


def test_the_reason_and_feedback_are_kept_with_the_cancelled_booking() -> None:
    client, group = _searching_group(key="reason-kept")

    response = _cancel(
        client,
        group,
        {"reason": "PRICE", "feedback": "  Cheaper elsewhere.  "},
        key="reason-kept-cancel",
    )

    assert response.status_code == HTTPStatus.OK
    assert response.json()["status"] == BookingGroup.Status.CANCELLED
    group.refresh_from_db()
    assert group.cancellation_reason == BookingGroup.CancellationReason.PRICE
    assert group.cancellation_feedback == "Cheaper elsewhere."


def test_an_unknown_reason_is_refused_and_nothing_is_cancelled() -> None:
    client, group = _searching_group(key="reason-unknown")

    response = _cancel(client, group, {"reason": "BORED"}, key="reason-unknown-cancel")

    assert response.status_code == HTTPStatus.BAD_REQUEST
    group.refresh_from_db()
    assert group.status != BookingGroup.Status.CANCELLED
    assert group.cancellation_reason == ""


def test_an_app_that_sends_only_the_version_still_cancels() -> None:
    client, group = _searching_group(key="reason-absent")

    response = _cancel(client, group, {}, key="reason-absent-cancel")

    assert response.status_code == HTTPStatus.OK
    group.refresh_from_db()
    assert group.status == BookingGroup.Status.CANCELLED
    assert group.cancellation_reason == ""
    assert group.cancellation_feedback == ""
