"""Who self-drive rentals are open to: `SELF_DRIVE_ACCESS` and `SELF_DRIVE_TESTER_PHONES`.

Self-drive is built in steps before its launch. Until the owner opens it, the server alone
decides who can list, find and book a vehicle:

- ``off``: nobody.
- ``testers``: only the signed-in users whose phone numbers are in `SELF_DRIVE_TESTER_PHONES`.
- ``everyone``: every customer and every rental partner (the launch).

The switch stops *new* listings and *new* bookings only. A rental that has started must never
depend on it: returning a vehicle, the deposit refund and roadside help stay open when it is off.
Operations always sees the self-drive tabs.
"""

from typing import Any, Final

from django.conf import settings
from django.core import checks

from apps.identity.phone import InvalidPhoneNumberError, normalize_phone_number
from apps.rental.vehicles.exceptions import SelfDriveNotOpenError

OFF: Final = "off"
TESTERS: Final = "testers"
EVERYONE: Final = "everyone"
MODES: Final = (OFF, TESTERS, EVERYONE)


def tester_phones() -> frozenset[str]:
    """`SELF_DRIVE_TESTER_PHONES` in E.164. A number that cannot be read is left out here and
    named by the `rental.E002` check."""
    phones: set[str] = set()
    for raw in settings.SELF_DRIVE_TESTER_PHONES:
        try:
            phones.add(normalize_phone_number(str(raw)))
        except InvalidPhoneNumberError:
            continue
    return frozenset(phones)


def self_drive_open_to(user: Any) -> bool:
    """Whether this user (signed in or not) may list, find and book vehicles."""
    mode = settings.SELF_DRIVE_ACCESS
    if mode == EVERYONE:
        return True
    if mode != TESTERS or user is None or not user.is_authenticated:
        return False
    return str(getattr(user, "phone_number", "")) in tester_phones()


def require_self_drive_open(user: Any) -> None:
    """Refuse a new listing or booking from someone self-drive is not open to."""
    if not self_drive_open_to(user):
        raise SelfDriveNotOpenError


@checks.register()
def self_drive_access_settings(**_kwargs: Any) -> list[checks.CheckMessage]:
    """`manage.py check` (and so the deploy script) stops on a misspelt mode or a bad number."""
    errors: list[checks.CheckMessage] = []
    if settings.SELF_DRIVE_ACCESS not in MODES:
        errors.append(
            checks.Error(
                f"SELF_DRIVE_ACCESS is {settings.SELF_DRIVE_ACCESS!r}.",
                hint="Set SELF_DRIVE_ACCESS to off, testers or everyone.",
                id="rental.E001",
            )
        )
    for raw in settings.SELF_DRIVE_TESTER_PHONES:
        try:
            normalize_phone_number(str(raw))
        except InvalidPhoneNumberError:
            errors.append(
                checks.Error(
                    f"SELF_DRIVE_TESTER_PHONES has {raw!r}, which is not a phone number.",
                    hint="List phone numbers separated by commas, like +919876543210.",
                    id="rental.E002",
                )
            )
    return errors
