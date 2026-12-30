"""Who shared rides are open to, and the rules in force.

Three things must all be true: Rides is open to the person (`RIDES_ACCESS`), the owner switched
shared rides on (`SHARED_TRIPS_ENABLED`), and Operations saved the fees and fares. A price is never
assumed. Trips already booked carry on when any of them is switched off.
"""

from typing import Any

from django.conf import settings

from apps.identity.hashing import keyed_hash
from apps.rides.access import rides_open_to
from apps.shared_trips.exceptions import SharedTripError, SharedTripsNotOpenError
from apps.shared_trips.models import SharedSuspension, SharedTripRules

__all__ = [
    "current_rules",
    "is_suspended",
    "require_active",
    "require_open",
    "rules_in_force",
    "shared_open_to",
]


def current_rules() -> SharedTripRules | None:
    return SharedTripRules.objects.filter(is_active=True).first()


def rules_in_force() -> SharedTripRules:
    rules = current_rules()
    if rules is None:
        raise SharedTripsNotOpenError
    return rules


def shared_open_to(user: Any) -> bool:
    return (
        bool(settings.SHARED_TRIPS_ENABLED)
        and rides_open_to(user)
        and SharedTripRules.objects.filter(is_active=True).exists()
    )


def require_open(user: Any) -> SharedTripRules:
    """The rules in force, or a refusal when shared rides are not open to this person."""
    if not settings.SHARED_TRIPS_ENABLED or not rides_open_to(user):
        raise SharedTripsNotOpenError
    return rules_in_force()


def is_suspended(user_id: Any) -> bool:
    return SharedSuspension.objects.filter(user_id=user_id, lifted_at__isnull=True).exists()


def require_active(user: Any) -> None:
    """Refuse someone Operations has stopped from sharing rides."""
    blocked_before = SharedSuspension.objects.filter(
        phone_hash=keyed_hash(user.phone_number), lifted_at__isnull=True
    )
    if is_suspended(user.pk) or blocked_before.exists():
        raise SharedTripError(
            "shared_account_paused",
            "Your account can't use shared trips right now. Contact support.",
        )
