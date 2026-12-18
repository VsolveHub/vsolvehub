from datetime import date, datetime, time, timedelta
from http import HTTPStatus
from zoneinfo import ZoneInfo

import pytest
from django.utils import timezone

from apps.carts.availability import load_snapshot
from apps.identity.models import User
from apps.locations.models import ServiceArea
from apps.partners.exceptions import PartnerApplicationIncompleteError
from apps.partners.models import (
    PartnerApplication,
    PartnerAvailabilityException,
    PartnerAvailabilityRule,
    PartnerDocument,
    PartnerScheduleChangeAudit,
    PartnerServiceArea,
)
from apps.partners.schedule_windows import schedule_covers
from apps.partners.services.review import (
    _seed_default_availability_if_missing,
    transition_partner_application,
)
from tests.helpers import force_role_client, grant_scheduled_consent
from tests.partners.conftest import PartnerSetup, application_payload

pytestmark = pytest.mark.django_db

WEEKLY_RULE_COUNT = 2


def _create_application(setup: PartnerSetup) -> None:
    response = setup.client.patch(
        "/api/v1/partner/application/",
        application_payload(setup),
        format="json",
    )
    assert response.status_code == HTTPStatus.CREATED


def test_partner_replaces_and_reads_weekly_schedule(partner_setup: PartnerSetup) -> None:
    _create_application(partner_setup)
    payload = {
        "rules": [
            {
                "service_area_id": str(partner_setup.service_area.id),
                "weekday": 0,
                "starts_at": "09:00",
                "ends_at": "13:00",
                "ends_next_day": False,
            },
            {
                "service_area_id": str(partner_setup.service_area.id),
                "weekday": 0,
                "starts_at": "14:00",
                "ends_at": "18:00",
                "ends_next_day": False,
            },
        ],
        "exceptions": [
            {
                "service_area_id": str(partner_setup.service_area.id),
                "date": "2026-08-15",
                "is_available": False,
                "reason": "Public holiday",
            },
        ],
    }
    updated = partner_setup.client.put(
        "/api/v1/partner/availability/",
        payload,
        format="json",
    )
    fetched = partner_setup.client.get("/api/v1/partner/availability/")

    assert updated.status_code == HTTPStatus.OK
    assert fetched.status_code == HTTPStatus.OK
    assert len(fetched.json()["rules"]) == WEEKLY_RULE_COUNT
    assert fetched.json()["exceptions"][0]["date"] == str(date(2026, 8, 15))
    assert PartnerAvailabilityRule.objects.count() == WEEKLY_RULE_COUNT
    assert PartnerAvailabilityException.objects.count() == 1


def test_overlapping_and_unapproved_area_schedules_are_rejected(
    partner_setup: PartnerSetup,
) -> None:
    _create_application(partner_setup)
    overlapping = partner_setup.client.put(
        "/api/v1/partner/availability/",
        {
            "rules": [
                {
                    "service_area_id": str(partner_setup.service_area.id),
                    "weekday": 0,
                    "starts_at": "09:00",
                    "ends_at": "13:00",
                },
                {
                    "service_area_id": str(partner_setup.service_area.id),
                    "weekday": 0,
                    "starts_at": "12:00",
                    "ends_at": "18:00",
                },
            ],
            "exceptions": [],
        },
        format="json",
    )
    other_area = ServiceArea.objects.create(slug="east-hyderabad", name="East Hyderabad")
    wrong_area = partner_setup.client.put(
        "/api/v1/partner/availability/",
        {
            "rules": [
                {
                    "service_area_id": str(other_area.id),
                    "weekday": 1,
                    "starts_at": "09:00",
                    "ends_at": "18:00",
                },
            ],
            "exceptions": [],
        },
        format="json",
    )

    assert overlapping.status_code == HTTPStatus.BAD_REQUEST
    assert overlapping.json()["error"]["code"] == "partner_schedule_invalid"
    assert wrong_area.status_code == HTTPStatus.BAD_REQUEST
    assert PartnerAvailabilityRule.objects.count() == 0


def test_overnight_window_must_be_explicit(partner_setup: PartnerSetup) -> None:
    _create_application(partner_setup)
    response = partner_setup.client.put(
        "/api/v1/partner/availability/",
        {
            "rules": [
                {
                    "service_area_id": str(partner_setup.service_area.id),
                    "weekday": 5,
                    "starts_at": "22:00",
                    "ends_at": "02:00",
                    "ends_next_day": False,
                },
            ],
            "exceptions": [],
        },
        format="json",
    )

    assert response.status_code == HTTPStatus.BAD_REQUEST


def test_operations_schedule_change_requires_partner_consent_and_is_audited(
    partner_setup: PartnerSetup,
    operations_user: User,
) -> None:
    _create_application(partner_setup)
    application = PartnerApplication.objects.get(partner__user=partner_setup.user)
    client = force_role_client(user=operations_user, role_code="operations")
    payload = {
        "consent_purpose": "partner_terms",
        "consent_document_version": "2026-07",
        "rules": [
            {
                "service_area_id": str(partner_setup.service_area.id),
                "weekday": 0,
                "starts_at": "09:00",
                "ends_at": "17:00",
            },
        ],
        "exceptions": [],
    }

    response = client.put(
        f"/api/v1/operations/partners/{application.partner_id}/availability/",
        payload,
        format="json",
    )

    assert response.status_code == HTTPStatus.OK
    assert response.json()["rules"][0]["starts_at"] == "09:00:00"
    audit = PartnerScheduleChangeAudit.objects.get(partner_id=application.partner_id)
    assert audit.actor == operations_user
    assert audit.consent.purpose == "partner_terms"
    assert audit.previous_schedule == {"rules": [], "exceptions": []}

    payload["consent_document_version"] = "not-accepted"
    denied = client.put(
        f"/api/v1/operations/partners/{application.partner_id}/availability/",
        payload,
        format="json",
    )
    assert denied.status_code == HTTPStatus.BAD_REQUEST


def _approve_required_document(app: PartnerApplication) -> PartnerDocument:
    return PartnerDocument.objects.create(
        application=app,
        kind=PartnerDocument.Kind.GOVERNMENT_ID,
        version=1,
        status=PartnerDocument.Status.APPROVED,
        object_key=f"partners/{app.partner_id}/gov_id/doc.jpg",
        content_type="image/jpeg",
        size_bytes=1024,
        sha256="a" * 64,
    )


def test_approval_does_not_overwrite_existing_custom_availability(
    partner_setup: PartnerSetup, operations_user: User
) -> None:
    _create_application(partner_setup)
    app = PartnerApplication.objects.get(partner__user=partner_setup.user)
    _approve_required_document(app)
    # Partner configures custom availability: Monday 10:00 to 14:00
    PartnerAvailabilityRule.objects.create(
        partner=app.partner,
        service_area=partner_setup.service_area,
        weekday=0,
        starts_at=time(10, 0),
        ends_at=time(14, 0),
        ends_next_day=False,
        is_active=True,
    )
    assert PartnerAvailabilityRule.objects.filter(partner=app.partner, is_active=True).count() == 1
    grant_scheduled_consent(app.partner)

    # Transition to APPROVED
    app.status = PartnerApplication.Status.UNDER_REVIEW
    app.review_assigned_to = operations_user
    app.save(update_fields=("status", "review_assigned_to"))

    transition_partner_application(
        reviewer=operations_user,
        application_id=app.id,
        expected_version=app.version,
        target_status=PartnerApplication.Status.APPROVED,
        reason="Verification approved",
    )

    # Custom availability was NOT overwritten or seeded with default 7 rules
    rules = PartnerAvailabilityRule.objects.filter(partner=app.partner, is_active=True)
    assert rules.count() == 1
    assert rules.first().starts_at == time(10, 0)
    assert rules.first().ends_at == time(14, 0)


def test_approval_is_refused_when_a_service_area_has_no_hours(
    partner_setup: PartnerSetup, operations_user: User
) -> None:
    """Approval uses the hours the Partner set. It never fills in hours on their behalf."""
    _create_application(partner_setup)
    app = PartnerApplication.objects.get(partner__user=partner_setup.user)
    _approve_required_document(app)
    second_area = ServiceArea.objects.create(slug="east-hyderabad", name="East Hyderabad")
    PartnerServiceArea.objects.create(partner=app.partner, service_area=second_area, is_active=True)
    PartnerAvailabilityRule.objects.create(
        partner=app.partner,
        service_area=partner_setup.service_area,
        weekday=1,
        starts_at=time(11, 0),
        ends_at=time(16, 0),
        ends_next_day=False,
        is_active=True,
    )
    app.status = PartnerApplication.Status.UNDER_REVIEW
    app.review_assigned_to = operations_user
    app.save(update_fields=("status", "review_assigned_to"))

    with pytest.raises(PartnerApplicationIncompleteError):
        transition_partner_application(
            reviewer=operations_user,
            application_id=app.id,
            expected_version=app.version,
            target_status=PartnerApplication.Status.APPROVED,
            reason="",
        )

    app.refresh_from_db()
    assert app.status == PartnerApplication.Status.UNDER_REVIEW
    assert not PartnerAvailabilityRule.objects.filter(
        partner=app.partner, service_area=second_area
    ).exists()


def test_backfill_seeding_is_idempotent(partner_setup: PartnerSetup) -> None:
    """The ops backfill command's helper adds a default week once and never duplicates it."""
    _create_application(partner_setup)
    app = PartnerApplication.objects.get(partner__user=partner_setup.user)

    seeded = _seed_default_availability_if_missing(partner=app.partner)
    assert len(seeded) == 7
    seeded_again = _seed_default_availability_if_missing(partner=app.partner)
    assert len(seeded_again) == 0
    assert PartnerAvailabilityRule.objects.filter(partner=app.partner, is_active=True).count() == 7


def test_requesting_changes_creates_no_hours(
    partner_setup: PartnerSetup, operations_user: User
) -> None:
    _create_application(partner_setup)
    app = PartnerApplication.objects.get(partner__user=partner_setup.user)
    app.status = PartnerApplication.Status.UNDER_REVIEW
    app.review_assigned_to = operations_user
    app.save(update_fields=("status", "review_assigned_to"))

    transition_partner_application(
        reviewer=operations_user,
        application_id=app.id,
        expected_version=app.version,
        target_status=PartnerApplication.Status.CHANGES_REQUIRED,
        reason="Missing documents",
    )
    assert PartnerAvailabilityRule.objects.filter(partner=app.partner).count() == 0


def test_booking_engine_returns_capacity_for_approved_partner_with_valid_rules(
    partner_setup: PartnerSetup,
) -> None:
    _create_application(partner_setup)
    app = PartnerApplication.objects.get(partner__user=partner_setup.user)
    app.status = PartnerApplication.Status.APPROVED
    app.save(update_fields=("status",))

    # Add Mon-Sun rules
    for weekday in range(7):
        PartnerAvailabilityRule.objects.create(
            partner=app.partner,
            service_area=partner_setup.service_area,
            weekday=weekday,
            starts_at=time(9, 0),
            ends_at=time(19, 0),
            is_active=True,
        )

    zone = ZoneInfo(partner_setup.service_area.timezone or "Asia/Kolkata")
    now_local = timezone.now().astimezone(zone)
    target_start = (now_local + timedelta(days=1)).replace(
        hour=10, minute=0, second=0, microsecond=0
    )

    def capacity() -> int:
        snapshot = load_snapshot(
            variant_ids=(partner_setup.variant.id,),
            area=partner_setup.service_area,
            horizon_start=target_start - timedelta(days=1),
            horizon_end=target_start + timedelta(days=2),
        )
        return snapshot.capacity(starts_at=target_start, duration_minutes=60)

    # Hours alone are not an agreement to be booked into them.
    assert capacity() == 0
    grant_scheduled_consent(app.partner)
    assert capacity() == 1


def test_booking_engine_returns_no_capacity_for_approved_partner_with_zero_active_rules(
    partner_setup: PartnerSetup,
) -> None:
    _create_application(partner_setup)
    app = PartnerApplication.objects.get(partner__user=partner_setup.user)
    app.status = PartnerApplication.Status.APPROVED
    app.save(update_fields=("status",))

    # Zero active availability rules
    assert PartnerAvailabilityRule.objects.filter(partner=app.partner, is_active=True).count() == 0

    zone = ZoneInfo(partner_setup.service_area.timezone or "Asia/Kolkata")
    now_local = timezone.now().astimezone(zone)
    target_start = (now_local + timedelta(days=1)).replace(
        hour=10, minute=0, second=0, microsecond=0
    )

    snapshot = load_snapshot(
        variant_ids=(partner_setup.variant.id,),
        area=partner_setup.service_area,
        horizon_start=target_start - timedelta(days=1),
        horizon_end=target_start + timedelta(days=2),
    )
    assert snapshot.capacity(starts_at=target_start, duration_minutes=60) == 0


def test_operations_reads_current_hours_with_the_areas_and_consents_to_change_them(
    partner_setup: PartnerSetup,
    operations_user: User,
) -> None:
    """Regression: Operations could only overwrite a schedule blind, typing area and consent ids."""
    _create_application(partner_setup)
    application = PartnerApplication.objects.get(partner__user=partner_setup.user)
    client = force_role_client(user=operations_user, role_code="operations")
    url = f"/api/v1/operations/partners/{application.partner_id}/availability/"
    client.put(
        url,
        {
            "consent_purpose": "partner_terms",
            "consent_document_version": "2026-07",
            "rules": [
                {
                    "service_area_id": str(partner_setup.service_area.id),
                    "weekday": 2,
                    "starts_at": "10:00",
                    "ends_at": "18:00",
                },
            ],
            "exceptions": [],
        },
        format="json",
    )

    body = client.get(url).json()

    assert [(rule["weekday"], rule["starts_at"]) for rule in body["rules"]] == [(2, "10:00:00")]
    assert {area["id"] for area in body["service_areas"]} == {str(partner_setup.service_area.id)}
    assert {(consent["purpose"], consent["document_version"]) for consent in body["consents"]} >= {
        ("partner_terms", "2026-07")
    }


def test_a_customer_cannot_read_a_partners_hours(partner_setup: PartnerSetup) -> None:
    _create_application(partner_setup)
    application = PartnerApplication.objects.get(partner__user=partner_setup.user)

    response = partner_setup.client.get(
        f"/api/v1/operations/partners/{application.partner_id}/availability/"
    )

    assert response.status_code == HTTPStatus.FORBIDDEN


@pytest.mark.parametrize("weekday", [0, 6])
def test_night_shift_covers_after_midnight_and_respects_day_off(weekday: int) -> None:

    area = ServiceArea(timezone="Asia/Kolkata")
    # 7 December 2026 is Monday; Sunday exercises the week boundary too.
    anchor = date(2026, 12, 7) + timedelta(days=weekday)
    rule = PartnerAvailabilityRule(
        weekday=weekday,
        starts_at=time(22),
        ends_at=time(6),
        ends_next_day=True,
    )
    start = datetime.combine(anchor + timedelta(days=1), time(2), ZoneInfo(area.timezone))
    assert schedule_covers(
        area=area, rules=[rule], exceptions=[], starts_at=start, duration_minutes=60
    )
    assert not schedule_covers(
        area=area,
        rules=[rule],
        exceptions=[],
        starts_at=start.replace(hour=5, minute=30),
        duration_minutes=60,
    )
    leave = PartnerAvailabilityException(date=start.date(), is_available=False)
    assert not schedule_covers(
        area=area, rules=[rule], exceptions=[leave], starts_at=start, duration_minutes=60
    )


def test_overnight_work_cannot_cross_into_next_days_leave() -> None:
    area = ServiceArea(timezone="Asia/Kolkata")
    start = datetime(2026, 12, 7, 23, tzinfo=ZoneInfo(area.timezone))
    night = PartnerAvailabilityRule(
        weekday=0, starts_at=time(22), ends_at=time(6), ends_next_day=True
    )
    leave = PartnerAvailabilityException(date=date(2026, 12, 8), is_available=False)
    assert not schedule_covers(
        area=area, rules=[night], exceptions=[leave], starts_at=start, duration_minutes=120
    )
    assert schedule_covers(
        area=area, rules=[night], exceptions=[leave], starts_at=start, duration_minutes=60
    )


def test_next_days_exception_replaces_overnight_tail_and_adjacent_windows_join() -> None:
    area = ServiceArea(timezone="Asia/Kolkata")
    start = datetime(2026, 12, 7, 23, tzinfo=ZoneInfo(area.timezone))
    night = PartnerAvailabilityRule(
        weekday=0, starts_at=time(22), ends_at=time(6), ends_next_day=True
    )
    exception = PartnerAvailabilityException(
        date=date(2026, 12, 8), is_available=True, starts_at=time(1), ends_at=time(8)
    )
    assert not schedule_covers(
        area=area, rules=[night], exceptions=[exception], starts_at=start, duration_minutes=180
    )
    exception.starts_at = time(0)
    assert schedule_covers(
        area=area, rules=[night], exceptions=[exception], starts_at=start, duration_minutes=180
    )


@pytest.mark.parametrize("as_exception", [False, True])
def test_equal_clock_times_are_validation_errors_not_database_errors(
    partner_setup: PartnerSetup, as_exception: bool
) -> None:
    _create_application(partner_setup)
    window = {
        "service_area_id": str(partner_setup.service_area.id),
        "starts_at": "09:00",
        "ends_at": "09:00",
        "ends_next_day": True,
    }
    payload = {"rules": [], "exceptions": []}
    if as_exception:
        payload["exceptions"] = [{**window, "date": "2026-12-10", "is_available": True}]
    else:
        payload["rules"] = [{**window, "weekday": 0}]
    result = partner_setup.client.put("/api/v1/partner/availability/", payload, format="json")
    assert result.status_code == HTTPStatus.BAD_REQUEST
    assert not PartnerAvailabilityRule.objects.exists()


def test_band_and_work_base_are_atomic_and_preserve_legacy_years(
    partner_setup: PartnerSetup,
) -> None:
    payload = application_payload(partner_setup)
    years = payload.pop("experience_years")
    base = {"base_latitude": "17.401234", "base_longitude": "78.331234", "travel_radius_km": 5}
    payload.update(experience_band="NEW", work_base=base)
    url = "/api/v1/partner/application/"
    response = partner_setup.client.patch(url, payload, format="json")
    assert response.status_code == HTTPStatus.CREATED
    body = response.json()
    assert body["experience_band"] == "NEW"
    assert body["experience_years"] is None
    assert body["working_hours_required"]
    assert all(body[key] == value for key, value in base.items())
    for bad in (
        {"travel_radius_km": 5},
        {**base, "travel_radius_km": 8},
        {**base, "base_latitude": "91"},
    ):
        failed = partner_setup.client.patch(
            url, {"expected_version": body["version"], "work_base": bad}, format="json"
        )
        assert failed.status_code == HTTPStatus.BAD_REQUEST
    exact = partner_setup.client.patch(
        url, {"expected_version": body["version"], "experience_years": 6}, format="json"
    )
    assert exact.status_code == HTTPStatus.OK
    assert exact.json()["experience_band"] == ""
    assert exact.json()["experience_years"] == years
    assert exact.json()["base_latitude"] == base["base_latitude"]


def test_instant_only_approval_does_not_seed_hours(
    partner_setup: PartnerSetup, operations_user: User
) -> None:
    response = partner_setup.client.patch(
        "/api/v1/partner/application/",
        {**application_payload(partner_setup), "instant_only": True},
        format="json",
    )
    assert response.status_code == HTTPStatus.CREATED
    assert not response.json()["working_hours_required"]
    app = PartnerApplication.objects.get(partner__user=partner_setup.user)
    _approve_required_document(app)
    app.status = PartnerApplication.Status.UNDER_REVIEW
    app.review_assigned_to = operations_user
    app.save()
    transition_partner_application(
        reviewer=operations_user,
        application_id=app.id,
        expected_version=app.version,
        target_status=PartnerApplication.Status.APPROVED,
        reason="Approved",
    )
    assert not app.partner.availability_rules.exists()
    refused = force_role_client(user=partner_setup.user, role_code="partner").patch(
        "/api/v1/partner/me/", {"instant_only": False}, format="json"
    )
    assert refused.status_code == HTTPStatus.CONFLICT
    app.partner.refresh_from_db()
    assert app.partner.instant_only


def test_range_leave_is_idempotent_across_areas_and_preserves_hours(
    partner_setup: PartnerSetup,
) -> None:
    _create_application(partner_setup)
    app = PartnerApplication.objects.get(partner__user=partner_setup.user)
    app.status = PartnerApplication.Status.APPROVED
    app.save()
    other = ServiceArea.objects.create(slug="second", name="Second")
    PartnerServiceArea.objects.create(partner=app.partner, service_area=other)
    rule = PartnerAvailabilityRule.objects.create(
        partner=app.partner, service_area=other, weekday=1, starts_at=time(9), ends_at=time(18)
    )
    url = "/api/v1/partner/availability/"
    today = timezone.localdate()
    dates = {"starts_on": str(today), "ends_on": str(today + timedelta(days=1))}
    for leave in (True, True, False):
        result = partner_setup.client.patch(url, {**dates, "on_leave": leave}, format="json")
        assert result.status_code == HTTPStatus.OK
        assert len(result.json()["exceptions"]) == (4 if leave else 0)
        assert PartnerAvailabilityRule.objects.filter(pk=rule.pk).exists()
    PartnerAvailabilityException.objects.create(
        partner=app.partner,
        service_area=other,
        date=today,
        is_available=True,
        starts_at=time(9),
        ends_at=time(12),
    )
    conflict = partner_setup.client.patch(url, {**dates, "on_leave": True}, format="json")
    assert conflict.status_code == HTTPStatus.BAD_REQUEST
    assert not app.partner.availability_exceptions.filter(is_available=False).exists()
