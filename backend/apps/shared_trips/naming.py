"""Names for this app's API types.

`Booking`, `Ride` and `Message` already belong to other apps. Two types with one name become one in
the published contract, so every serializer here gets a prefix, whatever its class is called.
"""

from typing import Any

from drf_spectacular.drainage import set_override
from rest_framework import serializers

__all__ = ["prefix_components"]


def prefix_components(module: dict[str, Any], *, word: str = "") -> None:
    """Publish `BookingSerializer` as `SharedBooking`, or `OpsReport…` as `OpsSharedReport…`."""
    for name, found in list(module.items()):
        if not (isinstance(found, type) and issubclass(found, serializers.BaseSerializer)):
            continue
        if found.__module__ != module["__name__"]:
            continue
        bare = name.removesuffix("Serializer").removeprefix(word).removeprefix("Shared")
        set_override(found, "component_name", f"{word}Shared{bare}")
