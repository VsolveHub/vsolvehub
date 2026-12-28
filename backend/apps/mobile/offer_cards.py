"""The offer card the partner app draws for each kind of job offer (partner app 1.5.3 and later).

The phone shows a different card for each kind of offer: over the lock screen (full screen) and,
while the Partner uses another app, as a floating card at the bottom of the screen. It draws them
from `data["card"]` on the offer's push. The server formats every string here (money, dates,
distances, counts) so a card reads the same as the app's own screens, and a wording fix needs no
app release. The phone keeps only the layout and the button words.

What goes on a card:

- Never the customer's name, phone or street. A home-service card names the approximate area
  only; the enquiry's needs are the customer's tap answers only (option labels), never typed text.
- A ride card carries no address either (`apps.rides.notify` keeps places off every push): it
  reads "Pickup" and "Drop" with the distances; the captain's offer screen names the places.

Every builder returns only the keys with a real value, plus `v` and `kind`. A card larger than
`CARD_MAX_BYTES` is left off the push (`fits_on_push`): the phone then draws its plain layout
from the push's title and body, as builds before 1.5.3 always do.
"""

import json
from collections.abc import Iterable, Sequence
from datetime import date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from django.conf import settings

__all__ = [
    "CARD_MAX_BYTES",
    "attach_card",
    "crew_card",
    "enquiry_card",
    "fits_on_push",
    "job_card",
    "money",
    "ride_card",
    "visit_card",
]

#: The card's own version. The phone draws only versions it knows and falls back to its plain
#: layout for any other, so a new shape never breaks an older build.
CARD_VERSION = 1

#: A push's data travels in one FCM message, capped at 4 KB with the title, body and OneSignal's
#: own keys. A card is usually 400 to 900 bytes; this bound keeps room for the rest.
CARD_MAX_BYTES = 1800

#: Lists on a card stay short: the card is read in seconds, the offer screen has the rest.
_MAX_LINES = 3
_MAX_TAGS = 3

_LAKH = 100_000_00
_CRORE = 100 * _LAKH
_LAST_GROUP_DIGITS = 3
_PAIR_DIGITS = 2
_MINUTES_PER_HOUR = 60
_TWO_HOURS = 120
_KM = 1000

#: The en dash between two dates or amounts, and the times sign before a quantity.
_DASH = " \u2013 "
_TIMES = "\u00d7 "


def _zone() -> ZoneInfo:
    return ZoneInfo(settings.TIME_ZONE)


def _group(whole: int) -> str:
    """Indian digit grouping: 12,34,567 rather than 1,234,567."""

    text = str(whole)
    if len(text) <= _LAST_GROUP_DIGITS:
        return text
    head, tail = text[:-_LAST_GROUP_DIGITS], text[-_LAST_GROUP_DIGITS:]
    groups: list[str] = []
    while len(head) > _PAIR_DIGITS:
        head, pair = head[:-_PAIR_DIGITS], head[-_PAIR_DIGITS:]
        groups.insert(0, pair)
    if head:
        groups.insert(0, head)
    return ",".join([*groups, tail])


def money(paise: int) -> str:
    """₹6,000, or ₹63.20 when there are paise: as the app's own `formatMoney` reads."""

    whole, rest = divmod(abs(paise), 100)
    sign = "-" if paise < 0 else ""
    return f"{sign}₹{_group(whole)}" + (f".{rest:02d}" if rest else "")


def _short_number(value: float) -> str:
    """2 or 3.5: one decimal only when it says something."""

    rounded = round(value, 1)
    return str(int(rounded)) if rounded == int(rounded) else f"{rounded:.1f}"


def _budget_amount(paise: int) -> tuple[str, str]:
    """A budget figure and its unit: ("2", "lakh"), ("1.2", "crore") or ("₹40,000", "")."""

    if paise >= _CRORE:
        return _short_number(paise / _CRORE), "crore"
    if paise >= _LAKH:
        return _short_number(paise / _LAKH), "lakh"
    return money(paise - paise % 100), ""


def budget_band(min_paise: int | None, max_paise: int | None) -> str:
    """₹2 to 3.5 lakh (with an en dash), From ₹2 lakh, Up to ₹80,000; blank for no budget."""

    low = _budget_amount(min_paise) if min_paise else None
    high = _budget_amount(max_paise) if max_paise else None

    def spoken(figure: tuple[str, str]) -> str:
        number, unit = figure
        return f"₹{number} {unit}" if unit else number

    if low and high:
        if low[1] and low[1] == high[1]:
            return f"₹{low[0]}{_DASH}{high[0]} {high[1]}"
        return f"{spoken(low)}{_DASH}{spoken(high)}"
    if low:
        return f"From {spoken(low)}"
    if high:
        return f"Up to {spoken(high)}"
    return ""


def _day(moment: date, today: date) -> str:
    if moment == today:
        return "Today"
    if moment == today + timedelta(days=1):
        return "Tomorrow"
    return f"{moment:%a} {moment.day} {moment:%b}"


def _clock(moment: datetime, *, short: bool) -> str:
    """9:00 AM; 9 AM when `short` and on the hour."""

    hour = moment.hour % 12 or 12
    half = "AM" if moment.hour < 12 else "PM"  # noqa: PLR2004 - noon
    if short and moment.minute == 0:
        return f"{hour} {half}"
    return f"{hour}:{moment.minute:02d} {half}"


def when(moment: datetime, *, now: datetime, short: bool = False, joiner: str = " · ") -> str:
    """Tue 29 Dec · 9:00 AM (Today or Tomorrow when it is), in the platform's time zone."""

    local = moment.astimezone(_zone())
    today = now.astimezone(_zone()).date()
    return f"{_day(local.date(), today)}{joiner}{_clock(local, short=short)}"


def day_of(value: date, *, now: datetime) -> str:
    return _day(value, now.astimezone(_zone()).date())


def duration(minutes: int) -> str:
    """45 min, 90 min, 1 hour, 3 hours, 2 h 30 min."""

    if minutes <= 0:
        return ""
    hours, rest = divmod(minutes, _MINUTES_PER_HOUR)
    if rest == 0:
        return f"{hours} hour" if hours == 1 else f"{hours} hours"
    if minutes < _TWO_HOURS:
        return f"{minutes} min"
    return f"{hours} h {rest} min"


def km(metres: int) -> str:
    return f"{metres / _KM:.1f} km"


def km_whole(value: int | None) -> str:
    """40 km: a package or a trip length in whole km."""

    return f"{value} km" if value else ""


def _row(icon: str, text: str, sub: str = "") -> dict[str, str] | None:
    if not text:
        return None
    row = {"icon": icon, "text": text}
    if sub:
        row["sub"] = sub
    return row


def _join(*parts: str, joiner: str = " · ") -> str:
    return joiner.join(part for part in parts if part)


def _card(kind: str, label: str, **fields: object) -> dict[str, Any]:
    """The card with its version, kind and heading, and only the fields that carry a value."""

    card: dict[str, Any] = {"v": CARD_VERSION, "kind": kind, "label": label}
    for name, value in fields.items():
        if isinstance(value, list):
            items = [item for item in value if item]
            if items:
                card[name] = items
        elif isinstance(value, str) and value:
            card[name] = value
    return card


def _line(text: str, value: str) -> dict[str, str]:
    """One line of a job's work or a crew's roles: the name, and on the right its count."""

    line = {"text": text}
    if value:
        line["value"] = value
    return line


def _limited(lines: Sequence[dict[str, str]], limit: int) -> list[dict[str, str]]:
    """At most `limit` lines; the last one says how many more there are."""

    if len(lines) <= limit:
        return list(lines)
    return [*lines[: limit - 1], _line(f"+ {len(lines) - limit + 1} more", "")]


def fits_on_push(card: dict[str, Any]) -> bool:
    return len(json.dumps(card, ensure_ascii=False).encode()) <= CARD_MAX_BYTES


def attach_card(context: dict[str, Any], card: dict[str, Any]) -> None:
    """Put `card` on an offer's push context, unless it is too large to travel on the push."""

    if fits_on_push(card):
        context["card"] = card


def visit_card(
    *,
    service: str,
    area: str,
    starts_at: datetime | None,
    duration_minutes: int | None,
    earning_paise: int | None,
    tags: Iterable[str],
    now: datetime,
) -> dict[str, Any]:
    """A visit at the time the customer picked: what the Partner earns, what, where and when."""

    starts = (
        _join(when(starts_at, now=now), duration(duration_minutes or 0))
        if starts_at is not None
        else ""
    )
    return _card(
        "visit",
        "New visit offer",
        chip="VISIT OFFER",
        amount=money(earning_paise) if earning_paise is not None else "",
        amount_label="You earn" if earning_paise is not None else "",
        rows=[_row("doc", service), _row("pin", area), _row("cal", starts)],
        tags=list(tags)[:_MAX_TAGS],
        compact=[_row("pin", _join(service, area)), _row("cal", starts)],
    )


_MATERIALS = {
    "PARTNER_TURNKEY": "You supply materials",
    "CUSTOMER_PROCURES": "Customer buys materials",
}


def enquiry_card(
    *,
    service: str,
    area: str,
    starts_at: datetime | None,
    finish_by: date | None,
    budget_min_paise: int | None,
    budget_max_paise: int | None,
    materials: str,
    tags: Iterable[str],
    now: datetime,
) -> dict[str, Any]:
    """A quote request: the job, the budget band, where, the dates and who buys materials."""

    budget = budget_band(budget_min_paise, budget_max_paise)
    start_day = (
        day_of(starts_at.astimezone(_zone()).date(), now=now) if starts_at is not None else ""
    )
    finish_day = day_of(finish_by, now=now) if finish_by is not None else ""
    if start_day and finish_day:
        dates = f"{start_day}{_DASH}{finish_day}"
    elif start_day:
        dates = f"From {start_day}"
    else:
        dates = f"By {finish_day}" if finish_day else ""
    material_text = _MATERIALS.get(materials, "")
    first_fact = _row("rupee", f"Budget {budget}") if budget else _row("tool", material_text)
    return _card(
        "enquiry",
        "New enquiry",
        chip="QUOTE REQUEST",
        title=service,
        highlight_label="Budget" if budget else "",
        highlight=budget,
        rows=[_row("pin", area), _row("cal", dates), _row("tool", material_text)],
        tags=list(tags)[:_MAX_TAGS],
        compact=[
            first_fact,
            _row("pin", _join(area, f"from {start_day}" if start_day else "")),
        ],
    )


def job_card(
    *,
    instant: bool,
    lines: Sequence[tuple[str, int]],
    area: str,
    starts_at: datetime | None,
    duration_minutes: int | None,
    gross_paise: int,
    fee_paise: int,
    now: datetime,
) -> dict[str, Any]:
    """A booked home-service job: what the Partner gets, the job's value and fee, the work."""

    net = money(gross_paise - fee_paise)
    labels = [label for label, _quantity in lines if label]
    service = labels[0] if labels else ""
    if len(labels) > 1:
        service = f"{service} + {len(labels) - 1} more"
    time_needed = duration(duration_minutes or 0)
    if instant:
        return _card(
            "instant",
            "New Instant job",
            chip="INSTANT · NOW",
            amount=net,
            title=service,
            rows=[
                _row("pin", area),
                _row("clock", f"About {time_needed}" if time_needed else ""),
            ],
            compact=[_row("tool", service), _row("pin", _join(area, "customer waiting"))],
        )
    work = [_line(label, f"{_TIMES}{quantity}") for label, quantity in lines if label]
    starts = _join(when(starts_at, now=now), time_needed) if starts_at is not None else ""
    return _card(
        "job",
        "New job",
        chip="NEW JOB",
        amount=net,
        amount_note=f"{money(gross_paise)} job · {money(fee_paise)} fee" if fee_paise else "",
        lines=_limited(work, _MAX_LINES),
        rows=[_row("cal", starts), _row("pin", area)],
        compact=[
            _row("tool", service),
            _row(
                "pin",
                _join(area, when(starts_at, now=now, short=True, joiner=", ") if starts_at else ""),
            ),
        ],
    )


def _people(count: int, one: str, many: str) -> str:
    return f"{count} {one if count == 1 else many}"


def crew_card(
    *,
    total_paise: int,
    day_paise: int,
    headcount: int,
    days: int,
    mix: Sequence[tuple[str, int, int]],
    starts_at: datetime | None,
    area: str,
    roster_size: int,
    now: datetime,
) -> dict[str, Any]:
    """A day-hire crew request: the lead's own receipt, the roles, when, where, the roster."""

    roles = []
    for role, men, women in mix:
        split = _join(
            _people(men, "man", "men") if men else "",
            _people(women, "woman", "women") if women else "",
            joiner=", ",
        )
        if role and split:
            roles.append(_line(role, split))
    size = _join(_people(headcount, "person", "people"), _people(days, "day", "days"))
    starts = when(starts_at, now=now, short=True) if starts_at is not None else ""
    return _card(
        "crew",
        "New crew request",
        chip="CREW REQUEST",
        amount=money(total_paise),
        amount_note=f"{money(day_paise)} a day" if days > 1 else "",
        lines=(
            _limited(roles, _MAX_LINES)
            if roles
            else [_line("Crew", _people(headcount, "person", "people"))]
        ),
        rows=[
            _row("cal", _join(starts, _people(days, "day", "days"))),
            _row("pin", area),
        ],
        ready=f"{roster_size} verified crew ready" if roster_size > 0 else "",
        compact=[
            _row("users", size),
            _row(
                "pin",
                _join(area, when(starts_at, now=now, short=True, joiner=", ") if starts_at else ""),
            ),
        ],
    )


_MEET = {"DOOR": "meet at door", "CURB": "meet at curb"}


def _ride_starts(pickup_at: datetime | None, *, now: datetime) -> str:
    return when(pickup_at, now=now, short=True, joiner=", ") if pickup_at else "Pickup now"


def ride_card(
    *,
    kind: str,
    vehicle: str,
    fare_paise: int,
    pickup_distance_m: int,
    trip_distance_m: int,
    trip_duration_s: int,
    now: datetime,
    collect_at: str = "",
    pickup_meet: str = "",
    drop_meet: str = "",
    rental_hours: int | None = None,
    rental_km: int | None = None,
    pickup_at: datetime | None = None,
    round_trip: bool = False,
    return_at: datetime | None = None,
) -> dict[str, Any]:
    """A ride, a parcel, a taxi rental or an outstation trip: the fare, the pickup, the trip.

    `kind` is `RideKind` (RIDE, PARCEL, RENTAL, OUTSTATION); `vehicle` its vehicle type's label.
    Distances and times only, never an address: a ride's notifications keep no address
    (`apps.rides.notify`), and the offer screen a tap opens shows the pickup and the drop.
    """

    vehicle_word = vehicle.upper()
    fare = money(fare_paise)
    away = f"{km(pickup_distance_m)} away"
    to_pickup = f"{km(pickup_distance_m)} to pickup"
    trip_time = duration(round(trip_duration_s / 60))
    if kind == "PARCEL":
        return _card(
            "parcel",
            "New parcel request",
            chip="PICK UP & DROP",
            chip_short=f"PARCEL · {vehicle_word}",
            vehicle=vehicle_word,
            amount=fare,
            amount_note={"PICKUP": "Collect at pickup", "DROP": "Collect at drop"}.get(
                collect_at, ""
            ),
            rows=[
                _row("pickup", "Pickup", _join(away, _MEET.get(pickup_meet, ""))),
                _row("drop", "Drop", _join(km(trip_distance_m), _MEET.get(drop_meet, ""))),
            ],
            compact=[
                _row("pickup", _join(to_pickup, _MEET.get(pickup_meet, ""))),
                _row("drop", _join(f"{km(trip_distance_m)} delivery", _MEET.get(drop_meet, ""))),
            ],
        )
    if kind == "RENTAL":
        package = _join(f"{rental_hours} h" if rental_hours else "", km_whole(rental_km))
        package_long = _join(
            _people(rental_hours, "hour", "hours") if rental_hours else "", km_whole(rental_km)
        )
        starts = when(pickup_at, now=now, joiner=" ") if pickup_at else "Pickup now"
        return _card(
            "rental",
            "New rental request",
            chip=f"TAXI RENTAL · {vehicle_word}",
            chip_short=f"RENTAL · {vehicle_word}",
            highlight=package,
            amount=fare,
            rows=[_row("pickup", "Pickup", away), _row("clock", starts)],
            compact=[
                _row("clock", package_long),
                _row(
                    "pickup",
                    _join(
                        to_pickup,
                        when(pickup_at, now=now, short=True, joiner=" ") if pickup_at else "now",
                    ),
                ),
            ],
        )
    if kind == "OUTSTATION":
        trip_km = km_whole(round(trip_distance_m / _KM))
        back = (
            f"Back {when(return_at, now=now, short=True, joiner=', ')}"
            if round_trip and return_at is not None
            else ""
        )
        return _card(
            "outstation",
            "New outstation trip",
            chip=f"OUTSTATION · {'ROUND TRIP' if round_trip else 'ONE WAY'}",
            chip_short=f"OUTSTATION · {vehicle_word}",
            highlight=f"{trip_km} trip" if trip_km else "",
            highlight_sub=_join(vehicle, "round trip" if round_trip else "one way"),
            amount=fare,
            rows=[
                _row("cal", _ride_starts(pickup_at, now=now), back),
                _row("pickup", "Pickup", away),
            ],
            compact=[
                _row("route", _join(trip_km, "round trip" if round_trip else "one way")),
                _row("cal", _ride_starts(pickup_at, now=now)),
            ],
        )
    return _card(
        "ride",
        "New ride request",
        chip="NEW RIDE",
        chip_short=f"RIDE · {vehicle_word}",
        vehicle=vehicle_word,
        amount=fare,
        amount_note="Cash or UPI",
        rows=[
            _row("pickup", "Pickup", away),
            _row("drop", "Drop", _join(km(trip_distance_m), trip_time)),
        ],
        compact=[
            _row("pickup", to_pickup),
            _row("drop", _join(f"{km(trip_distance_m)} trip", trip_time)),
        ],
    )
