"""Small pieces every shared trip endpoint uses."""

from collections.abc import Callable
from typing import Any, cast

from django.shortcuts import get_object_or_404
from rest_framework.exceptions import ValidationError

from apps.foundation.services import execute_idempotent
from apps.partners.models import PartnerProfile

__all__ = ["partner_of", "read", "run_once"]


def partner_of(user: Any) -> PartnerProfile:
    partner: PartnerProfile = get_object_or_404(PartnerProfile, user=user)
    return partner


def read(serializer: Any, data: Any) -> dict[str, Any]:
    """The validated request body or query."""
    body = serializer(data=data)
    body.is_valid(raise_exception=True)
    return dict(body.validated_data)


def run_once(
    request: Any,
    operation: str,
    payload: object,
    command: Callable[[], tuple[int, dict[str, Any]]],
) -> tuple[int, dict[str, Any]]:
    """Run a command that must not happen twice, and give its status and answer. Commands return
    only ids: the stored answer must
    not hold a boarding PIN, and a retry should see the booking as it is now."""
    key = str(request.headers.get("Idempotency-Key", "")).strip()
    if not key:
        raise ValidationError(
            {"Idempotency-Key": "This header is required."}, code="idempotency_key_required"
        )
    result = execute_idempotent(
        actor=request.user,
        operation=f"shared_trips.{operation}",
        key=key,
        request_payload=payload,
        command=command,
    )
    return result.status_code, cast(dict[str, Any], result.body or {})
