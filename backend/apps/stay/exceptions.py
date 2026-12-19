"""Stable API failures for A9 stay commands."""

from typing import Any

from rest_framework import status
from rest_framework.exceptions import APIException


class StayStateApiError(APIException):
    """Domain refusal rendered through the shared ``{error: {code, ...}}`` envelope."""

    status_code = status.HTTP_400_BAD_REQUEST
    default_code = "stay_state_invalid"
    error_code = "stay_state_invalid"
    retryable = False

    def __init__(
        self,
        *,
        reason: str,
        code: str = "stay_state_invalid",
        details: dict[str, Any] | None = None,
    ) -> None:
        self.api_details = details
        self.error_code = code
        self.default_code = code
        self.safe_message = reason
        super().__init__(detail=reason, code=code)


class StayStateError(ValueError):
    """Domain refusal. ``code`` is a stable machine token for the API envelope."""

    def __init__(
        self,
        message: str,
        *,
        code: str = "stay_state_invalid",
        details: dict[str, Any] | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.api_details = details
