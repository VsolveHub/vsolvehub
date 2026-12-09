"""Working days for the reward waiting periods: Monday to Friday, counted in India time.

Public holidays are not skipped: the platform keeps no holiday calendar. Owner decision of
9 December 2026: coins from a finished booking wait 0 working days, referral rewards 3.
"""

from datetime import datetime, timedelta

from django.utils import timezone

#: `date.weekday()` values that are working days: Monday (0) to Friday (4).
_WORKING_WEEKDAYS = frozenset({0, 1, 2, 3, 4})


def add_working_days(moment: datetime, days: int) -> datetime:
    """`moment` moved forward by `days` working days, at the same clock time.

    0 returns `moment` unchanged. Each step moves one calendar day and counts it only when it
    lands on Monday to Friday, so Friday + 3 is Wednesday and Saturday + 1 is Monday.
    """
    if days < 0:
        raise ValueError("Working days must be zero or more.")
    local = timezone.localtime(moment)
    counted = 0
    while counted < days:
        local += timedelta(days=1)
        if local.weekday() in _WORKING_WEEKDAYS:
            counted += 1
    return local
