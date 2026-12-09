"""Who Rides is open to: `RIDES_ACCESS` and `RIDES_TESTER_PHONES`.

Rides, Pick up & Drop, Rental and Outstation are in `main` before their launch. Until the owner
opens them, the server alone decides who can see and use them:

- ``off``: nobody.
- ``testers``: only the signed-in users whose phone numbers are in `RIDES_TESTER_PHONES`.
- ``everyone``: every customer and every partner (the launch).

A user Rides is closed to gets an empty availability (so the apps hide every Rides tile), cannot
ask for fares, book, apply as a captain, buy a pass or go on duty. Reads of their own rides stay as
they are: someone who could never book has none. Operations always sees the Rides console.
"""

from typing import Any, Final

from django.conf import settings
from django.core import checks

from apps.identity.phone import InvalidPhoneNumberError, normalize_phone_number
from apps.rides.exceptions import RidesNotOpenError

OFF: Final = "off"
TESTERS: Final = "testers"
EVERYONE: Final = "everyone"
MODES: Final = (OFF, TESTERS, EVERYONE)

__all__ = [
    "EVERYONE",
    "MODES",
    "OFF",
    "TESTERS",
    "require_rides_open",
    "rides_access_settings",
    "rides_open_to",
    "tester_phones",
]


def tester_phones() -> frozenset[str]:
    """`RIDES_TESTER_PHONES` in E.164, so "98765 43210" and "+919876543210" are the same tester.
    A number that cannot be read is left out here and named by the `rides.E002` check."""
    phones: set[str] = set()
    for raw in settings.RIDES_TESTER_PHONES:
        try:
            phones.add(normalize_phone_number(str(raw)))
        except InvalidPhoneNumberError:
            continue
    return frozenset(phones)


def rides_open_to(user: Any) -> bool:
    """Whether this user (signed in or not) may see and use Rides."""
    mode = settings.RIDES_ACCESS
    if mode == EVERYONE:
        return True
    if mode != TESTERS or user is None or not user.is_authenticated:
        return False
    return str(getattr(user, "phone_number", "")) in tester_phones()


def require_rides_open(user: Any) -> None:
    """Refuse a Rides command from someone Rides is not open to."""
    if not rides_open_to(user):
        raise RidesNotOpenError


@checks.register()
def rides_access_settings(**_kwargs: Any) -> list[checks.CheckMessage]:
    """`manage.py check` (and so the deploy script) stops on a misspelt mode or a bad number."""
    errors: list[checks.CheckMessage] = []
    if settings.RIDES_ACCESS not in MODES:
        errors.append(
            checks.Error(
                f"RIDES_ACCESS is {settings.RIDES_ACCESS!r}.",
                hint="Set RIDES_ACCESS to off, testers or everyone.",
                id="rides.E001",
            )
        )
    for raw in settings.RIDES_TESTER_PHONES:
        try:
            normalize_phone_number(str(raw))
        except InvalidPhoneNumberError:
            errors.append(
                checks.Error(
                    f"RIDES_TESTER_PHONES has {raw!r}, which is not a phone number.",
                    hint="List phone numbers separated by commas, like +919876543210.",
                    id="rides.E002",
                )
            )
    return errors
