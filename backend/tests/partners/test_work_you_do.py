"""One application, one review: team and project work picked on "Work you do" (contract 1.138.0).

Before this, team work (A3) and visit-then-quote work (A5) were a second request on a second
screen that never reached Operations. Now the picks are saved with the application, sent for
review with it, and added later through "Add work" straight into review.
"""

from http import HTTPStatus
from typing import Any, cast

import pytest
from rest_framework.test import APIClient

from apps.catalog.models import M2VariantConfiguration, Service, ServiceVariant, Subcategory
from apps.identity.models import User
from apps.partners.models import PartnerApplication, PartnerCapability
from tests.helpers import force_role_client

from .conftest import (
    PartnerSetup,
    application_payload,
    set_partner_schedule,
    upload_partner_document,
)

pytestmark = pytest.mark.django_db

CREW = 12
PROJECT_PAISE = 50_000_000
APPLICATION_URL = "/api/v1/partner/application/"
SUBMIT_URL = "/api/v1/partner/application/submit/"
WORK_URL = "/api/v1/partner/work-requests/"
OPS_URL = "/api/v1/operations/capability-requests/"
CREW_QUESTION = {
    "code": "crew_capacity",
    "kind": "INTEGER",
    "label": "How many workers can you field in a day?",
    "minimum": 1,
    "required": True,
}


def _work_variant(
    setup: PartnerSetup,
    *,
    slug: str,
    name: str,
    archetype: str,
    group: str = "Construction labour",
    questions: list[dict[str, object]] | None = None,
) -> ServiceVariant:
    category = setup.variant.service.subcategory.category
    subcategory, _ = Subcategory.objects.get_or_create(
        category=category,
        slug=group.lower().replace(" ", "-"),
        defaults={"name": group, "image_url": f"https://media.test/{slug}.jpg"},
    )
    service = Service.objects.create(
        subcategory=subcategory,
        slug=slug,
        name=name,
        short_description=name,
        status=Service.Status.ACTIVE,
    )
    variant = ServiceVariant.objects.create(
        service=service,
        code="standard",
        name="Standard",
        pricing_strategy=ServiceVariant.PricingStrategy.DURATION,
        booking_archetype=archetype,
        tax_category_code="services-standard",
    )
    M2VariantConfiguration.objects.create(
        variant=variant,
        version=1,
        status=M2VariantConfiguration.Status.ACTIVE,
        question_schema={"questions": []},
        registration_question_schema={"questions": questions or []},
    )
    return variant


def _mason(setup: PartnerSetup) -> ServiceVariant:
    return _work_variant(
        setup,
        slug="mason",
        name="Mason",
        archetype=ServiceVariant.BookingArchetype.A3_TIME_BLOCK,
        questions=[CREW_QUESTION],
    )


def _interiors(setup: PartnerSetup) -> ServiceVariant:
    return _work_variant(
        setup,
        slug="interior-fit-out",
        name="Interior fit-out",
        archetype=ServiceVariant.BookingArchetype.A5_CUSTOM_PROJECT,
        group="Interior fit-outs",
    )


def _draft(setup: PartnerSetup, **overrides: object) -> dict[str, Any]:
    response = setup.client.patch(
        APPLICATION_URL, {**application_payload(setup), **overrides}, format="json"
    )
    assert response.status_code in (HTTPStatus.CREATED, HTTPStatus.OK), response.json()
    return cast(dict[str, Any], response.json())


def _ready_to_send(setup: PartnerSetup, version: int) -> int:
    upload = upload_partner_document(setup.client, expected_version=version)
    assert upload.status_code == HTTPStatus.CREATED
    set_partner_schedule(setup)
    return PartnerApplication.objects.get(partner__user=setup.user).version


def _partner_client(setup: PartnerSetup) -> APIClient:
    """A client signed in as the Partner: `IsPartnerUser` reads the session's active role."""
    return force_role_client(user=setup.user, role_code="partner")


def _approve(setup: PartnerSetup) -> None:
    PartnerApplication.objects.filter(partner__user=setup.user).update(
        status=PartnerApplication.Status.APPROVED
    )


# ---------------------------------------------------------------------------
# The catalogue behind "Work you do"
# ---------------------------------------------------------------------------


def test_the_catalogue_lists_every_kind_of_work_with_its_group(partner_setup: PartnerSetup) -> None:
    mason = _mason(partner_setup)
    _interiors(partner_setup)

    payload = APIClient().get("/api/v1/partner/work-catalog/").json()
    services = {
        service["slug"]: service for category in payload for service in category["services"]
    }

    assert services["mason"]["group"]["name"] == "Construction labour"
    assert services["mason"]["group"]["image_url"] == "https://media.test/mason.jpg"
    [variant] = services["mason"]["variants"]
    assert variant["id"] == str(mason.id)
    assert variant["work_kind"] == "TEAM_WORK"
    assert variant["asks"] == ["max_crew_size"]
    # The crew-size ask answers "How many workers can you field", so it is not asked twice.
    assert variant["registration_questions"] == []
    assert variant["requires_insurance"] is True
    [project] = services["interior-fit-out"]["variants"]
    assert project["work_kind"] == "VISIT_AND_QUOTE"
    assert project["asks"] == ["max_project_value_paise"]


# ---------------------------------------------------------------------------
# Saved with the application
# ---------------------------------------------------------------------------


def test_a_draft_keeps_team_work_picks_and_withdraws_one_taken_off(
    partner_setup: PartnerSetup,
) -> None:
    mason = _mason(partner_setup)
    interiors = _interiors(partner_setup)

    # Picked on "Work you do" before the details step: no details yet, and that is allowed.
    body = _draft(
        partner_setup,
        work_requests=[{"variant_id": str(mason.id)}, {"variant_id": str(interiors.id)}],
    )
    assert {row["service_name"]: row["status"] for row in body["work_requests"]} == {
        "Mason": "REQUESTED",
        "Interior fit-out": "REQUESTED",
    }

    body = _draft(
        partner_setup,
        expected_version=body["version"],
        work_requests=[{"variant_id": str(mason.id), "max_crew_size": CREW}],
    )

    assert [row["service_name"] for row in body["work_requests"]] == ["Mason"]
    capability = PartnerCapability.objects.get(variant=mason)
    assert capability.max_crew_size == CREW
    assert capability.registration_answers == {"crew_capacity": CREW}
    assert PartnerCapability.objects.get(variant=interiors).status == "WITHDRAWN"


def test_a_fixed_price_variant_is_not_a_work_request(partner_setup: PartnerSetup) -> None:
    response = partner_setup.client.patch(
        APPLICATION_URL,
        {
            **application_payload(partner_setup),
            "work_requests": [{"variant_id": str(partner_setup.variant.id)}],
        },
        format="json",
    )

    assert response.status_code == HTTPStatus.BAD_REQUEST
    assert response.json()["error"]["code"] == "m2_lifecycle_not_supported"


# ---------------------------------------------------------------------------
# One send, one review
# ---------------------------------------------------------------------------


def test_sending_the_application_sends_its_team_work_for_review(
    partner_setup: PartnerSetup,
) -> None:
    mason = _mason(partner_setup)
    body = _draft(
        partner_setup, work_requests=[{"variant_id": str(mason.id), "max_crew_size": CREW}]
    )
    version = _ready_to_send(partner_setup, body["version"])

    response = partner_setup.client.post(SUBMIT_URL, {"expected_version": version}, format="json")

    assert response.status_code == HTTPStatus.OK
    assert response.json()["status"] == "SUBMITTED"
    assert [row["status"] for row in response.json()["work_requests"]] == ["UNDER_REVIEW"]


def test_work_is_sent_without_details(partner_setup: PartnerSetup) -> None:
    """The details step was dropped (12 December 2026): picking the work is enough to send it."""
    mason = _mason(partner_setup)
    body = _draft(partner_setup, work_requests=[{"variant_id": str(mason.id)}])
    version = _ready_to_send(partner_setup, body["version"])

    response = partner_setup.client.post(SUBMIT_URL, {"expected_version": version}, format="json")

    assert response.status_code == HTTPStatus.OK, response.json()
    [row] = response.json()["work_requests"]
    assert row["status"] == "UNDER_REVIEW"
    assert row["max_crew_size"] is None


def test_a_crew_lead_can_send_an_application_with_no_fixed_price_work(
    partner_setup: PartnerSetup,
) -> None:
    mason = _mason(partner_setup)
    body = _draft(
        partner_setup,
        skill_codes=[],
        service_variant_ids=[],
        work_requests=[{"variant_id": str(mason.id), "max_crew_size": CREW}],
    )
    version = _ready_to_send(partner_setup, body["version"])

    response = partner_setup.client.post(SUBMIT_URL, {"expected_version": version}, format="json")

    assert response.status_code == HTTPStatus.OK, response.json()
    assert response.json()["service_variant_ids"] == []


def test_an_application_with_no_work_at_all_is_refused(partner_setup: PartnerSetup) -> None:
    body = _draft(partner_setup, skill_codes=[], service_variant_ids=[])
    version = _ready_to_send(partner_setup, body["version"])

    response = partner_setup.client.post(SUBMIT_URL, {"expected_version": version}, format="json")

    assert response.status_code == HTTPStatus.CONFLICT
    assert response.json()["error"]["code"] == "partner_application_incomplete"


# ---------------------------------------------------------------------------
# Add work, after the application
# ---------------------------------------------------------------------------


def test_add_work_goes_straight_into_review_and_is_idempotent(
    partner_setup: PartnerSetup,
) -> None:
    _draft(partner_setup)
    _approve(partner_setup)
    interiors = _interiors(partner_setup)
    request = {
        "requests": [
            {"variant_id": str(interiors.id), "max_project_value_paise": PROJECT_PAISE},
        ]
    }

    first = _partner_client(partner_setup).post(WORK_URL, request, format="json")
    second = _partner_client(partner_setup).post(WORK_URL, request, format="json")

    assert first.status_code == HTTPStatus.OK, first.json()
    assert [row["status"] for row in first.json()["work_requests"]] == ["UNDER_REVIEW"]
    assert second.json() == first.json()
    assert PartnerCapability.objects.filter(variant=interiors).count() == 1


def test_add_work_before_the_application_is_sent_is_refused(partner_setup: PartnerSetup) -> None:
    _draft(partner_setup)
    mason = _mason(partner_setup)

    response = _partner_client(partner_setup).post(
        WORK_URL,
        {"requests": [{"variant_id": str(mason.id), "max_crew_size": CREW}]},
        format="json",
    )

    assert response.status_code == HTTPStatus.CONFLICT
    assert response.json()["error"]["code"] == "partner_transition_not_allowed"


def test_add_work_without_details_goes_into_review(partner_setup: PartnerSetup) -> None:
    _draft(partner_setup)
    _approve(partner_setup)
    mason = _mason(partner_setup)

    response = _partner_client(partner_setup).post(
        WORK_URL, {"requests": [{"variant_id": str(mason.id)}]}, format="json"
    )

    assert response.status_code == HTTPStatus.OK, response.json()
    assert PartnerCapability.objects.get(variant=mason).status == "UNDER_REVIEW"


def test_an_answer_of_the_wrong_kind_is_still_refused(partner_setup: PartnerSetup) -> None:
    _draft(partner_setup)
    _approve(partner_setup)
    mason = _mason(partner_setup)

    response = _partner_client(partner_setup).post(
        WORK_URL,
        {
            "requests": [
                {"variant_id": str(mason.id), "registration_answers": {"crew_capacity": "many"}}
            ]
        },
        format="json",
    )

    assert response.status_code == HTTPStatus.BAD_REQUEST
    assert response.json()["error"]["code"] == "m2_business_type_invalid"


def test_a_fix_sends_a_sent_back_request_into_review_again(partner_setup: PartnerSetup) -> None:
    _draft(partner_setup)
    _approve(partner_setup)
    mason = _mason(partner_setup)
    _partner_client(partner_setup).post(
        WORK_URL,
        {"requests": [{"variant_id": str(mason.id), "max_crew_size": CREW}]},
        format="json",
    )
    PartnerCapability.objects.filter(variant=mason).update(
        status="CHANGES_REQUIRED", review_notes="Tell us your real crew size"
    )

    response = _partner_client(partner_setup).post(
        WORK_URL,
        {"requests": [{"variant_id": str(mason.id), "max_crew_size": 8}]},
        format="json",
    )

    [row] = response.json()["work_requests"]
    assert row["status"] == "UNDER_REVIEW"
    assert row["max_crew_size"] == 8
    assert row["review_notes"] == ""


# ---------------------------------------------------------------------------
# Operations
# ---------------------------------------------------------------------------


def test_operations_reads_team_and_project_requests_for_one_partner(
    partner_setup: PartnerSetup,
    operations_user: User,
) -> None:
    _draft(partner_setup)
    _approve(partner_setup)
    mason = _mason(partner_setup)
    interiors = _interiors(partner_setup)
    _partner_client(partner_setup).post(
        WORK_URL,
        {
            "requests": [
                {"variant_id": str(mason.id), "max_crew_size": CREW},
                {"variant_id": str(interiors.id), "max_project_value_paise": PROJECT_PAISE},
            ]
        },
        format="json",
    )
    partner_id = PartnerApplication.objects.get(partner__user=partner_setup.user).partner_id
    client = force_role_client(user=operations_user, role_code="operations")

    response = client.get(
        OPS_URL,
        {
            "status": "UNDER_REVIEW",
            "archetype": ["A3_TIME_BLOCK", "A5_CUSTOM_PROJECT"],
            "partner_id": str(partner_id),
        },
    )

    assert response.status_code == HTTPStatus.OK
    rows = {row["service_name"]: row for row in response.json()["results"]}
    assert set(rows) == {"Mason", "Interior fit-out"}
    assert rows["Mason"]["group_name"] == "Construction labour"
    assert rows["Interior fit-out"]["max_project_value_paise"] == PROJECT_PAISE
    assert rows["Mason"]["application_status"] == "APPROVED"

    only_team = client.get(OPS_URL, {"status": "UNDER_REVIEW", "archetype": "A3_TIME_BLOCK"})
    assert [row["service_name"] for row in only_team.json()["results"]] == ["Mason"]
