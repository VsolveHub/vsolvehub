"""The floors a room can be on: one fixed list, picked from, never typed.

``FLOOR_NAMES`` is the whole list, in building order. Partner apps show only these as taps and
the server accepts only these, so one floor is always spelled one way and the guests' floor
filter never misses a room. ``standard_floor`` maps older or API spellings ("Floor 1", "G")
onto the list; anything it cannot place is refused.

The rest of this note describes how ``standard_floor`` reads a spelling.

Hosts name floors freely ("Floor 1", "1 floor", "first floor", "1st Flr", "G", "B1"). Stored
as typed, those would be different floors: the host's Rooms page would split one floor into
several groups, and the guests' floor filter would miss rooms. Every floor name is stored in
its standard form instead:

- numbered floors as "1st floor", "2nd floor", ... (words and digits alike);
- "Ground floor", "Lower ground floor", "Upper ground floor";
- "Basement", "Basement 2", ...; "Terrace" for terrace, roof and rooftop;
- anything else ("Mezzanine", "Annexe") trimmed, single-spaced, first letter capitalised.

The website and both apps apply the same rule while the host types, so what they see is what
is saved. Keep ``frontend/**/room-management-model.ts`` ``standardFloor`` in step.
"""

from __future__ import annotations

import re

MAX_NUMBERED_FLOOR = 200
#: The highest numbered floor offered. Taller buildings are rare enough for a later change.
TOP_FLOOR = 50

_WORD_NUMBERS = {
    word: index
    for index, words in enumerate(
        (
            ("zero",),
            ("one", "first"),
            ("two", "second"),
            ("three", "third"),
            ("four", "fourth"),
            ("five", "fifth"),
            ("six", "sixth"),
            ("seven", "seventh"),
            ("eight", "eighth"),
            ("nine", "ninth"),
            ("ten", "tenth"),
            ("eleven", "eleventh"),
            ("twelve", "twelfth"),
            ("thirteen", "thirteenth"),
            ("fourteen", "fourteenth"),
            ("fifteen", "fifteenth"),
            ("sixteen", "sixteenth"),
            ("seventeen", "seventeenth"),
            ("eighteen", "eighteenth"),
            ("nineteen", "nineteenth"),
            ("twenty", "twentieth"),
        )
    )
    for word in words
}
_FLOOR_WORDS = r"(?:floor|flr|fl|level|lvl|storey|story)"
_NUMBERED = re.compile(
    rf"^(?:{_FLOOR_WORDS}\s*(?:no\.?|number|#)?\s*)?"
    r"(?P<n>\d{1,3}|[a-z]+)\s*(?:st|nd|rd|th)?"
    rf"(?:\s*{_FLOOR_WORDS})?$"
)
_GROUND = {"g", "gf", "grd", "ground", "ground floor", "ground level", "g floor", "gr"}
_LOWER_GROUND = {"lg", "lgf", "lower ground", "lower ground floor"}
_UPPER_GROUND = {"ug", "ugf", "upper ground", "upper ground floor"}
_TERRACE = {"terrace", "roof", "rooftop", "roof top", "terrace floor", "roof floor"}
#: Fixed spellings for the floors that have names rather than numbers.
_NAMED = {
    **dict.fromkeys(_GROUND, "Ground floor"),
    **dict.fromkeys(_LOWER_GROUND, "Lower ground floor"),
    **dict.fromkeys(_UPPER_GROUND, "Upper ground floor"),
    **dict.fromkeys(_TERRACE, "Terrace"),
}
_BASEMENT = re.compile(r"^(?:b|basement|cellar)\s*(?P<n>\d{0,2})(?:\s*floor)?$")


_TEENS = range(11, 14)


def ordinal(number: int) -> str:
    if number % 100 in _TEENS:
        return f"{number}th"
    return f"{number}{ {1: 'st', 2: 'nd', 3: 'rd'}.get(number % 10, 'th') }"


def standard_floor(name: str) -> str:
    """The one spelling of the floor a host typed; "" stays "" (no floor)."""
    cleaned = " ".join(str(name).replace("-", " ").split()).strip(" .,")
    if not cleaned:
        return ""
    key = cleaned.casefold()
    named = _NAMED.get(key) or _basement(key) or _numbered(key)
    return named or cleaned[0].upper() + cleaned[1:]


def _basement(key: str) -> str | None:
    match = _BASEMENT.match(key)
    if not match:
        return None
    level = int(match["n"] or 1)
    return "Basement" if level <= 1 else f"Basement {level}"


def _numbered(key: str) -> str | None:
    match = _NUMBERED.match(key)
    if not match:
        return None
    token = match["n"]
    number = int(token) if token.isdigit() else _WORD_NUMBERS.get(token)
    if number is None or number > MAX_NUMBERED_FLOOR:
        return None
    return "Ground floor" if number == 0 else f"{ordinal(number)} floor"


#: Every floor a room can be on, lowest first.
FLOOR_NAMES: tuple[str, ...] = (
    "Basement 2",
    "Basement",
    "Lower ground floor",
    "Ground floor",
    "Upper ground floor",
    *(f"{ordinal(number)} floor" for number in range(1, TOP_FLOOR + 1)),
    "Terrace",
)
_FLOOR_ORDER = {name: index for index, name in enumerate(FLOOR_NAMES)}


def listed_floor(name: str) -> str | None:
    """The listed floor ``name`` means, or None when it is not one of them."""
    floor = standard_floor(name)
    return floor if floor in _FLOOR_ORDER else None


def in_building_order(floors: list[str]) -> list[str]:
    return sorted(floors, key=lambda floor: _FLOOR_ORDER.get(floor, len(_FLOOR_ORDER)))
