"""One Customer message in, the guided chat's answer out. No model is called.

The same turn contract as `agent.run_turn`: the caller holds the turn lease, a resent
`client_message_id` replays the stored answer instead of running the turn twice, booking progress
is announced first, and everything said is stored before it is returned. The difference is who
answers: `flow.GuidedChat`, in fixed words, from the same booking tools.
"""

import logging
import time

from django.db.models import F
from django.utils import timezone

from apps.identity.models import User

from ..models import AssistantMessage, AssistantSession
from ..services import append_message, check_limits, sync_progress, visible_messages
from ..tools import ToolContext
from . import wording as say
from .flow import BROWSE_LINK, GuidedChat, Reply

logger = logging.getLogger(__name__)

Role = AssistantMessage.Role

#: Stored on every guided answer, so Operations can tell the two kinds of conversation apart.
GUIDED_PROVIDER = "guided"
GUIDED_MODEL = "guided-v1"


def _respond(ctx: ToolContext, text: str) -> Reply:
    """The guided answer. A fault here is ours, never the Customer's: it ends in an apology and
    a fresh start, not an error screen."""

    try:
        return GuidedChat(ctx).handle(text)
    except Exception:
        logger.exception("assistant.guided_failed", extra={"session_id": str(ctx.session.id)})
        ctx.state["guided"] = {}
        return Reply(say.OUR_SIDE, [BROWSE_LINK])


def run_guided_turn(
    *,
    session: AssistantSession,
    user: User | None,
    cart_session_key: str,
    text: str,
    client_message_id: str,
) -> list[AssistantMessage]:
    replayed = AssistantMessage.objects.filter(
        session=session, client_message_id=client_message_id
    ).first()
    if replayed is not None:
        return list(visible_messages(session, after_sequence=replayed.sequence - 1))

    # The 24-hour cap across all conversations bounds model spend; there is none here.
    check_limits(session, daily_cap=False)
    notices = sync_progress(session)
    customer_message = append_message(
        session, role=Role.USER, text=text, client_message_id=client_message_id
    )
    first_sequence = notices[0].sequence if notices else customer_message.sequence
    AssistantSession.objects.filter(id=session.id).update(
        turn_count=F("turn_count") + 1,
        user_message_count=F("user_message_count") + 1,
        last_activity_at=timezone.now(),
    )
    session.refresh_from_db(fields=("turn_count", "user_message_count", "state"))

    ctx = ToolContext(
        session=session,
        user=user,
        cart_session_key=cart_session_key,
        turn=session.turn_count,
    )
    started = time.monotonic()
    reply = _respond(ctx, text)
    session.save(update_fields=("state",))
    latency_ms = int((time.monotonic() - started) * 1000)
    append_message(
        session,
        role=Role.ASSISTANT,
        text=reply.text,
        actions=reply.actions,
        provider=GUIDED_PROVIDER,
        model=GUIDED_MODEL,
        latency_ms=latency_ms,
    )
    logger.info(
        "assistant.guided_turn",
        extra={
            "session_id": str(session.id),
            "step": session.state.get("guided", {}).get("step", ""),
            "latency_ms": latency_ms,
        },
    )
    return list(visible_messages(session, after_sequence=first_sequence - 1))
