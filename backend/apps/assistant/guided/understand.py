"""Reading what a Customer typed without a model: buttons, numbers, yes or no, days, keywords.

Pure functions over text. Nothing here touches the database, so every rule is cheap and has a
unit test. The vocabulary covers English plus the Hindi and Telugu words customers commonly type
in Latin letters; anything it does not recognise falls through to the catalogue search, and then
to a friendly "tap an option" — never to a guess.
"""

import re
import unicodedata
from collections.abc import Callable
from datetime import date, timedelta
from enum import StrEnum

_SPACES = re.compile(r"\s+")
_WORD = re.compile(r"[a-z0-9]+")
#: Plus curly quotes, the ellipsis and the en and em dashes, written as escapes.
_EDGE_PUNCTUATION = " .,!?;:'\"()[]{}*#-\u201c\u201d\u2018\u2019\u2026\u2013\u2014"
#: Longer than this and a message is a sentence, not an answer to a yes-or-no question.
_MAX_ANSWER_WORDS = 6
_MAX_ORDINAL = 30
_MIN_STEM = 4
_MAX_SEARCH_TERMS = 6


def normalise(text: str) -> str:
    """Lower case, one space between words, no punctuation at either end, curly quotes straight."""

    folded = unicodedata.normalize("NFKC", text).casefold().replace("\u2019", "'")
    return _SPACES.sub(" ", folded).strip(_EDGE_PUNCTUATION)


def words(text: str) -> list[str]:
    return _WORD.findall(normalise(text).replace("'", ""))


def match_key(text: str) -> str:
    """What two spellings of a button share: "Yes, book it" and "yes book it" -> "yes book it"."""

    return " ".join(words(text))


def contains_words(text: str, part: str) -> bool:
    """`part` appears in `text` as whole words: "home" is in "my home please", not in "homely"."""

    return bool(re.search(rf"(?<![a-z0-9]){re.escape(part)}(?![a-z0-9])", text))


def starts_a_word(text: str, part: str) -> bool:
    """`part` starts a word of `text`: "split" starts "split ac service"."""

    return bool(re.search(rf"(?<![a-z0-9]){re.escape(part)}", text))


def _has_phrase(text: str, phrases: tuple[str, ...]) -> bool:
    return any(contains_words(text, phrase) for phrase in phrases)


# --- what the message is about ---------------------------------------------------------------


class Intent(StrEnum):
    RESTART = "restart"
    STATUS = "status"
    MANAGE_BOOKING = "manage_booking"
    HELP = "help"
    GREETING = "greeting"
    THANKS = "thanks"


#: Whole messages that mean "start again". Single words count only on their own, so "home
#: cleaning" is a search, not a restart.
_RESTART_ALONE = frozenset(
    {"menu", "home", "restart", "reset", "start", "back", "go back", "cancel", "exit", "quit"}
)
_RESTART = (
    "start over",
    "start again",
    "begin again",
    "main menu",
    "new booking",
    "book something else",
    "back to start",
)
_STATUS = (
    "status",
    "booking status",
    "my booking",
    "track",
    "i paid",
    "i have paid",
    "paid",
    "payment done",
    "payment status",
    "where is my",
    "when will",
    "kab aayega",
    "kab ayega",
)
_MANAGE = (
    "cancel my",
    "cancel booking",
    "cancel the booking",
    "change my booking",
    "reschedule",
    "refund",
    "postpone",
)
#: "help" alone asks for help; "help me find a plumber" is a search, so plain "help" is not here.
_HELP = (
    "support",
    "customer care",
    "customer service",
    "agent",
    "human",
    "talk to",
    "speak to",
    "call me",
    "complaint",
    "complain",
    "contact",
)
_GREETING_WORDS = frozenset(
    {
        "hi",
        "hii",
        "hiii",
        "hello",
        "helo",
        "hey",
        "heyy",
        "namaste",
        "namaskar",
        "namaskaram",
        "good",
        "morning",
        "afternoon",
        "evening",
        "there",
        "sir",
        "madam",
        "ji",
        "bro",
        "anna",
        "bhaiya",
        "vanakkam",
    }
)
_THANKS_CORE = frozenset(
    {"thanks", "thank", "thx", "ty", "dhanyavad", "dhanyawad", "shukriya", "dhanyavadalu"}
)
_THANKS_WORDS = _THANKS_CORE | frozenset(
    {"you", "ok", "okay", "great", "super", "nice", "so", "much", "very", "a", "lot"}
)
_HELP_ALONE = frozenset({"help", "help me", "need help", "i need help", "help please"})


#: Checked in this order; the first that applies wins. Each gets the normalised text and its words.
_INTENT_RULES: tuple[tuple[Intent, Callable[[str, set[str]], bool]], ...] = (
    (Intent.RESTART, lambda norm, _tokens: norm in _RESTART_ALONE or _has_phrase(norm, _RESTART)),
    (Intent.MANAGE_BOOKING, lambda norm, _tokens: _has_phrase(norm, _MANAGE)),
    (
        Intent.STATUS,
        lambda norm, tokens: _has_phrase(norm, _STATUS) and len(tokens) <= _MAX_ANSWER_WORDS,
    ),
    (Intent.HELP, lambda norm, _tokens: norm in _HELP_ALONE or _has_phrase(norm, _HELP)),
    (Intent.GREETING, lambda _norm, tokens: tokens <= _GREETING_WORDS),
    (Intent.THANKS, lambda _norm, tokens: tokens <= _THANKS_WORDS and bool(tokens & _THANKS_CORE)),
)


def detect_intent(text: str) -> Intent | None:
    """A message that is about the chat or a booking rather than a service to find."""

    norm = normalise(text)
    tokens = set(words(norm))
    if not tokens:
        return None
    return next((intent for intent, applies in _INTENT_RULES if applies(norm, tokens)), None)


# --- answers to a question -------------------------------------------------------------------

_YES = frozenset(
    {
        "yes",
        "y",
        "yeah",
        "yea",
        "yep",
        "yup",
        "ok",
        "okay",
        "okk",
        "sure",
        "confirm",
        "confirmed",
        "proceed",
        "correct",
        "haan",
        "han",
        "haa",
        "ha",
        "hanji",
        "haanji",
        "avunu",
        "sare",
        "sari",
    }
)
_YES_PHRASES = ("book it", "go ahead", "book now", "theek hai", "thik hai", "do it")
_NO = frozenset(
    {"no", "n", "nope", "nah", "nahi", "nahin", "na", "vaddu", "ledu", "cancel", "stop", "dont"}
)
_NO_PHRASES = ("not now", "don't", "do not", "not yet", "later")


def yes_or_no(text: str) -> bool | None:
    """True for yes, False for no, None for anything that is neither."""

    norm = normalise(text)
    tokens = words(norm)
    if not tokens or len(tokens) > _MAX_ANSWER_WORDS:
        return None
    if set(tokens) & _NO or _has_phrase(norm, _NO_PHRASES):
        return False
    if set(tokens) & _YES or _has_phrase(norm, _YES_PHRASES):
        return True
    return None


_NUMBER_WORDS = {
    "one": 1,
    "two": 2,
    "three": 3,
    "four": 4,
    "five": 5,
    "six": 6,
    "seven": 7,
    "eight": 8,
    "nine": 9,
    "ten": 10,
    "ek": 1,
    "teen": 3,
    "char": 4,
    "chaar": 4,
    "paanch": 5,
    "panch": 5,
}


def number_in(text: str) -> int | None:
    """The first whole number in the message, as digits or a word: "3", "three", "teen"."""

    tokens = words(text)
    for token in tokens:
        if token.isdigit() and len(token) <= 3:  # noqa: PLR2004 - "999" is the longest answer
            return int(token)
    for token in tokens:
        if token in _NUMBER_WORDS:
            return _NUMBER_WORDS[token]
    return None


_ORDINALS = {
    "first": 1,
    "1st": 1,
    "second": 2,
    "2nd": 2,
    "third": 3,
    "3rd": 3,
    "fourth": 4,
    "4th": 4,
    "fifth": 5,
    "5th": 5,
    "sixth": 6,
    "6th": 6,
    "last": -1,
}
_ORDINAL_FILLER = frozenset({"option", "number", "no", "the", "one", "choice", "pick", "select"})


def ordinal(text: str) -> int | None:
    """ "2", "option 2", "the second one" -> 2; "last" -> -1. None unless that is all it says."""

    tokens = [token for token in words(text) if token not in _ORDINAL_FILLER]
    if len(tokens) != 1:
        return None
    token = tokens[0]
    if token.isdigit():
        number = int(token)
        return number if 1 <= number <= _MAX_ORDINAL else None
    return _ORDINALS.get(token)


# --- days and times --------------------------------------------------------------------------

_WEEKDAYS = {
    "monday": 0,
    "mon": 0,
    "somvar": 0,
    "tuesday": 1,
    "tue": 1,
    "tues": 1,
    "mangalvar": 1,
    "wednesday": 2,
    "wed": 2,
    "budhvar": 2,
    "thursday": 3,
    "thu": 3,
    "thur": 3,
    "thurs": 3,
    "guruvar": 3,
    "friday": 4,
    "fri": 4,
    "shukravar": 4,
    "saturday": 5,
    "sat": 5,
    "shanivar": 5,
    "sunday": 6,
    "sun": 6,
    "ravivar": 6,
}
_TODAY = frozenset({"today", "aaj", "ivala", "eeroju", "now", "asap"})
_TOMORROW = frozenset({"tomorrow", "tmrw", "tmr", "tomorow", "kal", "repu"})
_DAY_AFTER = ("day after tomorrow", "parso", "ellundi")


def day_in(text: str, *, today: date) -> date | None:
    """The day a message names, relative to `today`: "tomorrow", "kal", "saturday", "aaj"."""

    norm = normalise(text)
    tokens = set(words(norm))
    if _has_phrase(norm, _DAY_AFTER):
        return today + timedelta(days=2)
    if tokens & _TOMORROW:
        return today + timedelta(days=1)
    if tokens & _TODAY:
        return today
    for token in words(norm):
        if token in _WEEKDAYS:
            return today + timedelta(days=(_WEEKDAYS[token] - today.weekday()) % 7)
    return None


_PARTS_OF_DAY = {
    "morning": "morning",
    "subah": "morning",
    "udayam": "morning",
    "afternoon": "afternoon",
    "noon": "afternoon",
    "dopahar": "afternoon",
    "lunch": "afternoon",
    "madhyanam": "afternoon",
    "evening": "evening",
    "shaam": "evening",
    "sham": "evening",
    "night": "evening",
    "raat": "evening",
    "sayantram": "evening",
}


_CLOCK = re.compile(r"(?<![0-9])([0-9]{1,2})(?:[:.]([0-9]{2}))?\s*(am|pm)?(?![0-9])")
_NOON = 12
_LAST_HOUR = 23
#: "at 5" for a home visit means 5 pm: nobody books a plumber for 5 in the morning.
_LATEST_HOUR_READ_AS_PM = 7


def hour_in(text: str) -> int | None:
    """The hour of day a message names: "10 am" -> 10, "5 pm" -> 17, "at 5" -> 17, "17:30" -> 17."""

    match = _CLOCK.search(normalise(text))
    if match is None:
        return None
    hour, meridiem = int(match.group(1)), match.group(3)
    if hour > _LAST_HOUR or (meridiem and not 1 <= hour <= _NOON):
        return None
    if meridiem == "pm" and hour < _NOON:
        return hour + _NOON
    if meridiem == "am" and hour == _NOON:
        return 0
    if meridiem is None and 1 <= hour <= _LATEST_HOUR_READ_AS_PM:
        return hour + _NOON
    return hour


def part_of_day_in(text: str) -> str | None:
    """The part of the day a message names, in any of the words above, as "morning",
    "afternoon" or "evening"."""

    for token in words(text):
        if token in _PARTS_OF_DAY:
            return _PARTS_OF_DAY[token]
    return None


# --- searching the catalogue -----------------------------------------------------------------

_REQUEST_PREFIXES = (
    "i am looking for",
    "i'm looking for",
    "looking for",
    "i need",
    "i want",
    "i would like",
    "need",
    "want",
    "book",
    "show me",
    "show",
)
#: One string split into words: a 170-word list literal would bury the words in quotes.
_STOPWORDS = frozenset(
    """
    i im me my mine we us our you your a an the to for of in on at is are am was be been it its
    this that there here and or with from by as so very too also just please pls plz kindly need
    needs needed want wanted wants looking look require required get got some someone somebody
    any anyone can could would will do does did done not no dont cant isnt working work works
    broken damaged problem problems issue issues help book booking booked home house flat today
    tomorrow now asap urgent urgently immediately morning evening afternoon night hi hello hey sir
    madam bro bhai bhaiya anna ji hai hain ho hota hoga nahi nahin na kar karo karna karwana
    karvana raha rahi rahe rha rhi chahiye chahie chaiye mera meri mere mujhe humko hamara ka ki
    ke ko se mein main aur bhi kuch koi jaldi abhi aaj kal kharab band chal chalta gaya gayi
    hogaya wala wali thik theek naaku naku kavali kaavali ledu undi cheyali cheyyali cheyandi
    emaina oka mana am pm
    """.split()  # noqa: SIM905
)
#: Words customers type for things the catalogue names differently. Each maps to the catalogue
#: words to search for; a short stem such as "plumb" finds both "plumber" and "plumbing".
_SYNONYMS: dict[str, tuple[str, ...]] = {
    "plumber": ("plumb",),
    "plumbing": ("plumb",),
    "electrician": ("electric",),
    "electrical": ("electric",),
    "bijli": ("electric",),
    "current": ("electric",),
    "wireman": ("electric", "wiring"),
    "pankha": ("fan",),
    "pankhe": ("fan",),
    "nal": ("tap",),
    "nalka": ("tap",),
    "safai": ("clean",),
    "saaf": ("clean",),
    "cleaner": ("clean",),
    "cleaning": ("clean",),
    "maid": ("clean", "maid"),
    "painter": ("paint",),
    "painting": ("paint",),
    "rang": ("paint",),
    "carpenter": ("carpent",),
    "furniture": ("furniture", "carpent"),
    "fridge": ("fridge", "refrigerat"),
    "refrigerator": ("fridge", "refrigerat"),
    "aircon": ("ac",),
    "airconditioner": ("ac",),
    "geysar": ("geyser",),
    "heater": ("geyser", "heater"),
    "tv": ("tv", "television"),
    "television": ("tv", "television"),
    "cockroach": ("pest",),
    "cockroaches": ("pest",),
    "termite": ("pest",),
    "termites": ("pest",),
    "keede": ("pest",),
    "mosquito": ("pest",),
    "washing": ("wash",),
}
_SUFFIXES = ("ation", "ing", "ers", "er", "es", "s")


def strip_request(text: str) -> str:
    """ "I need AC repair please" -> "ac repair please": the words that name the thing."""

    norm = normalise(text)
    for prefix in _REQUEST_PREFIXES:
        if norm == prefix:
            return ""
        if norm.startswith(f"{prefix} "):
            return norm[len(prefix) + 1 :].strip(_EDGE_PUNCTUATION)
    return norm


def _stem(token: str) -> str:
    for suffix in _SUFFIXES:
        if token.endswith(suffix) and len(token) - len(suffix) >= _MIN_STEM:
            return token[: -len(suffix)]
    return token


def search_terms(text: str) -> list[str]:
    """Catalogue keywords for a message: fillers dropped, synonyms mapped, endings trimmed."""

    terms: list[str] = []
    for token in words(text):
        if token in _STOPWORDS or len(token) < 2:  # noqa: PLR2004 - "ac" and "tv" are words
            continue
        for term in _SYNONYMS.get(token) or (_stem(token),):
            if term not in terms:
                terms.append(term)
    return terms[:_MAX_SEARCH_TERMS]


def names_match(name: str, terms: list[str]) -> bool:
    """A term starts a word of `name`: "ac" matches "AC repair", not "Tap replacement"."""

    key = match_key(name)
    return any(starts_a_word(key, term) for term in terms)
