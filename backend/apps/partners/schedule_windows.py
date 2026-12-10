"""One schedule rule for direct checks, dispatch and the customer slot grid."""

from collections.abc import Collection
from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo

from apps.locations.models import ServiceArea
from apps.partners.models import PartnerAvailabilityException, PartnerAvailabilityRule


def schedule_covers(
    *,
    area: ServiceArea,
    rules: Collection[PartnerAvailabilityRule],
    exceptions: Collection[PartnerAvailabilityException],
    starts_at: datetime,
    duration_minutes: int,
) -> bool:
    if duration_minutes <= 0:
        return False
    local_start = starts_at.astimezone(ZoneInfo(area.timezone))
    local_end = local_start + timedelta(minutes=duration_minutes)
    dated = {item.date: item for item in exceptions}
    intervals: list[tuple[datetime, datetime]] = []
    anchor = local_start.date() - timedelta(days=1)
    while anchor <= local_end.date():
        exception = dated.get(anchor)
        windows: list[PartnerAvailabilityException | PartnerAvailabilityRule]
        if exception is not None:
            windows = [exception] if exception.is_available else []
        else:
            windows = [r for r in rules if r.weekday == anchor.weekday() and r.is_active]
        for window in windows:
            if window.starts_at is None or window.ends_at is None:
                continue
            opens = datetime.combine(anchor, window.starts_at, tzinfo=local_start.tzinfo)
            closes = datetime.combine(
                anchor + timedelta(days=int(window.ends_next_day)),
                window.ends_at,
                tzinfo=local_start.tzinfo,
            )
            # An exception replaces its whole local day, including yesterday's overnight tail.
            cursor = opens
            while cursor < closes:
                midnight = datetime.combine(
                    cursor.date() + timedelta(days=1),
                    time.min,
                    tzinfo=cursor.tzinfo,
                )
                end = min(closes, midnight)
                if cursor.date() == anchor or cursor.date() not in dated:
                    intervals.append((cursor, end))
                cursor = end
        anchor += timedelta(days=1)
    covered_until = local_start
    for opens, closes in sorted(intervals):
        if closes <= covered_until:
            continue
        if opens > covered_until:
            return False
        covered_until = closes
        if covered_until >= local_end:
            return True
    return False
