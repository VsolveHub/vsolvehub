"""Partner availability: weekly rules and dated exceptions.

The whole-schedule replace command, in both of its audiences — the Partner replacing their own
availability, and Operations replacing it on their behalf, which is admissible only against a
persisted, active Partner consent receipt and always writes a before/after audit row. The overlap
validation and the snapshot the audit stores live here too.
"""

import uuid
from collections.abc import Sequence
from datetime import date, time, timedelta
from itertools import pairwise

from django.db import transaction
from django.utils import timezone

from apps.identity.hashing import keyed_hash
from apps.identity.models import User
from apps.partners.dispatch import SCHEDULED_CONSENT_PURPOSE, SCHEDULED_CONSENT_VERSION
from apps.partners.exceptions import (
    PartnerApplicationIncompleteError,
    PartnerApplicationNotFoundError,
    PartnerScheduleError,
    PartnerTransitionError,
)
from apps.partners.models import (
    PartnerApplication,
    PartnerAvailabilityException,
    PartnerAvailabilityRule,
    PartnerConsent,
    PartnerProfile,
    PartnerScheduleChangeAudit,
    PartnerServiceArea,
)

from .base import (
    MINUTES_PER_DAY,
    ScheduleExceptionInput,
    ScheduleRuleInput,
    _application_for_update,
)

_MAX_LEAVE_DAYS = 366


def requires_hours(application: PartnerApplication) -> bool:
    partner = application.partner
    return (
        application.track == PartnerApplication.Track.SERVICES
        and not partner.instant_only
        and partner.service_links.filter(is_active=True).exists()
        and partner.service_area_links.filter(is_active=True).exists()
    )


def scheduled_consent(partner: PartnerProfile) -> PartnerConsent | None:
    """The active receipt for the current scheduled-assignment agreement, if any."""
    return PartnerConsent.objects.filter(
        partner=partner,
        purpose=SCHEDULED_CONSENT_PURPOSE,
        document_version=SCHEDULED_CONSENT_VERSION,
        withdrawn_at__isnull=True,
    ).first()


def record_scheduled_consent(
    *, partner: PartnerProfile, request_ip: str, device_identifier: str
) -> PartnerConsent:
    """Store the partner's own opt-in to scheduled auto-assignment, once per agreement version.

    Provenance is hashed when it exists and left blank when it does not (seeded fixtures),
    never invented. Idempotent: a retried request keeps the first receipt and its time.
    Choosing instant jobs only later does not withdraw it; it turns scheduled work off, and the
    receipt still records what the partner agreed to and when.
    """
    receipt, created = PartnerConsent.objects.get_or_create(
        partner=partner,
        purpose=SCHEDULED_CONSENT_PURPOSE,
        document_version=SCHEDULED_CONSENT_VERSION,
        defaults={
            "request_ip_hash": keyed_hash(request_ip) if request_ip else "",
            "device_hash": keyed_hash(device_identifier) if device_identifier else "",
        },
    )
    if not created and receipt.withdrawn_at is not None:
        receipt.withdrawn_at = None
        receipt.accepted_at = timezone.now()
        receipt.request_ip_hash = keyed_hash(request_ip) if request_ip else ""
        receipt.device_hash = keyed_hash(device_identifier) if device_identifier else ""
        receipt.save(
            update_fields=("withdrawn_at", "accepted_at", "request_ip_hash", "device_hash")
        )
    return receipt


def assert_schedule_ready(application: PartnerApplication) -> None:
    """Scheduled work needs weekly hours in every active area and the partner's own opt-in.

    The same rule for submission, approval and switching scheduled jobs back on, so none of them
    can enable automatic assignment the others would refuse. Instant-only partners and partners
    with no fixed-price services need neither.
    """
    partner = application.partner
    if not requires_hours(application):
        return
    covered = partner.availability_rules.filter(is_active=True).values("service_area_id")
    if (
        partner.service_area_links.filter(is_active=True)
        .exclude(service_area_id__in=covered)
        .exists()
    ):
        raise PartnerApplicationIncompleteError(
            "Set your weekly working hours for each service area or choose instant jobs only."
        )
    if scheduled_consent(partner) is None:
        raise PartnerApplicationIncompleteError(
            "Agree to automatic scheduled jobs during your hours, or choose instant jobs only."
        )


def _minutes(value: time) -> int:
    return value.hour * 60 + value.minute


def _validate_schedule_rules(rules: Sequence[ScheduleRuleInput]) -> None:
    by_area: dict[uuid.UUID, list[tuple[int, int]]] = {}
    for rule in rules:
        weekday = rule["weekday"]
        starts_at = rule["starts_at"]
        ends_at = rule["ends_at"]
        if not isinstance(starts_at, time) or not isinstance(ends_at, time):
            raise PartnerScheduleError("Availability times are invalid.")
        if starts_at == ends_at:
            raise PartnerScheduleError(
                "Start and end times must differ. Split a full day into two shifts."
            )
        start = weekday * MINUTES_PER_DAY + _minutes(starts_at)
        end = weekday * MINUTES_PER_DAY + _minutes(ends_at)
        if bool(rule.get("ends_next_day")):
            end += MINUTES_PER_DAY
        elif end <= start:
            raise PartnerScheduleError(
                "An availability window ending the next day must be marked explicitly.",
            )
        area_id = rule["service_area_id"]
        intervals = by_area.setdefault(area_id, [])
        intervals.append((start, end))

    week = 7 * MINUTES_PER_DAY
    for intervals in by_area.values():
        expanded = intervals + [
            (start + week, end + week) for start, end in intervals if start < MINUTES_PER_DAY
        ]
        expanded.sort()
        for previous, current in pairwise(expanded):
            if current[0] < previous[1]:
                raise PartnerScheduleError("Availability windows cannot overlap.")


@transaction.atomic
def replace_partner_schedule(
    *,
    user: User,
    rules: Sequence[ScheduleRuleInput],
    exceptions: Sequence[ScheduleExceptionInput],
) -> tuple[list[PartnerAvailabilityRule], list[PartnerAvailabilityException]]:
    application = _application_for_update(user)
    return _replace_schedule_for_application(
        application=application,
        rules=rules,
        exceptions=exceptions,
    )


@transaction.atomic
def set_partner_leave(*, user: User, starts_on: date, ends_on: date, on_leave: bool) -> None:
    """Change only explicit days off. Bookings, weekly rules and custom hours survive."""
    application = _application_for_update(user)
    if (
        application.track != PartnerApplication.Track.SERVICES
        or application.status != PartnerApplication.Status.APPROVED
    ):
        raise PartnerTransitionError("Only approved service partners can update leave.")
    days = (ends_on - starts_on).days + 1
    if days < 1 or days > _MAX_LEAVE_DAYS:
        raise PartnerScheduleError("Choose a date range of up to 366 days.")
    partner = application.partner
    area_ids = list(
        partner.service_area_links.filter(is_active=True).values_list("service_area_id", flat=True)
    )
    if not area_ids:
        raise PartnerScheduleError("You have no active working areas.")
    rows = partner.availability_exceptions.filter(
        service_area_id__in=area_ids, date__range=(starts_on, ends_on)
    )
    if not on_leave:
        rows.filter(is_available=False).delete()
        return
    if rows.filter(is_available=True).exists():
        raise PartnerScheduleError("Change the special hours on these dates before taking leave.")
    existing = set(rows.values_list("service_area_id", "date"))
    PartnerAvailabilityException.objects.bulk_create(
        [
            PartnerAvailabilityException(
                partner=partner, service_area_id=area_id, date=day, is_available=False
            )
            for area_id in area_ids
            for offset in range(days)
            if (area_id, (day := starts_on + timedelta(days=offset))) not in existing
        ]
    )


def _replace_schedule_for_application(
    *,
    application: PartnerApplication,
    rules: Sequence[ScheduleRuleInput],
    exceptions: Sequence[ScheduleExceptionInput],
) -> tuple[list[PartnerAvailabilityRule], list[PartnerAvailabilityException]]:
    if application.status == PartnerApplication.Status.OFFBOARDED:
        raise PartnerTransitionError("An offboarded Partner cannot publish availability.")
    _validate_schedule_rules(rules)
    exception_days: set[tuple[uuid.UUID, object]] = set()
    for exception in exceptions:
        key = (exception["service_area_id"], exception["date"])
        if key in exception_days:
            raise PartnerScheduleError("Only one exception is allowed per area and date.")
        exception_days.add(key)
        if not exception["is_available"]:
            continue
        start, end = exception.get("starts_at"), exception.get("ends_at")
        if not isinstance(start, time) or not isinstance(end, time) or start == end:
            raise PartnerScheduleError(
                "Available exceptions require different start and end times."
            )
        if end < start and not exception.get("ends_next_day", False):
            raise PartnerScheduleError("An overnight exception must be marked explicitly.")
    allowed_area_ids = set(
        PartnerServiceArea.objects.filter(
            partner=application.partner,
            is_active=True,
        ).values_list("service_area_id", flat=True),
    )
    requested_area_ids = {item["service_area_id"] for item in (*rules, *exceptions)}
    if not requested_area_ids.issubset(allowed_area_ids):
        raise PartnerScheduleError("Availability can use only approved application service areas.")

    if application.partner.base_postal_code and len(allowed_area_ids) > 1:
        # A newly opened area can inherit only a single, unambiguous calendar.
        per_area: dict[uuid.UUID, set[tuple[object, ...]]] = {
            key: set() for key in allowed_area_ids
        }
        for rule in rules:
            per_area[rule["service_area_id"]].add(
                (
                    rule["weekday"],
                    rule["starts_at"],
                    rule["ends_at"],
                    rule.get("ends_next_day", False),
                )
            )
        for exception in exceptions:
            per_area[exception["service_area_id"]].add(
                (
                    exception["date"],
                    exception["is_available"],
                    exception.get("starts_at"),
                    exception.get("ends_at"),
                    exception.get("ends_next_day", False),
                    exception.get("reason", ""),
                )
            )
        common = next(iter(per_area.values()))
        if any(entries != common for entries in per_area.values()):
            raise PartnerScheduleError("Use the same hours and days off across your travel radius.")

    PartnerAvailabilityRule.objects.filter(partner=application.partner).delete()
    PartnerAvailabilityException.objects.filter(partner=application.partner).delete()
    created_rules = PartnerAvailabilityRule.objects.bulk_create(
        [
            PartnerAvailabilityRule(
                partner=application.partner,
                service_area_id=item["service_area_id"],
                weekday=item["weekday"],
                starts_at=item["starts_at"],
                ends_at=item["ends_at"],
                ends_next_day=item.get("ends_next_day", False),
            )
            for item in rules
        ],
    )
    created_exceptions = PartnerAvailabilityException.objects.bulk_create(
        [
            PartnerAvailabilityException(
                partner=application.partner,
                service_area_id=item["service_area_id"],
                date=item["date"],
                is_available=item["is_available"],
                starts_at=item.get("starts_at"),
                ends_at=item.get("ends_at"),
                ends_next_day=item.get("ends_next_day", False),
                reason=item.get("reason", ""),
            )
            for item in exceptions
        ],
    )
    return created_rules, created_exceptions


def _schedule_snapshot(*, partner: PartnerProfile) -> dict[str, list[dict[str, object]]]:
    rules: list[dict[str, object]] = [
        {
            "service_area_id": str(rule.service_area_id),
            "weekday": rule.weekday,
            "starts_at": rule.starts_at.isoformat(),
            "ends_at": rule.ends_at.isoformat(),
            "ends_next_day": rule.ends_next_day,
        }
        for rule in PartnerAvailabilityRule.objects.filter(partner=partner).order_by(
            "service_area_id",
            "weekday",
            "starts_at",
        )
    ]
    exceptions: list[dict[str, object]] = [
        {
            "service_area_id": str(exception.service_area_id),
            "date": exception.date.isoformat(),
            "is_available": exception.is_available,
            "starts_at": exception.starts_at.isoformat() if exception.starts_at else None,
            "ends_at": exception.ends_at.isoformat() if exception.ends_at else None,
            "ends_next_day": exception.ends_next_day,
            "reason": exception.reason,
        }
        for exception in PartnerAvailabilityException.objects.filter(partner=partner).order_by(
            "service_area_id",
            "date",
        )
    ]
    return {"rules": rules, "exceptions": exceptions}


@transaction.atomic
def replace_partner_schedule_for_operations(
    *,
    actor: User,
    partner_id: uuid.UUID,
    consent_purpose: str,
    consent_document_version: str,
    rules: Sequence[ScheduleRuleInput],
    exceptions: Sequence[ScheduleExceptionInput],
) -> tuple[list[PartnerAvailabilityRule], list[PartnerAvailabilityException]]:
    """Change a Partner schedule only with a persisted, active Partner consent receipt."""
    application = (
        PartnerApplication.objects.select_for_update()
        .select_related("partner")
        .filter(partner_id=partner_id)
        .first()
    )
    if application is None:
        raise PartnerApplicationNotFoundError
    consent = PartnerConsent.objects.filter(
        partner=application.partner,
        purpose=consent_purpose,
        document_version=consent_document_version,
        withdrawn_at__isnull=True,
    ).first()
    if consent is None:
        raise PartnerScheduleError("An active Partner consent receipt is required.")
    previous_schedule = _schedule_snapshot(partner=application.partner)
    created_rules, created_exceptions = _replace_schedule_for_application(
        application=application,
        rules=rules,
        exceptions=exceptions,
    )
    PartnerScheduleChangeAudit.objects.create(
        partner=application.partner,
        actor=actor,
        consent=consent,
        previous_schedule=previous_schedule,
        updated_schedule=_schedule_snapshot(partner=application.partner),
    )
    return created_rules, created_exceptions
