"""The three kinds of vehicle, and the catalogue rows that stand for them.

A rental listing must point at a catalogue variant. Migration ``0024`` creates one per kind, in a
category of their own, with the category, services and variants all switched off and with no
tool-rental configuration. So the tools form, search, coupons, partner sign-up and every existing
rental command cannot see or use them; only the code in this package can.
"""

from django.db import models

from apps.catalog.models import ServiceVariant

CATEGORY_SLUG = "self-drive-vehicles"


class VehicleKind(models.TextChoices):
    CAR = "CAR", "Car"
    BIKE = "BIKE", "Bike"
    SCOOTER = "SCOOTER", "Scooter"


#: Must match migration 0024.
VARIANT_CODES: dict[str, str] = {
    VehicleKind.CAR: "self-drive-car",
    VehicleKind.BIKE: "self-drive-bike",
    VehicleKind.SCOOTER: "self-drive-scooter",
}


def variant_for(kind: str) -> ServiceVariant:
    """The catalogue variant a vehicle of this kind is listed under."""
    return ServiceVariant.objects.get(
        code=VARIANT_CODES[kind], service__subcategory__category__slug=CATEGORY_SLUG
    )
