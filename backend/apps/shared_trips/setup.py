"""What Operations sets: the rules (fees, fares, refunds, times) and the suggested routes."""

import itertools
from collections.abc import Sequence
from typing import Any, Final
from uuid import UUID

from django.db import transaction
from rest_framework.exceptions import NotFound

from apps.shared_trips.exceptions import SharedTripError
from apps.shared_trips.models import SharedRoute, SharedRouteStop, SharedTripRules

__all__ = ["RULE_FIELDS", "save_route", "save_rules"]

#: Every rule, with how the history writes it.
_LABELS: Final = {
    "platform_fee_paise": "Platform fee",
    "fare_per_km_paise": "Suggested fare per km",
    "max_over_percent": "Maximum above suggested",
    "full_refund_hours": "Full refund before",
    "no_refund_hours": "No refund within",
    "partial_refund_percent": "Part refund",
    "reply_minutes": "Time to reply",
    "payment_minutes": "Time to pay",
    "wait_minutes": "No-show wait",
    "pin_tries": "Wrong PIN tries",
    "max_delay_minutes": "Most delay from a new stop",
    "book_ahead_days": "Book ahead",
}
RULE_FIELDS: Final = tuple(_LABELS)


def _shown(name: str, value: int) -> str:
    if name.endswith("_paise"):
        rupees = value / 100
        return f"₹{rupees:.2f}" if value % 100 else f"₹{rupees:.0f}"
    if name.endswith("_percent"):
        return f"{value}%"
    unit = {"hours": "h", "minutes": "min", "days": "days"}.get(name.rsplit("_", 1)[-1], "")
    return f"{value} {unit}".strip()


@transaction.atomic
def save_rules(*, operator: Any, changes: dict[str, int], base_version: int) -> SharedTripRules:
    """Save a new version. `base_version` is the one on screen (0 for the first), so two people
    editing at once can't undo each other."""
    # Lock the newest row; the unique version number decides a race over the very first one.
    current = SharedTripRules.objects.select_for_update().filter(is_active=True).first()
    if (current.version if current else 0) != base_version:
        raise SharedTripError(
            "shared_rules_changed", "Someone just changed these rules. Refresh and try again."
        )
    before = {name: getattr(current, name) for name in RULE_FIELDS} if current else {}
    values = {**before, **changes}
    missing = [_LABELS[name] for name in RULE_FIELDS if name not in values]
    if missing:
        raise SharedTripError("shared_rules_incomplete", f"Fill in: {', '.join(missing)}.")
    if values["no_refund_hours"] >= values["full_refund_hours"]:
        raise SharedTripError(
            "shared_rules_refund_times",
            "The no refund time must be shorter than the full refund time.",
        )
    changed = [name for name in RULE_FIELDS if before.get(name) != values[name]]
    if not changed:
        raise SharedTripError("shared_rules_same", "Nothing changed.")
    note = (
        ", ".join(
            f"{_LABELS[name]} {_shown(name, before[name])} → {_shown(name, values[name])}"
            for name in changed
        )
        if current
        else "First version"
    )
    if current is not None:
        SharedTripRules.objects.filter(pk=current.pk).update(is_active=False)
    most = SharedTripRules._meta.get_field("note").max_length or 0
    return SharedTripRules.objects.create(
        version=base_version + 1, created_by=operator, note=note[:most], **values
    )


_ENDS = 2


def _check_stops(stops: Sequence[dict[str, Any]]) -> None:
    if len(stops) < _ENDS:
        raise SharedTripError("shared_route_ends", "Add both ends of the route.")
    towns = [stop["town"].strip().lower() for stop in stops]
    if len(set(towns)) != len(towns):
        raise SharedTripError("shared_route_town_repeated", "A town is on this route twice.")
    metres = [stop["km_from_start"] for stop in stops]
    if metres[0] != 0 or any(b <= a for a, b in itertools.pairwise(metres)):
        raise SharedTripError(
            "shared_route_distances", "Each town must be further along the route than the last."
        )


@transaction.atomic
def save_route(
    *,
    operator: Any,
    route_id: UUID | None,
    road_name: str,
    is_active: bool,
    stops: Sequence[dict[str, Any]],
) -> SharedRoute:
    """Add a route or save the whole of it. Rides already posted keep their own stops."""
    _check_stops(stops)
    ends = {stops[0]["town"].strip().lower(), stops[-1]["town"].strip().lower()}
    others = SharedRoute.objects.prefetch_related("stops")
    if route_id is not None:
        others = others.exclude(pk=route_id)
    for other in others:
        rows = list(other.stops.all())
        if rows and {rows[0].town.lower(), rows[-1].town.lower()} == ends:
            raise SharedTripError("shared_route_exists", "This route already exists.")
    if route_id is None:
        route = SharedRoute(created_by=operator)
    else:
        found = SharedRoute.objects.select_for_update().filter(pk=route_id).first()
        if found is None:
            raise NotFound("We couldn't find this route.")
        route = found
    route.road_name, route.is_active = road_name.strip(), is_active
    route.save()
    route.stops.all().delete()
    SharedRouteStop.objects.bulk_create(
        [
            SharedRouteStop(
                route=route,
                position=index,
                town=" ".join(stop["town"].split()),
                meeting_point=" ".join(stop["meeting_point"].split()),
                latitude=stop["latitude"],
                longitude=stop["longitude"],
                km_from_start=stop["km_from_start"],
            )
            for index, stop in enumerate(stops)
        ]
    )
    return route
