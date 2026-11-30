"""Reading typed text without a model: pure functions, so every rule is pinned here."""

from datetime import date

import pytest

from apps.assistant.guided.understand import (
    Intent,
    day_in,
    detect_intent,
    hour_in,
    match_key,
    names_match,
    number_in,
    ordinal,
    part_of_day_in,
    search_terms,
    strip_request,
    yes_or_no,
)

# A Thursday.
TODAY = date(2026, 11, 26)


@pytest.mark.parametrize(
    ("text", "intent"),
    [
        ("start over", Intent.RESTART),
        ("Menu", Intent.RESTART),
        ("cancel", Intent.RESTART),
        ("I want to cancel my booking", Intent.MANAGE_BOOKING),
        ("refund please", Intent.MANAGE_BOOKING),
        ("booking status?", Intent.STATUS),
        ("I paid", Intent.STATUS),
        ("help", Intent.HELP),
        ("talk to customer care", Intent.HELP),
        ("Hi!", Intent.GREETING),
        ("good morning sir", Intent.GREETING),
        ("thank you so much", Intent.THANKS),
        ("ok thanks", Intent.THANKS),
        ("home cleaning", None),
        ("help me find a plumber", None),
        ("ok", None),
        ("", None),
    ],
)
def test_intents_are_read_only_when_the_message_is_about_the_chat(
    text: str, intent: Intent | None
) -> None:
    assert detect_intent(text) == intent


@pytest.mark.parametrize(
    ("text", "answer"),
    [
        ("yes", True),
        ("Haan", True),
        ("ok go ahead", True),
        ("Yes, book it", True),
        ("avunu", True),
        ("no", False),
        ("nahi", False),
        ("not now", False),
        ("I don't want it", False),
        ("cancel", False),
        ("maybe", None),
        ("yes but first tell me what the price includes for the visit", None),
    ],
)
def test_yes_or_no(text: str, answer: bool | None) -> None:
    assert yes_or_no(text) is answer


@pytest.mark.parametrize(
    ("text", "number"),
    [("3", 3), ("I need 2 fans", 2), ("three", 3), ("teen", 3), ("none", None), ("1000", None)],
)
def test_numbers_in_digits_or_words(text: str, number: int | None) -> None:
    assert number_in(text) == number


@pytest.mark.parametrize(
    ("text", "position"),
    [("2", 2), ("option 2", 2), ("the second one", 2), ("last", -1), ("2 fans", None), ("0", None)],
)
def test_ordinals_only_when_that_is_all_the_message_says(text: str, position: int | None) -> None:
    assert ordinal(text) == position


@pytest.mark.parametrize(
    ("text", "day"),
    [
        ("today", TODAY),
        ("aaj", TODAY),
        ("tomorrow evening", date(2026, 11, 27)),
        ("kal", date(2026, 11, 27)),
        ("day after tomorrow", date(2026, 11, 28)),
        ("saturday", date(2026, 11, 28)),
        ("Thursday", TODAY),
        ("monday morning", date(2026, 11, 30)),
        ("10 am", None),
    ],
)
def test_days_relative_to_today(text: str, day: date | None) -> None:
    assert day_in(text, today=TODAY) == day


@pytest.mark.parametrize(
    ("text", "hour"),
    [
        ("10 am", 10),
        ("5 pm", 17),
        ("at 5", 17),
        ("17:30", 17),
        ("12 pm", 12),
        ("12 am", 0),
        ("9", 9),
        ("25", None),
        ("13 pm", None),
        ("evening", None),
    ],
)
def test_clock_times(text: str, hour: int | None) -> None:
    assert hour_in(text) == hour


@pytest.mark.parametrize(
    ("text", "part"),
    [("morning", "morning"), ("shaam ko", "evening"), ("after lunch", "afternoon"), ("now", None)],
)
def test_parts_of_the_day(text: str, part: str | None) -> None:
    assert part_of_day_in(text) == part


def test_a_request_is_reduced_to_the_words_that_name_the_thing() -> None:
    assert strip_request("I need AC repair please!") == "ac repair please"
    assert strip_request("Electrician") == "electrician"
    assert strip_request("i need") == ""


@pytest.mark.parametrize(
    ("text", "terms"),
    [
        ("mera AC kharab hai", ["ac"]),
        ("need a plumber for my bathroom tap", ["plumb", "bathroom", "tap"]),
        ("pankha not working", ["fan"]),
        ("home cleaning", ["clean"]),
        ("fridge repairs", ["fridge", "refrigerat", "repair"]),
        ("switches installation", ["switch", "install"]),
        ("please help", []),
    ],
)
def test_search_terms_drop_fillers_and_map_synonyms(text: str, terms: list[str]) -> None:
    assert search_terms(text) == terms


def test_a_search_term_must_start_a_word_of_the_name() -> None:
    assert names_match("AC Repair", ["ac"])
    assert not names_match("Tap replacement", ["ac"])
    assert names_match("Plumbing", ["plumb"])


def test_buttons_match_however_they_are_punctuated() -> None:
    assert match_key("Yes, book it") == match_key("yes book it") == "yes book it"
    assert match_key("  Home · Madhapur ") == "home madhapur"
