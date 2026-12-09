"""`add_working_days`: Monday to Friday in India time, same clock time (owner, 9 Dec 2026)."""

from datetime import datetime
from zoneinfo import ZoneInfo

import pytest

from apps.loyalty.working_days import add_working_days

IST = ZoneInfo("Asia/Kolkata")


def _ist(day: int, hour: int = 10) -> datetime:
    """A moment in December 2026, India time. 7 Dec is a Monday, 12-13 Dec a weekend."""
    return datetime(2026, 12, day, hour, 0, tzinfo=IST)


@pytest.mark.parametrize(
    ("start", "days", "expected"),
    [
        (_ist(7), 0, _ist(7)),  # Monday + 0 = unchanged
        (_ist(7), 3, _ist(10)),  # Monday + 3 = Thursday
        (_ist(10), 3, _ist(15)),  # Thursday + 3 = Tuesday (skips the weekend)
        (_ist(11), 3, _ist(16)),  # Friday + 3 = Wednesday
        (_ist(12), 1, _ist(14)),  # Saturday + 1 = Monday
        (_ist(13), 3, _ist(16)),  # Sunday + 3 = Wednesday
        (_ist(11), 5, _ist(18)),  # Friday + 5 = next Friday
    ],
)
def test_counts_monday_to_friday_only(start: datetime, days: int, expected: datetime) -> None:
    assert add_working_days(start, days) == expected


def test_the_weekday_is_read_in_india_time_not_utc() -> None:
    # Saturday 02:00 in India is still Friday 20:30 UTC; the count starts from Saturday.
    saturday_early = datetime(2026, 12, 12, 2, 0, tzinfo=IST)
    assert add_working_days(saturday_early, 1) == datetime(2026, 12, 14, 2, 0, tzinfo=IST)


def test_negative_days_are_refused() -> None:
    with pytest.raises(ValueError):
        add_working_days(_ist(7), -1)
