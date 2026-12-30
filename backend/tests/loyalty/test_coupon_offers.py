"""`GET /api/v1/customer/coupons/offers/`: the "Offers for this payment" list."""

from datetime import timedelta
from http import HTTPStatus
from typing import Any
from uuid import uuid4

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.fulfilment.models import ScopeAmendment
from apps.identity.models import User
from apps.loyalty.models import Coupon, CouponTarget, CouponUse
from tests.fulfilment.test_amendment_coupons import BOTH, DISCOUNT, _approve, _proposed

pytestmark = [
    pytest.mark.django_db(transaction=True),
    pytest.mark.usefixtures("partner_gates_open"),
]

URL = "/api/v1/customer/coupons/offers/"


def _offers(user: User | None, amendment: ScopeAmendment) -> Any:
    client = APIClient()
    if user is not None:
        client.force_authenticate(user=user)
    return client.get(URL, {"kind": "SCOPE_AMENDMENT", "reference_id": str(amendment.id)})


def _coupon(code: str, flat_paise: int, kinds: list[str], **fields: Any) -> Coupon:
    now = timezone.now()
    values: dict[str, Any] = {
        "status": Coupon.Status.ACTIVE,
        "starts_at": now - timedelta(days=1),
        "ends_at": now + timedelta(days=7),
        **fields,
    }
    coupon = Coupon.objects.create(
        code=code,
        title=code,
        customer_line=code,
        discount_type=Coupon.DiscountType.FLAT,
        flat_paise=flat_paise,
        created_by=Coupon.objects.get(code="EXTRA10").created_by,
        **values,
    )
    CouponTarget.objects.create(coupon=coupon, booking_type="FIXED_PRICE", payment_kinds=kinds)
    return coupon


def test_the_offer_carries_what_it_saves() -> None:
    booked, amendment = _proposed("offers-one")

    response = _offers(booked.customer, amendment)

    assert response.status_code == HTTPStatus.OK
    assert response.json() == {
        "results": [
            {
                "code": "EXTRA10",
                "title": "10 off extra work",
                "customer_line": "10 off extra work",
                "saving_paise": DISCOUNT,
            }
        ]
    }


def test_the_biggest_saving_comes_first() -> None:
    booked, amendment = _proposed("offers-order")
    _coupon("SMALL", DISCOUNT - 500, ["EXTRA_WORK"])
    _coupon("LARGE", DISCOUNT + 500, ["EXTRA_WORK"])

    results = _offers(booked.customer, amendment).json()["results"]

    assert [offer["code"] for offer in results] == ["LARGE", "EXTRA10", "SMALL"]


@pytest.mark.parametrize(
    "fields",
    [
        {"show_in_offers": False},
        {"status": Coupon.Status.DRAFT},
        {"status": Coupon.Status.PAUSED},
        {"status": Coupon.Status.ENDED},
        {"starts_at": timezone.now() + timedelta(days=2)},
        {
            "starts_at": timezone.now() - timedelta(days=9),
            "ends_at": timezone.now() - timedelta(days=2),
        },
        {"min_amount_paise": 100_000_000},
    ],
)
def test_a_coupon_that_cannot_be_used_is_not_offered(fields: dict[str, Any]) -> None:
    booked, amendment = _proposed("offers-hidden")
    _coupon("HIDDEN", DISCOUNT, ["EXTRA_WORK"], **fields)

    results = _offers(booked.customer, amendment).json()["results"]

    assert [offer["code"] for offer in results] == ["EXTRA10"]


def test_a_coupon_for_another_payment_is_not_offered() -> None:
    booked, amendment = _proposed("offers-other-payment")
    _coupon("BOOKONLY", DISCOUNT, ["BOOKING"])

    results = _offers(booked.customer, amendment).json()["results"]

    assert [offer["code"] for offer in results] == ["EXTRA10"]


def test_a_started_payment_has_no_offers() -> None:
    booked, amendment = _proposed("offers-started")
    _approve(booked, amendment, BOTH)
    assert CouponUse.objects.exists()

    assert _offers(booked.customer, amendment).json() == {"results": []}


def test_asking_twice_gives_the_same_list_and_holds_nothing() -> None:
    booked, amendment = _proposed("offers-twice")

    first = _offers(booked.customer, amendment).json()

    assert _offers(booked.customer, amendment).json() == first
    assert not CouponUse.objects.exists()


def test_somebody_elses_payment_is_a_404() -> None:
    _booked, amendment = _proposed("offers-not-yours")
    stranger = User.objects.create_user(phone_number="+919820099991")

    assert _offers(stranger, amendment).status_code == HTTPStatus.NOT_FOUND


def test_signing_in_is_required() -> None:
    _booked, amendment = _proposed("offers-signed-out")

    response = _offers(None, amendment)

    # Session sign-in has no challenge to send back, so the API refuses with 403 everywhere.
    assert response.status_code == HTTPStatus.FORBIDDEN
    assert response.json()["error"]["code"] == "not_authenticated"


@pytest.mark.parametrize(
    "query",
    [{}, {"kind": "SCOPE_AMENDMENT"}, {"kind": "NOPE", "reference_id": str(uuid4())}],
)
def test_bad_input_is_a_400(query: dict[str, str]) -> None:
    booked, _amendment = _proposed("offers-bad-input")
    client = APIClient()
    client.force_authenticate(user=booked.customer)

    assert client.get(URL, query).status_code == HTTPStatus.BAD_REQUEST
