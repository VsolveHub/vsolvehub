"""The guided chat end to end: switched off, no model, the real booking engine, buttons all the way.

Each test drives the HTTP API the website and the app use, with the same seeded catalogue and
Partner as the tool tests, and a model that fails the test if anything tries to build one.
"""

from collections.abc import Callable
from http import HTTPStatus
from typing import Any

import pytest
from pytest_django.fixtures import SettingsWrapper
from rest_framework.test import APIClient

from apps.assistant import views
from apps.assistant.checks import renamed_assistant_switch
from apps.assistant.guided import wording as say
from apps.assistant.models import AssistantBooking, AssistantMessage, AssistantSession
from apps.carts.models import CartItem, CheckoutSession
from apps.catalog.models import Service
from tests.carts.test_checkout import seed_available_partner
from tests.carts.test_fulfilment_planning import _customer_context

pytestmark = pytest.mark.django_db(transaction=True)

TOKEN = "HTTP_X_ASSISTANT_TOKEN"  # noqa: S105 - a WSGI header key, not a secret
SLUG = "switch-socket-repair"
#: Taps from the first message to the price card, with room to spare.
MAX_TAPS = 12


@pytest.fixture(autouse=True)
def guided(settings: SettingsWrapper, monkeypatch: pytest.MonkeyPatch) -> None:
    settings.AI_ASSISTANT_ENABLED = False

    def refuse() -> None:
        raise AssertionError("the guided chat must never build a model")

    monkeypatch.setattr(views, "chat_model_from_settings", refuse)


class Chat:
    """One conversation, sent through the API exactly as a client sends it."""

    def __init__(self, client: APIClient) -> None:
        self.client = client
        started = client.post("/api/v1/assistant/conversations/")
        assert started.status_code == HTTPStatus.CREATED, started.json()
        assert started.json()["conversation"]["mode"] == "guided"
        self.token = str(started.json()["conversation_token"])
        self.sent = 0

    def send(self, text: str, *, message_id: str | None = None) -> dict[str, Any]:
        """The assistant's answer to `text`: the last message of the turn."""

        self.sent += 1
        response = self.client.post(
            "/api/v1/assistant/conversation/messages/",
            {"text": text, "client_message_id": message_id or f"msg-{self.sent:08d}"},
            format="json",
            **{TOKEN: self.token},
        )
        assert response.status_code == HTTPStatus.OK, response.json()
        answer: dict[str, Any] = response.json()["messages"][-1]
        assert answer["sender"] == "assistant"
        return answer


def chips(message: dict[str, Any]) -> list[str]:
    return [a["label"] for a in message["actions"] if a["action_type"] == "QUICK_REPLY"]


def card(message: dict[str, Any], action_type: str) -> dict[str, Any] | None:
    return next((a for a in message["actions"] if a["action_type"] == action_type), None)


def has_card(action_type: str) -> Callable[[dict[str, Any]], bool]:
    return lambda message: card(message, action_type) is not None


def tap_until(
    chat: Chat, reply: dict[str, Any], done: Callable[[dict[str, Any]], bool]
) -> dict[str, Any]:
    """Tap buttons the way a customer would, the seeded service first, until `done(reply)`."""

    wanted = (Service.objects.get(slug=SLUG).name, say.PICK_TIME_BUTTON)
    for _tap in range(MAX_TAPS):
        if done(reply):
            return reply
        labels = chips(reply)
        assert labels, reply
        reply = chat.send(next((label for label in wanted if label in labels), labels[0]))
    pytest.fail(f"not done after {MAX_TAPS} taps; last reply: {reply}")


def test_a_signed_in_customer_books_by_tapping_buttons() -> None:
    client, customer, _address_id, _version = _customer_context()
    seed_available_partner()
    chat = Chat(client)

    priced = tap_until(chat, chat.send("switch socket"), has_card("QUOTE"))
    quote = card(priced, "QUOTE")

    assert quote is not None
    assert quote["amount"].startswith("₹")
    assert not CheckoutSession.objects.filter(customer=customer).exists(), (
        "a price is not a booking"
    )

    booked = chat.send(quote["message"])

    assert booked["text"].startswith(say.BOOKED_LEAD)
    assert {a["action_type"] for a in booked["actions"]} & {"VIEW_BOOKING", "PAY"}
    assert say.CHECK_STATUS in chips(booked)
    assert AssistantBooking.objects.filter(session__customer=customer).count() == 1
    answers = AssistantMessage.objects.filter(role=AssistantMessage.Role.ASSISTANT)
    assert set(answers.values_list("provider", flat=True)) == {"guided"}
    assert not AssistantMessage.objects.filter(role=AssistantMessage.Role.TOOL).exists()
    assert AssistantSession.objects.get().input_tokens == 0


def test_a_typed_yes_books_the_price_on_screen() -> None:
    client, customer, _address_id, _version = _customer_context()
    seed_available_partner()
    chat = Chat(client)
    tap_until(chat, chat.send("switch socket"), has_card("QUOTE"))

    chat.send("haan")

    assert AssistantBooking.objects.filter(session__customer=customer).count() == 1


def test_a_signed_out_customer_is_asked_to_log_in_and_the_choice_is_kept() -> None:
    _client, customer, _address_id, _version = _customer_context()
    browser = APIClient()
    chat = Chat(browser)

    asked = tap_until(chat, chat.send("switch socket"), has_card("LOGIN"))

    assert say.LOGGED_IN in chips(asked)
    assert not CartItem.objects.filter(cart__customer=customer).exists()

    browser.force_authenticate(customer)
    resumed = chat.send(say.LOGGED_IN)

    assert say.PICK_TIME_BUTTON in chips(resumed)
    assert CartItem.objects.filter(cart__customer=customer, removed_at__isnull=True).exists()


def test_tapping_logged_in_while_still_signed_out_asks_again() -> None:
    _customer_context()
    chat = Chat(APIClient())
    tap_until(chat, chat.send("switch socket"), has_card("LOGIN"))

    again = chat.send(say.LOGGED_IN)

    assert again["text"] == say.STILL_SIGNED_OUT
    assert card(again, "LOGIN") is not None


def test_a_search_with_no_match_says_so_and_offers_the_categories() -> None:
    _customer_context()
    chat = Chat(APIClient())
    welcome = chat.send("hello")

    missed = chat.send("qwzx vbnm")

    assert missed["text"] == say.NO_MATCH.format(query="qwzx vbnm")
    assert chips(missed) == chips(welcome)
    assert chips(welcome), "the seeded catalogue's categories are offered"


def test_text_it_cannot_read_mid_booking_repeats_the_question_and_its_buttons() -> None:
    client, _customer, _address_id, _version = _customer_context()
    seed_available_partner()
    chat = Chat(client)
    tap_until(chat, chat.send("switch socket"), lambda reply: say.PICK_TIME_BUTTON in chips(reply))
    days = chat.send(say.PICK_TIME_BUTTON)
    assert chips(days), days

    confused = chat.send("qwzx")

    assert confused["text"].startswith(f"{say.NOT_UNDERSTOOD} {say.TAP_OPTION}")
    assert chips(confused) == chips(days)


def test_booking_status_before_any_booking() -> None:
    client, _customer, _address_id, _version = _customer_context()
    chat = Chat(client)

    status = chat.send("booking status")

    assert status["text"].startswith(say.NO_BOOKING_YET)


def test_cancel_and_refund_questions_point_to_my_bookings() -> None:
    _customer_context()
    chat = Chat(APIClient())

    answer = chat.send("I want to cancel my booking")

    assert answer["text"] == say.MANAGE
    link = card(answer, "OPEN_LINK")
    assert link is not None
    assert link["href"] == "/bookings"


def test_start_over_clears_the_draft_and_offers_the_categories() -> None:
    _customer_context()
    chat = Chat(APIClient())
    welcome = chat.send("hi")
    chat.send("switch socket")

    restarted = chat.send("start over")

    assert restarted["text"].startswith(say.RESTARTED)
    assert chips(restarted) == chips(welcome)
    state = AssistantSession.objects.get().state["guided"]
    assert state["step"] == "start"
    assert "option" not in state


def test_resending_a_message_replays_the_stored_answer() -> None:
    _customer_context()
    chat = Chat(APIClient())

    first = chat.send("hello", message_id="msg-replayed")
    second = chat.send("hello", message_id="msg-replayed")

    assert first == second
    assert AssistantMessage.objects.filter(role=AssistantMessage.Role.ASSISTANT).count() == 1


def test_the_daily_model_spend_cap_does_not_apply_to_the_guided_chat(
    settings: SettingsWrapper,
) -> None:
    settings.ASSISTANT_DAILY_USER_MESSAGE_CAP = 0
    _customer_context()
    chat = Chat(APIClient())

    assert chat.send("hello")["text"]


def test_a_server_still_setting_the_old_switch_name_is_warned(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("ASSISTANT_ENABLED", "true")

    warnings = renamed_assistant_switch()

    assert [warning.id for warning in warnings] == ["assistant.W001"]

    monkeypatch.delenv("ASSISTANT_ENABLED")

    assert renamed_assistant_switch() == []
