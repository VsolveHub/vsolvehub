"""A customer reports a stay; Operations gets one case about its host."""

from http import HTTPStatus

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from apps.cases.models import OperationsCase
from apps.identity.models import Role, UserRole
from tests.helpers import force_role_client
from tests.stay.test_publish_review_rules import _go_live, _property

pytestmark = pytest.mark.django_db


def _guest(phone: str = "+919944440099") -> APIClient:
    guest = get_user_model().objects.create(phone_number=phone, full_name="Guest")
    role, _ = Role.objects.get_or_create(code="customer", defaults={"name": "Customer"})
    UserRole.objects.create(user=guest, role=role)
    return force_role_client(user=guest, role_code="customer")


def _report(client: APIClient, prop, **body):
    return client.post(f"/api/v1/stays/{prop.id}/report", {"reason": "SCAM", **body}, format="json")


def test_a_report_opens_a_case_about_the_host_and_hides_nothing(world):
    prop = _go_live(world, _property(world, "enquiry", title="Lakeview PG"))
    client = _guest()

    response = _report(client, prop, detail="Asked for a deposit first")

    assert response.status_code == HTTPStatus.CREATED, response.json()
    assert response.json() == {"received": True}
    case = OperationsCase.objects.get()
    assert (case.kind, case.owner_team, case.severity) == ("LISTING_ABUSE", "SAFETY", "NORMAL")
    assert case.partner_id == world["host"].id
    assert case.summary == "Stay reported: Lakeview PG"
    assert str(prop.id) in case.detail
    assert "Asked for a deposit first" in case.detail
    assert client.get(f"/api/v1/stays/{prop.id}").status_code == HTTPStatus.OK


def test_the_same_customer_reporting_twice_opens_one_case(world):
    prop = _go_live(world, _property(world, "enquiry"))
    client = _guest()

    assert _report(client, prop).status_code == HTTPStatus.CREATED
    assert _report(client, prop, reason="OTHER").status_code == HTTPStatus.CREATED
    assert _report(_guest("+919944440098"), prop).status_code == HTTPStatus.CREATED

    assert OperationsCase.objects.count() == 2


def test_an_unsafe_place_is_high_severity(world):
    prop = _go_live(world, _property(world, "enquiry"))

    _report(_guest(), prop, reason="UNSAFE")

    assert OperationsCase.objects.get().severity == "HIGH"


def test_refuses_signed_out_unknown_reason_and_a_stay_nobody_can_see(world):
    prop = _go_live(world, _property(world, "enquiry"))
    draft = _property(world, "enquiry", title="Draft")

    assert _report(APIClient(), prop).status_code in {
        HTTPStatus.UNAUTHORIZED,
        HTTPStatus.FORBIDDEN,
    }
    client = _guest()
    assert _report(client, prop, reason="NOPE").status_code == HTTPStatus.BAD_REQUEST
    assert _report(client, draft).status_code == HTTPStatus.NOT_FOUND
    assert not OperationsCase.objects.exists()
