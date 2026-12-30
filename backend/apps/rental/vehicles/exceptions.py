"""Stable API failures for self-drive commands, rendered through the shared error envelope."""

from rest_framework import status

from apps.rental.exceptions import RentalStateApiError


class SelfDriveNotOpenError(RentalStateApiError):
    """Self-drive is not open to this user yet (see `apps.rental.vehicles.access`)."""

    status_code = status.HTTP_403_FORBIDDEN

    def __init__(self) -> None:
        super().__init__(reason="Self-drive rentals aren't open yet.", code="self_drive_not_open")
