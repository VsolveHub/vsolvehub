"""Self-drive rules: which version is in force, scheduling the next one, withdrawing it."""

from dataclasses import asdict, dataclass
from datetime import datetime, timedelta
from typing import Any
from uuid import UUID

from django.db import transaction
from django.utils import timezone

from apps.rental.services import RentalStateError
from apps.rental.vehicles.models import SelfDriveRulesVersion

MINIMUM_AGE = 18
REFUND_PERCENT_MAX = 100

#: A new version may start up to this long before "now", to absorb a slow form submit, but no
#: earlier: back-dating would rewrite the rules that bookings already made were under.
BACKDATE_TOLERANCE = timedelta(minutes=5)


@dataclass(frozen=True, slots=True)
class RuleValues:
    """One complete set of rules. A new version always states every rule."""

    grace_minutes: int
    late_fee_per_hour_paise: int
    free_cancel_hours: int
    late_cancel_refund_percent: int
    minimum_age_car: int
    minimum_age_two_wheeler: int
    booking_gap_minutes: int
    inspection_hours: int
    charge_reply_hours: int


def rules_in_force(at: datetime | None = None) -> SelfDriveRulesVersion | None:
    """The version in force at `at` (now by default): the latest one that has started."""
    moment = at or timezone.now()
    return (
        SelfDriveRulesVersion.objects.filter(effective_from__lte=moment)
        .order_by("-effective_from")
        .first()
    )


def _check(values: RuleValues) -> None:
    if any(value < 0 for value in asdict(values).values()):
        raise RentalStateError(
            "Use whole numbers, 0 or more.", code="self_drive_rules_value_invalid"
        )
    if values.late_cancel_refund_percent > REFUND_PERCENT_MAX:
        raise RentalStateError(
            "The refund can't be more than 100%.", code="self_drive_rules_refund_invalid"
        )
    if min(values.minimum_age_car, values.minimum_age_two_wheeler) < MINIMUM_AGE:
        raise RentalStateError(
            f"The minimum age must be {MINIMUM_AGE} or more.", code="self_drive_rules_age_invalid"
        )
    if min(values.inspection_hours, values.charge_reply_hours) < 1:
        raise RentalStateError(
            "Give at least 1 hour to inspect and to reply.",
            code="self_drive_rules_deadline_invalid",
        )


@transaction.atomic
def schedule_rules(
    *,
    values: RuleValues,
    approval_reference: str,
    actor: Any,
    effective_from: datetime | None = None,
) -> SelfDriveRulesVersion:
    """Add a new version, in force from `effective_from` (now when not given).

    Versions run in order, one after another, so the rules at any moment have exactly one answer.
    """
    _check(values)
    reference = approval_reference.strip()
    if not reference:
        raise RentalStateError(
            "Give the approval reference for this change.",
            code="self_drive_rules_approval_required",
        )
    now = timezone.now()
    starts = effective_from or now
    if starts < now - BACKDATE_TOLERANCE:
        raise RentalStateError(
            "New rules cannot start in the past. Choose now or a later date.",
            code="self_drive_rules_backdated",
        )
    # Lock the newest version so two people scheduling at once cannot both take the next number.
    latest = SelfDriveRulesVersion.objects.select_for_update().order_by("-version").first()
    if latest is not None and starts <= latest.effective_from:
        latest_start = timezone.localtime(latest.effective_from)
        raise RentalStateError(
            "New rules must start after the latest version "
            f"(v{latest.version}, from {latest_start:%d %b %Y %H:%M}).",
            code="self_drive_rules_out_of_order",
        )
    return SelfDriveRulesVersion.objects.create(
        version=(latest.version + 1) if latest is not None else 1,
        effective_from=starts,
        approval_reference=reference[:120],
        created_by=actor,
        **asdict(values),
    )


@transaction.atomic
def withdraw_rules(*, version_id: UUID | str) -> None:
    """Withdraw a version that has not started. One in force or past is history."""
    version = SelfDriveRulesVersion.objects.select_for_update().filter(id=version_id).first()
    if version is None:
        raise RentalStateError("No such version.", code="self_drive_rules_version_not_found")
    if version.effective_from <= timezone.now():
        raise RentalStateError(
            "This version has already started, so it is kept as history.",
            code="self_drive_rules_version_in_force",
        )
    version.delete()


def rules_overview() -> dict[str, Any]:
    """What Operations sees: in force, scheduled (soonest first) and earlier versions."""
    now = timezone.now()
    current = rules_in_force(now)
    versions = SelfDriveRulesVersion.objects.select_related("created_by")
    past = versions.filter(effective_from__lte=now).order_by("-effective_from")
    if current is not None:
        past = past.exclude(id=current.id)
    return {
        "current": current,
        "upcoming": list(versions.filter(effective_from__gt=now).order_by("effective_from")),
        "history": list(past[:20]),
    }
