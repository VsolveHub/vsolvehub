"""Scheduled jobs are assigned automatically only with the partner's own recorded agreement.

API 1.143.0. The agreement is a `PartnerConsent` receipt (purpose, version, time, hashed IP and
device), written only when the partner sends `scheduled_consent: true`. It is never pre-ticked,
never inferred from saved hours and never written by approval. Instant jobs, quotes, crew work
and project visits do not depend on it.
"""

from datetime import datetime, time
from http import HTTPStatus
from typing import Any
from zoneinfo import ZoneInfo

import pytest
from rest_framework.test import APIClient

from apps.carts.availability import AvailabilitySnapshot
from apps.identity.models import User
from apps.partners.dispatch import (
    SCHEDULED_CONSENT_PURPOSE,
    SCHEDULED_CONSENT_VERSION,
    accepts_scheduled,
    scheduled_consent_ids,
)
from apps.partners.exceptions import PartnerApplicationIncompleteError
from apps.partners.models import (
    PartnerApplication,
    PartnerAvailabilityRule,
    PartnerConsent,
    PartnerDocument,
    PartnerProfile,
)
from apps.partners.services.review import transition_partner_application
from apps.partners.services.schedule import record_scheduled_consent
from tests.helpers import force_role_client
from tests.partners.conftest import (
    PartnerSetup,
    application_payload,
    set_partner_schedule,
    upload_partner_document,
)

pytestmark = pytest.mark.django_db

DRAFT = "/api/v1/partner/application/"
SUBMIT = "/api/v1/partner/application/submit/"
ME = "/api/v1/partner/me/"
CONSENT_MESSAGE = "Agree to automatic scheduled jobs"


def _partner_client(setup: PartnerSetup) -> APIClient:
    """The approved Partner's own session, which "My profile" (`IsPartnerUser`) requires."""

    return force_role_client(user=setup.user, role_code="partner")


def _draft(setup: PartnerSetup, **extra: object) -> dict[str, Any]:
    response = setup.client.patch(DRAFT, {**application_payload(setup), **extra}, format="json")
    assert response.status_code == HTTPStatus.CREATED
    body: dict[str, Any] = response.json()
    return body


def _receipts(setup: PartnerSetup) -> Any:
    return PartnerConsent.objects.filter(
        partner__user=setup.user, purpose=SCHEDULED_CONSENT_PURPOSE
    )


def _approve(setup: PartnerSetup) -> PartnerApplication:
    app = PartnerApplication.objects.get(partner__user=setup.user)
    app.status = PartnerApplication.Status.APPROVED
    app.save(update_fields=("status",))
    return app


def _hours(partner: PartnerProfile, setup: PartnerSetup, weekday: int = 0) -> None:
    PartnerAvailabilityRule.objects.create(
        partner=partner,
        service_area=setup.service_area,
        weekday=weekday,
        starts_at=time(9),
        ends_at=time(18),
    )


def test_agreement_is_never_assumed_and_false_is_refused(partner_setup: PartnerSetup) -> None:
    body = _draft(partner_setup)
    assert body["scheduled_consent_at"] is None
    assert not _receipts(partner_setup).exists()

    refused = partner_setup.client.patch(
        DRAFT, {"expected_version": body["version"], "scheduled_consent": False}, format="json"
    )

    assert refused.status_code == HTTPStatus.BAD_REQUEST
    assert not _receipts(partner_setup).exists()


def test_agreeing_writes_one_receipt_with_version_time_and_hashed_provenance(
    partner_setup: PartnerSetup,
) -> None:
    body = _draft(partner_setup)

    agreed = partner_setup.client.patch(
        DRAFT,
        {
            "expected_version": body["version"],
            "scheduled_consent": True,
            "device_identifier": "partner-browser",
        },
        format="json",
    )

    assert agreed.status_code == HTTPStatus.OK
    assert agreed.json()["scheduled_consent_at"] is not None
    receipt = _receipts(partner_setup).get()
    assert receipt.document_version == SCHEDULED_CONSENT_VERSION
    assert receipt.withdrawn_at is None
    assert receipt.request_ip_hash
    assert receipt.device_hash
    assert receipt.device_hash != "partner-browser"
    first_time = receipt.accepted_at

    again = partner_setup.client.patch(
        DRAFT,
        {"expected_version": agreed.json()["version"], "scheduled_consent": True},
        format="json",
    )

    assert again.status_code == HTTPStatus.OK
    assert _receipts(partner_setup).count() == 1
    assert _receipts(partner_setup).get().accepted_at == first_time


def test_submission_and_approval_refuse_scheduled_work_without_the_agreement(
    partner_setup: PartnerSetup, operations_user: User
) -> None:
    body = _draft(partner_setup)
    upload = upload_partner_document(partner_setup.client, expected_version=body["version"])
    assert upload.status_code == HTTPStatus.CREATED
    assert set_partner_schedule(partner_setup, consent=False).status_code == HTTPStatus.OK
    app = PartnerApplication.objects.get(partner__user=partner_setup.user)

    refused = partner_setup.client.post(SUBMIT, {"expected_version": app.version}, format="json")

    assert refused.status_code == HTTPStatus.CONFLICT
    assert refused.json()["error"]["code"] == "partner_application_incomplete"
    assert CONSENT_MESSAGE in refused.json()["error"]["message"]

    # Approval holds the same line even if an application reached review some other way.
    app.status = PartnerApplication.Status.UNDER_REVIEW
    app.review_assigned_to = operations_user
    app.save(update_fields=("status", "review_assigned_to"))
    PartnerDocument.objects.filter(application=app).update(status=PartnerDocument.Status.APPROVED)
    with pytest.raises(PartnerApplicationIncompleteError, match=CONSENT_MESSAGE):
        transition_partner_application(
            reviewer=operations_user,
            application_id=app.id,
            expected_version=app.version,
            target_status=PartnerApplication.Status.APPROVED,
            reason="Approved",
        )
    app.refresh_from_db()
    assert app.status == PartnerApplication.Status.UNDER_REVIEW
    assert not _receipts(partner_setup).exists()


def test_reinstating_a_partner_approved_before_the_agreement_is_not_blocked(
    partner_setup: PartnerSetup, operations_user: User
) -> None:
    """A suspended partner cannot agree themselves, so reinstatement must not wait for it."""
    body = _draft(partner_setup)
    upload = upload_partner_document(partner_setup.client, expected_version=body["version"])
    assert upload.status_code == HTTPStatus.CREATED
    assert set_partner_schedule(partner_setup, consent=False).status_code == HTTPStatus.OK
    app = PartnerApplication.objects.get(partner__user=partner_setup.user)
    PartnerDocument.objects.filter(application=app).update(status=PartnerDocument.Status.APPROVED)
    app.status = PartnerApplication.Status.SUSPENDED
    app.save(update_fields=("status",))

    reinstated = transition_partner_application(
        reviewer=operations_user,
        application_id=app.id,
        expected_version=app.version,
        target_status=PartnerApplication.Status.APPROVED,
        reason="Resolved.",
    )

    assert reinstated.status == PartnerApplication.Status.APPROVED
    assert not _receipts(partner_setup).exists()
    # Back at work, but still no scheduled jobs until the partner agrees in Your hours.
    assert accepts_scheduled(app.partner) is False


def test_instant_only_application_needs_neither_hours_nor_the_agreement(
    partner_setup: PartnerSetup,
) -> None:
    body = _draft(partner_setup, instant_only=True)
    upload = upload_partner_document(partner_setup.client, expected_version=body["version"])
    assert upload.status_code == HTTPStatus.CREATED
    app = PartnerApplication.objects.get(partner__user=partner_setup.user)

    submitted = partner_setup.client.post(SUBMIT, {"expected_version": app.version}, format="json")

    assert submitted.status_code == HTTPStatus.OK
    assert not app.partner.availability_rules.exists()
    assert not _receipts(partner_setup).exists()


def test_switching_to_scheduled_needs_hours_then_the_agreement(
    partner_setup: PartnerSetup,
) -> None:
    _draft(partner_setup, instant_only=True)
    app = _approve(partner_setup)
    partner = app.partner

    no_hours = _partner_client(partner_setup).patch(
        ME, {"instant_only": False, "scheduled_consent": True}, format="json"
    )
    assert no_hours.status_code == HTTPStatus.CONFLICT
    partner.refresh_from_db()
    assert partner.instant_only
    # The refused request wrote nothing, the agreement included.
    assert not _receipts(partner_setup).exists()

    _hours(partner, partner_setup)
    no_agreement = _partner_client(partner_setup).patch(ME, {"instant_only": False}, format="json")
    assert no_agreement.status_code == HTTPStatus.CONFLICT
    assert CONSENT_MESSAGE in no_agreement.json()["error"]["message"]
    partner.refresh_from_db()
    assert partner.instant_only

    agreed = _partner_client(partner_setup).patch(
        ME,
        {"instant_only": False, "scheduled_consent": True, "device_identifier": "phone-1"},
        format="json",
    )
    assert agreed.status_code == HTTPStatus.OK
    assert agreed.json()["instant_only"] is False
    assert agreed.json()["scheduled_consent_at"] is not None
    receipt = _receipts(partner_setup).get()
    assert receipt.device_hash
    assert receipt.device_hash != "phone-1"
    partner.refresh_from_db()
    assert accepts_scheduled(partner)


def test_pause_resume_and_instant_only_keep_the_receipt_but_stop_scheduled_work(
    partner_setup: PartnerSetup,
) -> None:
    _draft(partner_setup)
    app = _approve(partner_setup)
    partner = app.partner
    _hours(partner, partner_setup)
    record_scheduled_consent(partner=partner, request_ip="203.0.113.5", device_identifier="d")
    assert accepts_scheduled(partner)

    paused = _partner_client(partner_setup).patch(ME, {"scheduled_paused": True}, format="json")
    assert paused.status_code == HTTPStatus.OK
    partner.refresh_from_db()
    assert not accepts_scheduled(partner)

    resumed = _partner_client(partner_setup).patch(ME, {"scheduled_paused": False}, format="json")
    assert resumed.status_code == HTTPStatus.OK
    partner.refresh_from_db()
    assert accepts_scheduled(partner)

    instant = _partner_client(partner_setup).patch(ME, {"instant_only": True}, format="json")
    assert instant.status_code == HTTPStatus.OK
    partner.refresh_from_db()
    assert not accepts_scheduled(partner)
    # Turning scheduled work off is not a withdrawal: the receipt still records the agreement.
    assert _receipts(partner_setup).filter(withdrawn_at__isnull=True).count() == 1

    back = _partner_client(partner_setup).patch(ME, {"instant_only": False}, format="json")
    assert back.status_code == HTTPStatus.OK
    partner.refresh_from_db()
    assert accepts_scheduled(partner)


def test_resuming_needs_the_current_agreement(partner_setup: PartnerSetup) -> None:
    """A partner approved before the agreement existed is asked once, not silently enrolled."""
    _draft(partner_setup)
    app = _approve(partner_setup)
    partner = app.partner
    _hours(partner, partner_setup)
    partner.scheduled_paused = True
    partner.save(update_fields=("scheduled_paused",))

    refused = _partner_client(partner_setup).patch(ME, {"scheduled_paused": False}, format="json")

    assert refused.status_code == HTTPStatus.CONFLICT
    partner.refresh_from_db()
    assert partner.scheduled_paused


def test_withdrawn_or_outdated_receipts_do_not_count_and_agreeing_again_reactivates(
    partner_setup: PartnerSetup,
) -> None:
    _draft(partner_setup)
    partner = PartnerProfile.objects.get(user=partner_setup.user)
    PartnerConsent.objects.create(
        partner=partner, purpose=SCHEDULED_CONSENT_PURPOSE, document_version="2020-01-01"
    )
    assert scheduled_consent_ids([partner.id]) == frozenset()

    receipt = record_scheduled_consent(partner=partner, request_ip="", device_identifier="")
    # No request, no provenance: blank, never a hash of nothing.
    assert receipt.request_ip_hash == ""
    assert receipt.device_hash == ""
    PartnerConsent.objects.filter(pk=receipt.pk).update(withdrawn_at=receipt.accepted_at)
    assert scheduled_consent_ids([partner.id]) == frozenset()

    again = record_scheduled_consent(
        partner=partner, request_ip="203.0.113.5", device_identifier=""
    )
    assert again.pk == receipt.pk
    assert again.withdrawn_at is None
    assert again.request_ip_hash
    assert scheduled_consent_ids([partner.id]) == frozenset({partner.id})


def test_slot_grid_needs_the_agreement_but_project_visits_do_not(
    partner_setup: PartnerSetup,
) -> None:
    _draft(partner_setup)
    partner = PartnerProfile.objects.get(user=partner_setup.user)
    area = partner_setup.service_area
    start = datetime(2027, 1, 4, 10, tzinfo=ZoneInfo(area.timezone))
    rule = PartnerAvailabilityRule(
        partner=partner,
        service_area=area,
        weekday=start.weekday(),
        starts_at=time(9),
        ends_at=time(18),
    )

    def snapshot(*, project_visit: bool, consented: frozenset[Any]) -> AvailabilitySnapshot:
        return AvailabilitySnapshot(
            area=area,
            partner_ids=(partner.id,),
            destination=None,
            _partners={partner.id: partner},
            _rules={partner.id: (rule,)},
            _exceptions={},
            _reserved={},
            project_visit=project_visit,
            scheduled_consented=consented,
        )

    agreed = frozenset({partner.id})
    assert (
        snapshot(project_visit=False, consented=frozenset()).capacity(
            starts_at=start, duration_minutes=60
        )
        == 0
    )
    assert (
        snapshot(project_visit=False, consented=agreed).capacity(
            starts_at=start, duration_minutes=60
        )
        == 1
    )
    assert (
        snapshot(project_visit=True, consented=frozenset()).capacity(
            starts_at=start, duration_minutes=60
        )
        == 1
    )

    partner.instant_only = True
    assert (
        snapshot(project_visit=False, consented=agreed).capacity(
            starts_at=start, duration_minutes=60
        )
        == 0
    )
    partner.instant_only = False
    partner.scheduled_paused = True
    assert (
        snapshot(project_visit=False, consented=agreed).capacity(
            starts_at=start, duration_minutes=60
        )
        == 0
    )
