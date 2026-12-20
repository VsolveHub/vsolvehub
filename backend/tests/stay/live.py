"""Test helper: put a stay property live the way Operations does after a host's first listing."""

from typing import Any

from apps.stay.models import Property
from apps.stay.services import moderate_property, submit_property


def publish_live(*, prop: Property, host: Any) -> Property:
    """Publish ``prop``; if it went to review (a host's first listing), approve it."""
    published = submit_property(prop=prop, host=host)
    if published.moderation_status == Property.ModerationStatus.PENDING:
        published = moderate_property(
            prop=published, actor=host.user, action="APPROVE", reason="Approved in test"
        )
    return published
