"""Finding a vehicle to rent. Everything here may be read signed out once self-drive is open.

So nothing here gives away the owner's phone, the vehicle number or the exact address: a customer
gets the area, and a distance measured from the pin rounded to that area.
"""

from typing import Any, Final

from django.db.models import Avg, F, Q, QuerySet
from django.utils import timezone

from apps.locations.nearby import Point, nearest_first
from apps.rental.services import current_platform_fee_percent, rental_platform_fee_paise
from apps.rental.vehicles.availability import RentalPeriod, free_for
from apps.rental.vehicles.kinds import VehicleKind
from apps.rental.vehicles.listings import live_vehicles
from apps.rental.vehicles.models import RentalVehicle
from common.search_text import match_all_words

RECOMMENDED: Final = "recommended"
NEAREST: Final = "nearest"
LOWEST_PRICE: Final = "price"
HIGHEST_RATED: Final = "rating"
SORTS: Final = (RECOMMENDED, NEAREST, LOWEST_PRICE, HIGHEST_RATED)

SEARCHED_FIELDS = ("asset__title", "asset__pickup_area", "asset__pickup_city")

#: A filter's name in the query, and what it compares.
_FILTERS: Final[dict[str, str]] = {
    "gearbox": "gearbox",
    "fuel": "fuel",
    "body_type": "body_type",
    "seats": "seats__gte",
    "min_engine_cc": "engine_cc__gte",
    "max_engine_cc": "engine_cc__lte",
    "min_price": "asset__daily_rate_paise__gte",
    "max_price": "asset__daily_rate_paise__lte",
}


def visible_vehicles() -> QuerySet[RentalVehicle]:
    return live_vehicles(timezone.localdate())


def near_point(vehicles: QuerySet[RentalVehicle], point: Point) -> QuerySet[RentalVehicle]:
    """Nearest first, with `distance_km`. A vehicle with no pin is left out."""
    return nearest_first(
        vehicles,
        point,
        latitude="asset__pickup_latitude",
        longitude="asset__pickup_longitude",
        area_only=True,
    )


def search_vehicles(
    *, search: dict[str, Any], period: RentalPeriod, near: Point | None
) -> QuerySet[RentalVehicle]:
    """Vehicles on sale and free at these times that match every filter sent."""
    vehicles = free_for(visible_vehicles(), period).filter(
        kind=search["kind"],
        **{field: search[name] for name, field in _FILTERS.items() if search.get(name)},
    )
    if search.get("unlimited_km"):
        vehicles = vehicles.filter(km_limit_per_day__isnull=True)
    if search.get("delivery"):
        vehicles = vehicles.filter(asset__delivery_available=True)
    if search.get("helmet"):
        vehicles = vehicles.filter(helmet_count__gte=1)
    if search.get("q"):
        vehicles = match_all_words(vehicles, SEARCHED_FIELDS, search["q"])
    if near is not None:
        vehicles = near_point(vehicles, near)
    if search["sort"] == LOWEST_PRICE:
        return vehicles.order_by("asset__daily_rate_paise", "pk")
    # The closest first. With no point to measure from, the best rated.
    if near is not None and search["sort"] != HIGHEST_RATED:
        return vehicles
    shown = Q(reviews__by="CUSTOMER", reviews__hidden_at__isnull=True)
    return vehicles.annotate(score=Avg("reviews__vehicle_score", filter=shown)).order_by(
        F("score").desc(nulls_last=True), "-created_at", "pk"
    )


def quote(vehicle: RentalVehicle, days: int, fee_percent: int) -> dict[str, int]:
    """What the customer pays for the rent, by today's price. Booking works it out again."""
    rent = vehicle.asset.daily_rate_paise * days
    return {
        "rent_paise": rent,
        "platform_fee_paise": rental_platform_fee_paise(rent, fee_percent),
    }


def fee_percent() -> int:
    return current_platform_fee_percent()


def minimum_age(kind: str, rules: Any) -> int | None:
    if rules is None:
        return None
    return int(rules.minimum_age_car if kind == VehicleKind.CAR else rules.minimum_age_two_wheeler)
