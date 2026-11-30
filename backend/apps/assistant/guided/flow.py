"""The guided chat: a booking conversation driven by buttons, with no model.

It walks the same steps the AI agent takes, through the same tools (`tools.execute_tool`), so it
books only what the website can book, under the same guards: a price must be shown in one message
and accepted in a later one, one open booking per conversation, payment on the booking page.

    category → service → option → its questions → booking (cart) → address → day → time
    → price card → "Yes, book it" → the server's own progress notices, as for the AI

## State

Kept in `AssistantSession.state["guided"]`, beside the tools' references. The buttons offered last
are stored with what each one means, so a tap — which arrives as the button's words — is resolved
on the server. The client never sends an id, and a button that was never offered means nothing.

## Reading a message

1. A button: its exact words, a number such as "2", or a unique part of one ("split").
2. An answer to the question on screen: a quantity, yes or no, a day or a time.
3. Something about the chat: start over, booking status, cancel or refund, help, hello, thanks.
4. A service to find, searched with the catalogue words it contains.
5. Otherwise: "Sorry, I didn't quite get that", and the same question and buttons again.
"""

from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass, field, replace
from datetime import date, timedelta
from enum import StrEnum
from typing import Any, cast

from django.utils import timezone

from ..llm import JsonObject, ToolCall
from ..services import has_open_booking
from ..tools import (
    ADD_ADDRESS_ACTION,
    GUIDED_TOOLS_BY_NAME,
    LOGIN_ACTION,
    MAX_QUANTITY,
    PART_OF_DAY_HOURS,
    ToolContext,
    execute_tool,
    remember_slot,
)
from . import wording as say
from .understand import (
    Intent,
    contains_words,
    day_in,
    detect_intent,
    hour_in,
    match_key,
    names_match,
    normalise,
    number_in,
    ordinal,
    part_of_day_in,
    search_terms,
    starts_a_word,
    strip_request,
    yes_or_no,
)

MAX_START_CATEGORIES = 6
MAX_MENU = 12
MAX_DAYS = 6
MAX_TIMES = 8
MAX_LABEL = 40
MAX_POLICIES = 2
MAX_TEXT_ANSWER = 200
MAX_INTEGER_ANSWER = 999
NUMBER_CHIPS = 5
#: The multiplication sign, as in "Fan repair x 2".
_TIMES = "\u00d7"
#: A partial match ("split" for "Split AC") needs at least this many letters to be trusted.
MIN_PARTIAL_MATCH = 3
#: The pseudo-kind of the quantity question, which the catalogue keeps apart from the others.
QUANTITY = "QUANTITY"
NUMERIC_KINDS = frozenset({QUANTITY, "INTEGER"})
CHOICE_KINDS = frozenset({"SELECT", "MULTI_SELECT"})
#: Tool refusals that mean "pick the time again", whatever the exact cause.
RETIME_ERRORS = frozenset(
    {
        "slots_stale",
        "slot_mismatch",
        "no_plan",
        "unknown_reference",
        "window_no_longer_available",
        "fulfilment_plan_stale",
        "fulfilment_plan_unavailable",
        "scheduling_groups_changed",
        "booking_window_group_required",
        "cart_version_conflict",
    }
)
#: Tool refusals whose message is written for the model, not for a customer. Any other refusal
#: carries a domain or API message written for customers, and is shown as it is.
MODEL_FACING_ERRORS = frozenset(
    {
        "missing_argument",
        "invalid_argument",
        "invalid_arguments",
        "unknown_tool",
        "internal_error",
        "confirmation_required",
        "booking_already_open",
        "quote_expired",
        "duplicate_booking",
        *RETIME_ERRORS,
    }
)
#: What a draft booking keeps between messages. `address` survives a restart on purpose.
DRAFT_KEYS = (
    "service",
    "options",
    "option",
    "queue",
    "question",
    "quantity",
    "answers",
    "picked",
    "quote",
    "slots",
    "visit",
    "visit_count",
    "day",
    "part",
    "resume",
)

BROWSE_LINK: JsonObject = {"type": "OPEN_LINK", "label": say.BROWSE_SERVICES, "href": "/catalog"}
MY_BOOKINGS_LINK: JsonObject = {"type": "OPEN_LINK", "label": say.MY_BOOKINGS, "href": "/bookings"}


class Step(StrEnum):
    START = "start"
    MENU = "menu"
    OPTION = "option"
    QUESTION = "question"
    CART = "cart"
    REMOVE = "remove"
    LOGIN = "login"
    ADDRESS = "address"
    DAY = "day"
    PART = "part"
    TIME = "time"
    QUOTE = "quote"
    BOOKED = "booked"


class Kind(StrEnum):
    """What a button stands for."""

    CATEGORY = "category"
    SUBCATEGORY = "subcategory"
    SERVICE = "service"
    OPTION = "option"
    ANSWER = "answer"
    ITEM = "item"
    ADDRESS = "address"
    DAY = "day"
    PART = "part"
    SLOT = "slot"
    COMMAND = "command"


KINDS = frozenset(kind.value for kind in Kind)


class Command(StrEnum):
    RESTART = "restart"
    BROWSE = "browse"
    ADD_MORE = "add_more"
    CHECKOUT = "checkout"
    CART = "cart"
    REMOVE_MENU = "remove_menu"
    LOGGED_IN = "logged_in"
    REFRESH_ADDRESSES = "refresh_addresses"
    CHANGE_ADDRESS = "change_address"
    OTHER_DAY = "other_day"
    CHANGE_TIME = "change_time"
    CONFIRM = "confirm"
    DECLINE = "decline"
    STATUS = "status"
    SKIP = "skip"
    DONE = "done"


@dataclass(frozen=True, slots=True)
class Choice:
    """A button and what it means. A hidden one is matched but not drawn: the price card's own
    "Yes, book it" button sends words the chat must understand without showing them twice."""

    label: str
    kind: str
    value: Any = ""
    hidden: bool = False


@dataclass(slots=True)
class Reply:
    text: str
    actions: list[JsonObject] = field(default_factory=list)


def _command(label: str, command: Command, *, hidden: bool = False) -> Choice:
    return Choice(label, Kind.COMMAND, command.value, hidden)


def _join(*blocks: str) -> str:
    return "\n\n".join(block for block in blocks if block)


def _chip(label: str) -> JsonObject:
    return {"type": "QUICK_REPLY", "label": label, "message": label}


def _fit(choices: Iterable[Choice]) -> list[Choice]:
    """Short, unique labels: a tap is matched by its words, so two buttons never share them."""

    fitted: list[Choice] = []
    seen: set[str] = set()
    for choice in choices:
        label = " ".join(choice.label.split())
        if len(label) > MAX_LABEL:
            label = f"{label[: MAX_LABEL - 1].rstrip()}…"
        unique, number = label, 2
        while match_key(unique) in seen:
            unique, number = f"{label} ({number})", number + 1
        seen.add(match_key(unique))
        fitted.append(replace(choice, label=unique))
    return fitted


def _duration(minutes: object) -> str:
    total = int(cast(int, minutes or 0))
    hours, rest = divmod(total, 60)
    if not hours:
        return f"{rest} min"
    return f"{hours} hr {rest} min" if rest else f"{hours} hr"


def _item_name(service: str, option: str, quantity: int) -> str:
    """Fan repair (Ceiling fan) x 2, or just "Ceiling fan repair" when one name holds the other."""

    service, option = service.strip(), option.strip()
    if not service or service.casefold() in option.casefold():
        name = option or service
    elif not option or option.casefold() in service.casefold():
        name = service
    else:
        name = f"{service} ({option})"
    return f"{name} {_TIMES} {quantity}" if quantity > 1 else name


def _part_of_hour(hour: int | None) -> str | None:
    """The part of the day an hour falls in, by the same hours the booking tools use."""

    if hour is None:
        return None
    return next(
        (part for part, (low, high) in PART_OF_DAY_HOURS.items() if low <= hour < high), None
    )


def _option_pairs(question: JsonObject) -> list[tuple[str, str]]:
    """(label, code) for a SELECT question's options, whichever shape the catalogue stored."""

    pairs: list[tuple[str, str]] = []
    for entry in question.get("options") or []:
        if isinstance(entry, dict):
            code = str(entry.get("code") or entry.get("value") or entry.get("label") or "")
            label = str(entry.get("label") or entry.get("name") or code)
        else:
            code = label = str(entry)
        if code:
            pairs.append((label, code))
    return pairs


class GuidedChat:
    def __init__(self, ctx: ToolContext) -> None:
        self.ctx = ctx
        self.state = cast(JsonObject, ctx.state.setdefault("guided", {}))

    # --- reading a message -------------------------------------------------------------------

    def handle(self, text: str) -> Reply:
        norm = normalise(text)
        if not norm:
            return self._not_understood()
        choice = self._match(norm)
        if choice is not None:
            return self._on_choice(choice)
        readers: tuple[Callable[[str, str], Reply | None], ...] = (
            self._read_answer,
            self._read_intent,
            self._read_search,
        )
        for read in readers:
            reply = read(norm, text)
            if reply is not None:
                return reply
        return self._not_understood()

    def _match(self, norm: str) -> Choice | None:
        choices = self._choices()
        key = match_key(norm)
        for choice in choices:
            if match_key(choice.label) == key:
                return choice
        visible = [choice for choice in choices if not choice.hidden]
        # A number question's buttons are numbers: there "1" is an answer, not "the first button".
        position = None if self._question_kind() in NUMERIC_KINDS else ordinal(norm)
        if position is not None and visible and position <= len(visible):
            return visible[position - 1] if position > 0 else visible[-1]
        if len(key) < MIN_PARTIAL_MATCH:
            return None
        partial = [c for c in visible if starts_a_word(match_key(c.label), key)]
        if len(partial) == 1:
            return partial[0]
        inside = [
            c
            for c in visible
            if len(match_key(c.label)) >= MIN_PARTIAL_MATCH
            and contains_words(key, match_key(c.label))
        ]
        return inside[0] if len(inside) == 1 else None

    def _on_choice(self, choice: Choice) -> Reply:
        value = choice.value
        handlers: dict[str, Callable[[], Reply]] = {
            Kind.CATEGORY: lambda: self._browse(category=str(value)),
            Kind.SUBCATEGORY: lambda: self._browse(subcategory=str(value)),
            Kind.SERVICE: lambda: self._show_service(str(value)),
            Kind.OPTION: lambda: self._pick_option(str(value)),
            Kind.ANSWER: lambda: self._answer(str(value)),
            Kind.ITEM: lambda: self._remove(str(value)),
            Kind.ADDRESS: lambda: self._use_address(cast(JsonObject, value)),
            Kind.DAY: lambda: self._show_times(str(value)),
            Kind.PART: lambda: self._show_times(str(self.state.get("day") or ""), part=str(value)),
            Kind.SLOT: lambda: self._pick_slot(cast(JsonObject, value)),
            Kind.COMMAND: lambda: self._run_command(Command(str(value))),
        }
        return handlers[choice.kind]()

    def _run_command(self, command: Command) -> Reply:
        commands: dict[Command, Callable[[], Reply]] = {
            Command.RESTART: lambda: self._start(say.RESTARTED),
            Command.BROWSE: lambda: self._start(say.SURE),
            Command.ADD_MORE: lambda: self._start(say.ADD_MORE),
            Command.CHECKOUT: self._ask_address,
            Command.CART: self._show_cart,
            Command.REMOVE_MENU: self._remove_menu,
            Command.LOGGED_IN: self._resume_after_login,
            Command.REFRESH_ADDRESSES: self._ask_address,
            Command.CHANGE_ADDRESS: lambda: self._ask_address(choose=True),
            Command.OTHER_DAY: self._ask_day,
            Command.CHANGE_TIME: self._change_time,
            Command.CONFIRM: self._confirm,
            Command.DECLINE: self._decline,
            Command.STATUS: self._status,
            Command.SKIP: lambda: self._record(None),
            Command.DONE: self._finish_picking,
        }
        return commands[command]()

    def _read_answer(self, norm: str, raw: str) -> Reply | None:
        """An answer to the question on screen, typed instead of tapped."""

        readers: dict[str, Callable[[str, str], Reply | None]] = {
            Step.QUESTION: self._read_question,
            Step.QUOTE: lambda n, _raw: self._read_yes_no(n, self._confirm, self._decline),
            Step.CART: lambda n, _raw: self._read_yes_no(n, self._ask_address, None),
            Step.LOGIN: lambda n, _raw: self._read_logged_in(n),
            Step.DAY: lambda n, _raw: self._read_when(n),
            Step.PART: lambda n, _raw: self._read_when(n),
            Step.TIME: lambda n, _raw: self._read_when(n),
        }
        read = readers.get(self._step())
        return read(norm, raw) if read else None

    def _read_yes_no(
        self,
        norm: str,
        on_yes: Callable[[], Reply],
        on_no: Callable[[], Reply] | None,
    ) -> Reply | None:
        answer = yes_or_no(norm)
        if answer is True:
            return on_yes()
        if answer is False and on_no is not None:
            return on_no()
        return None

    def _read_logged_in(self, norm: str) -> Reply | None:
        if yes_or_no(norm) or "logged" in norm or norm in {"done", "signed in"}:
            return self._resume_after_login()
        return None

    def _read_intent(self, norm: str, _raw: str) -> Reply | None:
        intent = detect_intent(norm)
        if intent is None:
            return None
        handlers: dict[Intent, Callable[[], Reply]] = {
            Intent.RESTART: lambda: self._start(say.RESTARTED),
            Intent.STATUS: self._status,
            Intent.MANAGE_BOOKING: lambda: self._help(say.MANAGE),
            Intent.HELP: lambda: self._help(say.HELP),
            Intent.GREETING: self._greet,
            Intent.THANKS: self._thanks,
        }
        return handlers[intent]()

    def _read_search(self, norm: str, raw: str) -> Reply | None:
        wanted = strip_request(norm)
        if not wanted:
            return None
        category = self._category_named(wanted)
        if category:
            return self._browse(category=category)
        terms = search_terms(wanted)
        content = self._tool("search_services", query=" ".join(terms)) if terms else {}
        results = cast(list[JsonObject], content.get("results") or [])
        matches = [r for r in results if names_match(str(r["name"]), terms)] or [
            r for r in results if names_match(str(r["category"]), terms)
        ]
        if matches:
            return self._offer_services(matches, lead=say.FOUND_MANY)
        if self._step() in {Step.START, Step.MENU} and terms:
            return self._start(say.NO_MATCH.format(query=" ".join(raw.split())[:40]), ask=False)
        return None

    def _not_understood(self) -> Reply:
        if self._step() in {Step.START, Step.BOOKED} or not self.state.get("prompt"):
            return self._start(say.NOT_UNDERSTOOD)
        return self._reprompt(f"{say.NOT_UNDERSTOOD} {say.TAP_OPTION}")

    # --- starting and finding a service ------------------------------------------------------

    def _start(self, lead: str = "", *, ask: bool = True) -> Reply:
        for key in DRAFT_KEYS:
            self.state.pop(key, None)
        content = self._tool("browse_catalog")
        categories = cast(list[JsonObject], content.get("categories") or [])
        choices = [
            Choice(str(category["name"]), Kind.CATEGORY, category["slug"])
            for category in categories[:MAX_START_CATEGORIES]
        ]
        if has_open_booking(self.ctx.session):
            choices.append(_command(say.CHECK_STATUS, Command.STATUS))
        body = say.ASK_WHAT if ask else ""
        return self._offer(Step.START, body, choices, lead=lead or say.WELCOME)

    def _greet(self) -> Reply:
        if self._step() in {Step.START, Step.BOOKED} or not self.state.get("prompt"):
            return self._start()
        return self._reprompt(say.HELLO_AGAIN)

    def _thanks(self) -> Reply:
        choices = [_command(say.MAIN_MENU, Command.BROWSE)]
        if has_open_booking(self.ctx.session):
            choices.insert(0, _command(say.CHECK_STATUS, Command.STATUS))
        return self._offer(Step.START, say.YOU_RE_WELCOME, choices)

    def _help(self, text: str) -> Reply:
        return self._offer(
            Step.START,
            text,
            [_command(say.MAIN_MENU, Command.BROWSE)],
            before=[MY_BOOKINGS_LINK],
        )

    def _category_named(self, wanted: str) -> str | None:
        content = self._tool("browse_catalog")
        key = match_key(wanted)
        for category in cast(list[JsonObject], content.get("categories") or []):
            if match_key(str(category["name"])) == key:
                return str(category["slug"])
        return None

    def _browse(self, *, category: str = "", subcategory: str = "") -> Reply:
        content = self._tool("browse_catalog", category=category, subcategory=subcategory)
        if not content.get("ok"):
            return self._problem(content)
        title = str(content.get("title") or "")
        if "subcategories" in content:
            choices = [
                Choice(str(entry["name"]), Kind.SUBCATEGORY, entry["id"])
                for entry in cast(list[JsonObject], content["subcategories"])[:MAX_MENU]
            ]
            choices.append(_command(say.SOMETHING_ELSE, Command.BROWSE))
            return self._offer(Step.MENU, say.PICK_SUBCATEGORY.format(title=title), choices)
        services = cast(list[JsonObject], content.get("services") or [])
        return self._offer_services(services, heading=say.PICK_SERVICE_IN.format(title=title))

    def _offer_services(
        self, services: Sequence[JsonObject], *, lead: str = "", heading: str = say.PICK_SERVICE
    ) -> Reply:
        if len(services) == 1:
            return self._show_service(str(services[0]["service_ref"]))
        choices = [
            Choice(str(service["name"]), Kind.SERVICE, service["service_ref"])
            for service in services[:MAX_MENU]
        ]
        choices.append(_command(say.SOMETHING_ELSE, Command.BROWSE))
        return self._offer(Step.MENU, heading, choices, lead=lead)

    def _show_service(self, service_ref: str) -> Reply:
        content = self._tool("get_service_details", service_ref=service_ref)
        if not content.get("ok"):
            return self._problem(content)
        service = str(content["service"])
        something_else = [_command(say.SOMETHING_ELSE, Command.BROWSE)]
        if not content.get("bookable_in_chat"):
            body = say.BOOK_ON_PAGE.format(service=service)
            return self._offer(Step.MENU, body, something_else, before=list(self.ctx.actions))
        options = cast(list[JsonObject], content.get("options") or [])
        if not options:
            body = say.NOT_BOOKABLE_NOW.format(service=service)
            return self._offer(Step.MENU, body, something_else)
        self.state["service"] = service
        self.state["options"] = {
            str(option["variant_ref"]): {
                "name": option["name"],
                "asks_quantity": bool(option.get("asks_quantity")),
                "questions": option.get("questions") or [],
            }
            for option in options
        }
        policies = self._policy_lines(content)
        if len(options) == 1:
            option = options[0]
            summary = say.ONE_OPTION.format(
                service=service,
                price=option["price"],
                each=say.EACH if option.get("asks_quantity") else "",
                duration=_duration(option.get("duration_minutes")),
            )
            return self._pick_option(str(option["variant_ref"]), lead=_join(summary, policies))
        listing = "\n".join(
            [
                say.OPTIONS_INTRO.format(service=service),
                *(
                    say.OPTION_LINE.format(
                        name=option["name"],
                        price=option["price"],
                        each=say.EACH if option.get("asks_quantity") else "",
                        duration=_duration(option.get("duration_minutes")),
                    )
                    for option in options[:MAX_MENU]
                ),
            ]
        )
        choices = [
            Choice(str(option["name"]), Kind.OPTION, option["variant_ref"])
            for option in options[:MAX_MENU]
        ]
        return self._offer(
            Step.OPTION,
            say.WHICH_OPTION,
            [*choices, *something_else],
            lead=_join(listing, policies),
        )

    @staticmethod
    def _policy_lines(content: JsonObject) -> str:
        included = [str(text).rstrip(" .") for text in content.get("included") or []]
        excluded = [str(text).rstrip(" .") for text in content.get("not_included") or []]
        included, excluded = included[:MAX_POLICIES], excluded[:MAX_POLICIES]
        lines = []
        if included:
            lines.append(say.INCLUDES.format(items="; ".join(included)))
        if excluded:
            lines.append(say.NOT_INCLUDED.format(items="; ".join(excluded)))
        return "\n".join(lines)

    # --- the option's questions --------------------------------------------------------------

    def _pick_option(self, variant_ref: str, *, lead: str = "") -> Reply:
        options = cast(dict[str, JsonObject], self.state.get("options") or {})
        option = options.get(variant_ref)
        if option is None:
            return self._start(say.SOMETHING_CHANGED)
        queue: list[JsonObject] = [{"code": "quantity", "kind": QUANTITY, "required": True}]
        if not option.get("asks_quantity"):
            queue = []
        queue.extend(cast(list[JsonObject], option.get("questions") or []))
        self.state.update(
            option={"ref": variant_ref, "name": option["name"]},
            queue=queue,
            question=0,
            quantity=1,
            answers=[],
            picked=[],
        )
        return self._next_question(lead)

    def _question(self) -> JsonObject | None:
        queue = cast(list[JsonObject], self.state.get("queue") or [])
        index = int(self.state.get("question") or 0)
        return queue[index] if index < len(queue) else None

    def _question_kind(self) -> str | None:
        question = self._question() if self._step() == Step.QUESTION else None
        return str(question.get("kind")) if question else None

    def _next_question(self, lead: str = "") -> Reply:
        question = self._question()
        if question is None:
            return self._add_to_booking(lead)
        body, choices = self._question_prompt(question)
        return self._offer(Step.QUESTION, body, choices, lead=lead)

    def _question_prompt(self, question: JsonObject) -> tuple[str, list[Choice]]:
        kind = str(question.get("kind"))
        asked = str(question.get("prompt") or question.get("label") or "").strip()
        if not asked:
            asked = f"{str(question.get('code') or '').replace('_', ' ').capitalize()}?"
        if kind == QUANTITY:
            numbers = range(1, NUMBER_CHIPS + 1)
            body = say.HOW_MANY.format(maximum=MAX_QUANTITY)
        elif kind == "INTEGER":
            minimum = int(question.get("minimum") or 0)
            numbers = range(minimum, minimum + NUMBER_CHIPS)
            body = asked
        else:
            numbers = range(0)
            body = asked
        choices = [Choice(str(number), Kind.ANSWER, str(number)) for number in numbers]
        if kind == "BOOLEAN":
            choices = [Choice(say.YES, Kind.ANSWER, "yes"), Choice(say.NO, Kind.ANSWER, "no")]
        elif kind in CHOICE_KINDS:
            picked = set(cast(list[str], self.state.get("picked") or []))
            choices = [
                Choice(label, Kind.ANSWER, code)
                for label, code in _option_pairs(question)
                if code not in picked
            ]
            if kind == "MULTI_SELECT":
                body = _join(body, say.PICK_ANY)
                choices.append(_command(say.DONE, Command.DONE))
        elif kind not in NUMERIC_KINDS:
            body = _join(body, say.TYPE_ANSWER)
        if kind != QUANTITY and not question.get("required"):
            choices.append(_command(say.SKIP, Command.SKIP))
        return body, choices

    def _answer(self, value: str) -> Reply:
        question = self._question()
        if question is None:
            return self._start(say.SOMETHING_CHANGED)
        if question.get("kind") != "MULTI_SELECT":
            return self._record(value)
        picked = [*cast(list[str], self.state.get("picked") or []), value]
        self.state["picked"] = picked
        if len(picked) >= len(_option_pairs(question)):
            return self._finish_picking()
        body, choices = self._question_prompt(question)
        return self._offer(Step.QUESTION, body, choices, lead=say.PICK_ONE_MORE)

    def _finish_picking(self) -> Reply:
        picked = cast(list[str], self.state.get("picked") or [])
        question = self._question()
        if question is not None and not picked and question.get("required"):
            return self._reprompt(say.PICK_ANY)
        return self._record(",".join(picked) if picked else None)

    def _record(self, value: object) -> Reply:
        question = self._question()
        if question is None:
            return self._start(say.SOMETHING_CHANGED)
        if question.get("kind") == QUANTITY:
            self.state["quantity"] = int(cast(int, value or 1))
        elif value is not None:
            answers = cast(list[JsonObject], self.state.setdefault("answers", []))
            answers.append({"code": question["code"], "value": str(value)})
        self.state.update(question=int(self.state.get("question") or 0) + 1, picked=[])
        return self._next_question()

    def _read_question(self, norm: str, raw: str) -> Reply | None:
        question = self._question()
        if question is None:
            return None
        readers: dict[str, Callable[[], Reply | None]] = {
            QUANTITY: lambda: self._read_number(question, norm),
            "INTEGER": lambda: self._read_number(question, norm),
            "BOOLEAN": lambda: self._read_boolean(norm),
            "MULTI_SELECT": lambda: self._read_several(question, norm),
            # One of its buttons, or nothing: a typed option was already matched as a button.
            "SELECT": lambda: None,
        }
        read = readers.get(str(question.get("kind")))
        if read is not None:
            return read()
        # A free-text answer is whatever was typed, unless it was "start over".
        if detect_intent(norm) is Intent.RESTART:
            return None
        return self._record(" ".join(raw.split())[:MAX_TEXT_ANSWER])

    def _read_boolean(self, norm: str) -> Reply | None:
        answer = yes_or_no(norm)
        return None if answer is None else self._record("yes" if answer else "no")

    def _read_several(self, question: JsonObject, norm: str) -> Reply | None:
        """Options typed together, "geyser, tap": each one named in the message counts."""

        key = match_key(norm)
        codes = [
            code for label, code in _option_pairs(question) if contains_words(key, match_key(label))
        ]
        if not codes:
            return None
        self.state["picked"] = codes
        return self._finish_picking()

    def _read_number(self, question: JsonObject, norm: str) -> Reply | None:
        number = number_in(norm)
        if number is None:
            return None
        if question.get("kind") == QUANTITY:
            minimum, maximum = 1, MAX_QUANTITY
        else:
            minimum, maximum = int(question.get("minimum") or 0), MAX_INTEGER_ANSWER
        if not minimum <= number <= maximum:
            return self._reprompt(say.NUMBER_RANGE.format(minimum=minimum, maximum=maximum))
        return self._record(number)

    # --- the booking (cart) ------------------------------------------------------------------

    def _add_to_booking(self, lead: str = "") -> Reply:
        if self.ctx.user is None:
            return self._ask_login("add", lead=lead)
        option = cast(JsonObject | None, self.state.get("option"))
        if not option:
            return self._start(say.SOMETHING_CHANGED)
        quantity = int(self.state.get("quantity") or 1)
        content = self._tool(
            "add_service_to_booking",
            variant_ref=option["ref"],
            quantity=quantity,
            answers=self.state.get("answers") or [],
        )
        if not content.get("ok"):
            return self._problem(content)
        item = _item_name(str(self.state.get("service") or ""), str(option["name"]), quantity)
        added = (say.ADDED if content.get("added") else say.ALREADY_ADDED).format(item=item)
        return self._cart_reply(cast(JsonObject, content["booking"]), lead=_join(lead, added))

    def _show_cart(self) -> Reply:
        if self.ctx.user is None:
            return self._ask_login("checkout")
        content = self._tool("view_booking")
        if not content.get("ok"):
            return self._problem(content)
        return self._cart_reply(cast(JsonObject, content["booking"]))

    def _cart_reply(self, booking: JsonObject, *, lead: str = "") -> Reply:
        items = cast(list[JsonObject], booking.get("items") or [])
        if not items:
            return self._start(say.CART_EMPTY)
        listing = ""
        if len(items) > 1:
            lines = [
                say.CART_LINE.format(
                    item=_item_name(str(i["service"]), str(i["option"]), int(i["quantity"])),
                    price=i["price"],
                )
                for i in items
            ]
            listing = "\n".join([say.CART_HEADER, *lines])
        choices = [
            _command(say.PICK_TIME_BUTTON, Command.CHECKOUT),
            _command(say.ADD_ANOTHER, Command.ADD_MORE),
        ]
        if len(items) > 1:
            choices.append(_command(say.REMOVE_A_SERVICE, Command.REMOVE_MENU))
        body = f"{say.FEES_NOTE} {say.CART_NEXT}"
        return self._offer(Step.CART, body, choices, lead=_join(lead, listing))

    def _remove_menu(self) -> Reply:
        content = self._tool("view_booking")
        if not content.get("ok"):
            return self._problem(content)
        items = cast(list[JsonObject], cast(JsonObject, content["booking"]).get("items") or [])
        if not items:
            return self._start(say.CART_EMPTY)
        choices = [
            Choice(
                _item_name(str(i["service"]), str(i["option"]), int(i["quantity"])),
                Kind.ITEM,
                i["item_ref"],
            )
            for i in items
        ]
        choices.append(_command(say.KEEP_EVERYTHING, Command.CART))
        return self._offer(Step.REMOVE, say.WHICH_TO_REMOVE, choices)

    def _remove(self, item_ref: str) -> Reply:
        content = self._tool("remove_from_booking", item_ref=item_ref)
        if not content.get("ok"):
            return self._problem(content)
        return self._cart_reply(cast(JsonObject, content["booking"]), lead=say.REMOVED)

    # --- signing in --------------------------------------------------------------------------

    def _ask_login(self, resume: str, *, lead: str = "") -> Reply:
        self.state["resume"] = resume
        return self._offer(
            Step.LOGIN,
            say.LOGIN_NEEDED,
            [_command(say.LOGGED_IN, Command.LOGGED_IN)],
            lead=lead,
            before=[LOGIN_ACTION],
        )

    def _resume_after_login(self) -> Reply:
        if self.ctx.user is None:
            return self._offer(
                Step.LOGIN,
                say.STILL_SIGNED_OUT,
                [_command(say.LOGGED_IN, Command.LOGGED_IN)],
                before=[LOGIN_ACTION],
            )
        resumers: dict[str, Callable[[], Reply]] = {
            "add": self._add_to_booking,
            "checkout": self._ask_address,
            "status": self._status,
            "confirm": self._confirm,
        }
        return resumers.get(str(self.state.pop("resume", "")), self._start)()

    # --- address -----------------------------------------------------------------------------

    def _ask_address(self, *, choose: bool = False, lead: str = "") -> Reply:
        if self.ctx.user is None:
            return self._ask_login("checkout", lead=lead)
        content = self._tool("list_my_addresses")
        if not content.get("ok"):
            return self._problem(content)
        addresses = cast(list[JsonObject], content.get("addresses") or [])
        added = _command(say.ADDED_ADDRESS, Command.REFRESH_ADDRESSES)
        if not addresses:
            return self._offer(
                Step.ADDRESS, say.NO_ADDRESS, [added], lead=lead, after=[ADD_ADDRESS_ACTION]
            )
        picks = [
            {"ref": a["address_ref"], "label": a["label"], "area": a["area"]} for a in addresses
        ]
        if len(picks) == 1 and not choose:
            only = picks[0]
            said = say.USING_ADDRESS.format(label=only["label"], area=only["area"])
            return self._use_address(only, lead=_join(lead, said))
        labels = [str(pick["label"]) for pick in picks]
        choices = [
            Choice(
                f"{pick['label']} · {pick['area']}"
                if labels.count(str(pick["label"])) > 1
                else str(pick["label"]),
                Kind.ADDRESS,
                pick,
            )
            for pick in picks
        ]
        return self._offer(
            Step.ADDRESS, say.WHERE, [*choices, added], lead=lead, after=[ADD_ADDRESS_ACTION]
        )

    def _use_address(self, address: JsonObject, *, lead: str = "") -> Reply:
        self.state.update(address=address, visit=0, slots=[], day=None)
        return self._ask_day(lead)

    # --- day and time ------------------------------------------------------------------------

    def _calendar(self) -> JsonObject | Reply:
        address = cast(JsonObject | None, self.state.get("address"))
        if not address:
            return self._ask_address()
        content = self._tool("slot_calendar", address_ref=address["ref"])
        if content.get("ok"):
            self.state.update(
                address_id=content["address_id"], cart_version=content["cart_version"]
            )
            return content
        if content.get("error") == "unknown_reference":
            self.state.pop("address", None)
            return self._ask_address(choose=True, lead=say.SOMETHING_CHANGED)
        return self._problem(
            content,
            [
                _command(say.CHANGE_ADDRESS, Command.CHANGE_ADDRESS),
                _command(say.START_OVER, Command.RESTART),
            ],
        )

    def _visit(self, calendar: JsonObject) -> tuple[JsonObject, int, int] | None:
        visits = cast(list[JsonObject], calendar.get("visits") or [])
        if not visits:
            return None
        index = int(self.state.get("visit") or 0)
        if index >= len(visits):
            index = 0
            self.state.update(visit=0, slots=[])
        self.state["visit_count"] = len(visits)
        return visits[index], index, len(visits)

    @staticmethod
    def _day_name(day_iso: str, label: str, *, in_sentence: bool = False) -> str:
        day = date.fromisoformat(day_iso)
        today = timezone.localdate()
        if day == today:
            return say.TODAY.lower() if in_sentence else say.TODAY
        if day == today + timedelta(days=1):
            return say.TOMORROW.lower() if in_sentence else say.TOMORROW
        return label

    def _ask_day(self, lead: str = "") -> Reply:
        calendar = self._calendar()
        if isinstance(calendar, Reply):
            return calendar
        found = self._visit(calendar)
        if found is None:
            return self._start(say.CART_EMPTY)
        visit, index, total = found
        days = cast(list[JsonObject], visit.get("days") or [])[:MAX_DAYS]
        change_address = _command(say.CHANGE_ADDRESS, Command.CHANGE_ADDRESS)
        if not days:
            return self._offer(
                Step.START,
                say.NO_TIMES,
                [change_address, _command(say.MAIN_MENU, Command.BROWSE)],
                lead=lead,
            )
        body = (
            say.WHEN_VISIT.format(number=index + 1, total=total, visit=visit["visit"])
            if total > 1
            else say.WHEN
        )
        choices = [
            Choice(self._day_name(str(d["date"]), str(d["label"])), Kind.DAY, d["date"])
            for d in days
        ]
        return self._offer(Step.DAY, body, [*choices, change_address], lead=lead)

    def _show_times(self, day_iso: str, *, part: str | None = None, lead: str = "") -> Reply:
        calendar = self._calendar()
        if isinstance(calendar, Reply):
            return calendar
        found = self._visit(calendar)
        if found is None:
            return self._start(say.CART_EMPTY)
        visit = found[0]
        days = cast(list[JsonObject], visit.get("days") or [])
        day = next((d for d in days if d["date"] == day_iso), None)
        if day is None:
            return self._ask_day(say.DAY_FULL.format(day=self._full_day_name(day_iso)))
        name = self._day_name(day_iso, str(day["label"]), in_sentence=True)
        slots = cast(list[JsonObject], day["slots"])
        part = part or cast(str | None, self.state.get("part"))
        self.state.update(day=day_iso, part=None)
        if part in PART_OF_DAY_HOURS:
            low, high = PART_OF_DAY_HOURS[part]
            in_part = [s for s in slots if low <= int(s["hour"]) < high]
            if in_part:
                slots = in_part
            else:
                lead = _join(lead, say.PART_FULL.format(part=part))
        elif len(slots) > MAX_TIMES:
            parts = [
                key
                for key, (low, high) in PART_OF_DAY_HOURS.items()
                if any(low <= int(s["hour"]) < high for s in slots)
            ]
            if len(parts) > 1:
                return self._ask_part(parts, name, lead)
        choices = [
            Choice(
                str(slot["time"]),
                Kind.SLOT,
                {
                    "group_key": visit["group_key"],
                    "starts_at": slot["starts_at"],
                    "hour": slot["hour"],
                },
            )
            for slot in slots[:MAX_TIMES]
        ]
        choices.append(_command(say.ANOTHER_DAY, Command.OTHER_DAY))
        return self._offer(Step.TIME, say.PICK_TIME.format(day=name), choices, lead=lead)

    @staticmethod
    def _full_day_name(day_iso: str) -> str:
        day = date.fromisoformat(day_iso)
        return GuidedChat._day_name(day_iso, f"{day:%a} {day.day} {day:%b}", in_sentence=True)

    def _ask_part(self, parts: list[str], day_name: str, lead: str) -> Reply:
        choices = [Choice(say.PARTS_OF_DAY[part], Kind.PART, part) for part in parts]
        choices.append(_command(say.ANOTHER_DAY, Command.OTHER_DAY))
        return self._offer(Step.PART, say.WHICH_PART.format(day=day_name), choices, lead=lead)

    def _read_when(self, norm: str) -> Reply | None:
        """A day, a part of the day or a clock time, typed instead of tapped."""

        day = day_in(norm, today=timezone.localdate())
        hour = hour_in(norm)
        part = part_of_day_in(norm) or _part_of_hour(hour)
        if day is None and part is None:
            return None
        current = cast(str | None, self.state.get("day"))
        if day is None and not (current and self._step() in {Step.PART, Step.TIME}):
            # "Evening" before any day is chosen: kept for whichever day they pick next.
            self.state["part"] = part
            noted = say.PART_NOTED.format(part=say.PARTS_OF_DAY[cast(str, part)])
            return self._ask_day(noted)
        if hour is not None and day is None:
            picked = self._pick_hour(hour)
            if picked is not None:
                return picked
        reply = self._show_times(day.isoformat() if day else cast(str, current), part=part)
        if hour is None:
            return reply
        return self._pick_hour(hour) or Reply(_join(say.TIME_NOT_FREE, reply.text), reply.actions)

    def _pick_hour(self, hour: int) -> Reply | None:
        """The time button that starts at `hour`, if one is on screen."""

        if self._step() != Step.TIME:
            return None
        for choice in self._choices():
            if choice.kind == Kind.SLOT and int(choice.value.get("hour", -1)) == hour:
                return self._pick_slot(cast(JsonObject, choice.value))
        return None

    def _pick_slot(self, slot: JsonObject) -> Reply:
        chosen = [
            s
            for s in cast(list[JsonObject], self.state.get("slots") or [])
            if s["group_key"] != slot["group_key"]
        ]
        self.state["slots"] = [*chosen, slot]
        self.state["visit"] = int(self.state.get("visit") or 0) + 1
        if self.state["visit"] < int(self.state.get("visit_count") or 1):
            return self._ask_day(say.NEXT_VISIT)
        return self._prepare()

    def _change_time(self) -> Reply:
        self.state.update(visit=0, slots=[], day=None)
        return self._ask_day()

    # --- price and booking -------------------------------------------------------------------

    def _prepare(self, lead: str = "") -> Reply:
        address = cast(JsonObject | None, self.state.get("address"))
        slots = cast(list[JsonObject], self.state.get("slots") or [])
        if not address or not slots or "address_id" not in self.state:
            return self._ask_day()
        refs = [
            remember_slot(
                self.ctx,
                group_key=str(slot["group_key"]),
                starts_at=str(slot["starts_at"]),
                address_id=str(self.state["address_id"]),
                cart_version=int(self.state["cart_version"]),
            )
            for slot in slots
        ]
        content = self._tool("prepare_booking", address_ref=address["ref"], slot_refs=refs)
        if not content.get("ok"):
            error = content.get("error")
            if error in RETIME_ERRORS:
                self.state.update(visit=0, slots=[])
                return self._ask_day(
                    say.NO_PROFESSIONAL if error == "no_plan" else say.TIMES_CHANGED
                )
            return self._problem(content)
        self.state["quote"] = content["quote_ref"]
        visits = cast(list[JsonObject], content.get("visits") or [])
        body = say.QUOTE.format(
            when=" and ".join(str(visit["when"]) for visit in visits),
            address=content["address"],
            minutes=content["valid_for_minutes"],
        )
        choices = [
            _command(say.BOOK_IT, Command.CONFIRM, hidden=True),
            _command(say.CHANGE_TIME, Command.CHANGE_TIME),
            _command(say.START_OVER, Command.RESTART),
        ]
        return self._offer(Step.QUOTE, body, choices, lead=lead, before=list(self.ctx.actions))

    def _confirm(self) -> Reply:
        quote = self.state.get("quote")
        if not quote:
            return self._ask_day()
        if self.ctx.user is None:
            return self._ask_login("confirm")
        content = self._tool("confirm_booking", quote_ref=quote)
        if not content.get("ok"):
            return self._confirm_problem(content)
        for key in DRAFT_KEYS:
            self.state.pop(key, None)
        return self._offer(
            Step.BOOKED,
            str(content["summary"]),
            [_command(say.CHECK_STATUS, Command.STATUS)],
            lead=say.BOOKED_LEAD,
            before=list(self.ctx.actions),
        )

    def _confirm_problem(self, content: JsonObject) -> Reply:
        error = content.get("error")
        if error in {"quote_expired", "confirmation_required"}:
            return self._prepare(say.PRICE_REFRESHED if error == "quote_expired" else "")
        if error == "booking_already_open":
            return self._offer(
                Step.BOOKED, say.ONE_AT_A_TIME, [_command(say.CHECK_STATUS, Command.STATUS)]
            )
        if error == "duplicate_booking":
            return self._offer(
                Step.START,
                say.DUPLICATE,
                [_command(say.MAIN_MENU, Command.BROWSE)],
                before=list(self.ctx.actions),
            )
        return self._problem(content)

    def _decline(self) -> Reply:
        choices = [
            _command(say.BOOK_IT, Command.CONFIRM, hidden=True),
            _command(say.CHANGE_TIME, Command.CHANGE_TIME),
            _command(say.START_OVER, Command.RESTART),
        ]
        return self._offer(Step.QUOTE, say.DECLINED, choices)

    def _status(self) -> Reply:
        if self.ctx.user is None:
            return self._ask_login("status")
        content = self._tool("booking_status")
        if not content.get("ok"):
            return self._problem(content)
        if content.get("status") == "none":
            return self._start(say.NO_BOOKING_YET)
        return self._offer(
            Step.BOOKED,
            str(content["summary"]),
            [
                _command(say.CHECK_AGAIN, Command.STATUS),
                _command(say.MAIN_MENU, Command.BROWSE),
            ],
            before=list(self.ctx.actions),
        )

    # --- plumbing ----------------------------------------------------------------------------

    def _tool(self, name: str, **arguments: object) -> JsonObject:
        """Run one booking tool, exactly as the AI agent would, and return its result."""

        self.ctx.actions = []
        call = ToolCall(id=f"guided_{name}", name=name, arguments=dict(arguments))
        return execute_tool(call, self.ctx, registry=GUIDED_TOOLS_BY_NAME).content

    def _problem(self, content: JsonObject, choices: Sequence[Choice] = ()) -> Reply:
        """A tool said no. Say why in customer words and offer the way forward."""

        error = str(content.get("error") or "")
        if error == "login_required":
            return self._ask_login(str(self.state.get("resume") or ""))
        if error in {"unknown_reference", "slots_stale", "slot_mismatch"}:
            return self._start(say.SOMETHING_CHANGED)
        if error == "empty_booking":
            return self._start(say.CART_EMPTY)
        if error == "not_available":
            return self._start(say.NOT_AVAILABLE)
        message = str(content.get("message") or "")
        text = say.OUR_SIDE if error in MODEL_FACING_ERRORS or not message else message
        return self._offer(
            Step.START,
            text,
            list(choices) or [_command(say.START_OVER, Command.RESTART)],
            after=[BROWSE_LINK] if error == "internal_error" else [],
        )

    def _step(self) -> str:
        return str(self.state.get("step") or Step.START)

    def _choices(self) -> list[Choice]:
        return [
            Choice(
                str(entry.get("label", "")),
                str(entry.get("kind", "")),
                entry.get("value", ""),
                bool(entry.get("hidden")),
            )
            for entry in cast(list[JsonObject], self.state.get("choices") or [])
            if isinstance(entry, dict) and entry.get("kind") in KINDS
        ]

    def _offer(
        self,
        step: Step,
        body: str,
        choices: Iterable[Choice] = (),
        *,
        lead: str = "",
        before: Sequence[JsonObject] = (),
        after: Sequence[JsonObject] = (),
    ) -> Reply:
        """Say `lead` and `body`, show the buttons, and remember them for the next message.

        `body` alone is what is asked again when an answer is not understood, so a repeated
        question does not repeat "Done!" or a price list along with it.
        """

        fitted = _fit(choices)
        self.state.update(
            step=step.value,
            prompt=body or lead,
            choices=[
                {"label": c.label, "kind": c.kind, "value": c.value, "hidden": c.hidden}
                for c in fitted
            ],
            before=list(before),
            after=list(after),
        )
        return Reply(_join(lead, body), self._actions(fitted, before, after))

    @staticmethod
    def _actions(
        choices: Sequence[Choice], before: Sequence[JsonObject], after: Sequence[JsonObject]
    ) -> list[JsonObject]:
        chips = [_chip(choice.label) for choice in choices if not choice.hidden]
        return [*before, *chips, *after]

    def _reprompt(self, lead: str) -> Reply:
        prompt = str(self.state.get("prompt") or "")
        if not prompt:
            return self._start(lead)
        before = cast(list[JsonObject], self.state.get("before") or [])
        after = cast(list[JsonObject], self.state.get("after") or [])
        return Reply(_join(lead, prompt), self._actions(self._choices(), before, after))
