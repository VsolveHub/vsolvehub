"""Refusals the apps can show. Each has a stable `code` and a plain sentence."""

from rest_framework import status

from apps.rides.exceptions import RidesApiError

__all__ = ["SharedTripError", "SharedTripsNotOpenError"]


class SharedTripError(RidesApiError):
    """The action does not fit the ride, the seats or the person right now."""

    status_code = status.HTTP_409_CONFLICT

    def __init__(self, code: str, message: str) -> None:
        super().__init__(code=code, message=message)


class SharedTripsNotOpenError(RidesApiError):
    status_code = status.HTTP_403_FORBIDDEN

    def __init__(self) -> None:
        super().__init__(code="shared_trips_not_open", message="Shared trips aren't open yet.")
