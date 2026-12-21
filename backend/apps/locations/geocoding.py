"""Geocoding adapters (reverse, place search, autocomplete) with bounded latency and caching."""

import hashlib
import json
from dataclasses import asdict, dataclass
from decimal import Decimal
from typing import Protocol, cast
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlencode
from urllib.request import Request, urlopen

from django.conf import settings
from django.core.cache import cache


class GeocodingError(RuntimeError):
    """A safe adapter failure which callers may expose as a recoverable error."""


@dataclass(frozen=True, slots=True)
class GeocodedAddress:
    formatted_address: str
    line1: str
    locality: str
    city: str
    state: str
    postal_code: str
    country_code: str
    latitude: Decimal
    longitude: Decimal
    provider: str


class ReverseGeocoder(Protocol):
    def reverse(self, *, latitude: Decimal, longitude: Decimal) -> GeocodedAddress: ...


class UnconfiguredReverseGeocoder:
    def reverse(self, *, latitude: Decimal, longitude: Decimal) -> GeocodedAddress:
        del latitude, longitude
        raise GeocodingError("No reverse-geocoding provider is configured.")


GOOGLE_GEOCODE_URL = "https://maps.googleapis.com/maps/api/geocode/json"

#: Component types whose short name is the useful one ("IN", not "India").
_SHORT_NAME_TYPES = frozenset({"country"})


class GoogleReverseGeocoder:
    """Google Geocoding API, server side only.

    The key travels in the query string because that is how the API takes it, so the request URL
    is never logged and failures carry a generic message. Google's own ``error_message`` is not
    passed on either: it can echo the request.

    The coordinates returned are the ones asked about, not the result's geometry. The caller's pin
    is the truth; the address text is a description of it.
    """

    def reverse(self, *, latitude: Decimal, longitude: Decimal) -> GeocodedAddress:
        key = cast(str, settings.GOOGLE_MAPS_SERVER_KEY)
        if not key:
            raise GeocodingError("Reverse-geocoding provider key is not configured.")
        query = urlencode(
            {
                "latlng": f"{latitude},{longitude}",
                "key": key,
                "language": "en",
                "region": "in",
            },
        )
        request = Request(  # noqa: S310 - fixed HTTPS endpoint.
            f"{GOOGLE_GEOCODE_URL}?{query}",
            headers={"Accept": "application/json"},
        )
        try:
            with urlopen(request, timeout=settings.GEOCODING_TIMEOUT_SECONDS) as response:  # noqa: S310
                payload = json.loads(response.read().decode("utf-8"))
        except (HTTPError, URLError, TimeoutError, json.JSONDecodeError) as exc:
            raise GeocodingError("Reverse-geocoding provider request failed.") from exc

        if not isinstance(payload, dict):
            raise GeocodingError("Reverse-geocoding provider returned malformed data.")
        status = payload.get("status")
        if status == "ZERO_RESULTS":
            raise GeocodingError("Reverse-geocoding provider returned no address.")
        if status != "OK":
            raise GeocodingError(f"Reverse-geocoding provider refused the request ({status}).")

        result = _best_result(payload.get("results"))
        components = _components(result.get("address_components"))
        street = " ".join(
            value for value in (components.get("street_number"), components.get("route")) if value
        ).strip()
        line1 = street or components.get("premise", "")
        locality = _first_component(
            components,
            "sublocality_level_1",
            "sublocality",
            "neighborhood",
            "sublocality_level_2",
        )
        city = _first_component(
            components,
            "locality",
            "administrative_area_level_3",
            "administrative_area_level_2",
        )
        formatted = str(result.get("formatted_address", "")).strip()
        if not formatted:
            raise GeocodingError("Reverse-geocoding provider returned no display address.")

        return GeocodedAddress(
            formatted_address=formatted,
            line1=line1 or locality or city,
            locality=locality,
            city=city,
            state=components.get("administrative_area_level_1", ""),
            postal_code=components.get("postal_code", ""),
            country_code=components.get("country", "").upper() or "IN",
            latitude=latitude,
            longitude=longitude,
            provider="google",
        )


def _best_result(results: object) -> dict[str, object]:
    """The first result describing a place, skipping bare plus codes ("7J9W+2X Hyderabad")."""
    if not isinstance(results, list):
        raise GeocodingError("Reverse-geocoding provider returned malformed data.")
    candidates = [result for result in results if isinstance(result, dict)]
    for result in candidates:
        types = result.get("types")
        if not (isinstance(types, list) and "plus_code" in types):
            return result
    raise GeocodingError("Reverse-geocoding provider returned no address.")


def _components(raw: object) -> dict[str, str]:
    """``address_components`` keyed by type; the first component of a type wins."""
    mapped: dict[str, str] = {}
    if not isinstance(raw, list):
        return mapped
    for component in raw:
        if not isinstance(component, dict):
            continue
        types = component.get("types")
        if not isinstance(types, list):
            continue
        for kind in types:
            if not isinstance(kind, str) or kind in mapped:
                continue
            name = component.get("short_name" if kind in _SHORT_NAME_TYPES else "long_name")
            if isinstance(name, str) and name.strip():
                mapped[kind] = name.strip()
    return mapped


def _first_component(components: dict[str, str], *kinds: str) -> str:
    for kind in kinds:
        value = components.get(kind)
        if value:
            return value
    return ""


def get_reverse_geocoder() -> ReverseGeocoder:
    provider = cast(str, settings.GEOCODING_PROVIDER).lower()
    if provider == "google":
        return GoogleReverseGeocoder()
    return UnconfiguredReverseGeocoder()


def reverse_geocode(*, latitude: Decimal, longitude: Decimal) -> GeocodedAddress:
    precision = cast(int, settings.GEOCODING_CACHE_COORDINATE_PRECISION)
    cache_key = (
        "geocoding:reverse:"
        f"{round(latitude, precision)}:{round(longitude, precision)}:"
        f"{settings.GEOCODING_PROVIDER}"
    )
    cached = cache.get(cache_key)
    if isinstance(cached, dict):
        return GeocodedAddress(
            **{
                **cached,
                "latitude": Decimal(cached["latitude"]),
                "longitude": Decimal(cached["longitude"]),
            },
        )

    result = get_reverse_geocoder().reverse(latitude=latitude, longitude=longitude)
    payload = asdict(result)
    payload["latitude"] = str(result.latitude)
    payload["longitude"] = str(result.longitude)
    cache.set(cache_key, payload, timeout=settings.GEOCODING_CACHE_SECONDS)
    return result


@dataclass(frozen=True, slots=True)
class PlaceSuggestion:
    """One search result: what to show, and where to put the pin."""

    label: str
    latitude: Decimal
    longitude: Decimal


#: Enough to pick from on a phone; the pin is then described by `reverse_geocode`.
MAX_PLACE_SUGGESTIONS = 5
_COORDINATE = Decimal("0.000001")


def _google_place_search(query: str) -> list[PlaceSuggestion]:
    """Google Geocoding API in its forward direction, India only, with the server key.

    The same API and key as `GoogleReverseGeocoder`, so no other Google service has to be
    enabled. The key travels in the query string, so the URL is never logged and Google's own
    ``error_message`` (which can echo the request) is not passed on.
    """
    key = cast(str, settings.GOOGLE_MAPS_SERVER_KEY)
    if not key:
        raise GeocodingError("Geocoding provider key is not configured.")
    params = urlencode(
        {
            "address": query,
            "key": key,
            "language": "en",
            "region": "in",
            "components": "country:IN",
        },
    )
    request = Request(  # noqa: S310 - fixed HTTPS endpoint.
        f"{GOOGLE_GEOCODE_URL}?{params}",
        headers={"Accept": "application/json"},
    )
    try:
        with urlopen(request, timeout=settings.GEOCODING_TIMEOUT_SECONDS) as response:  # noqa: S310
            payload = json.loads(response.read().decode("utf-8"))
    except (HTTPError, URLError, TimeoutError, json.JSONDecodeError) as exc:
        raise GeocodingError("Geocoding provider request failed.") from exc

    if not isinstance(payload, dict):
        raise GeocodingError("Geocoding provider returned malformed data.")
    status = payload.get("status")
    if status == "ZERO_RESULTS":
        return []
    if status != "OK":
        raise GeocodingError(f"Geocoding provider refused the request ({status}).")

    results = payload.get("results")
    suggestions: list[PlaceSuggestion] = []
    for result in results if isinstance(results, list) else []:
        if not isinstance(result, dict):
            continue
        types = result.get("types")
        if isinstance(types, list) and "plus_code" in types:
            continue
        label = str(result.get("formatted_address", "")).strip()
        geometry = result.get("geometry")
        location = geometry.get("location") if isinstance(geometry, dict) else None
        if not label or not isinstance(location, dict):
            continue
        try:
            latitude = Decimal(str(location["lat"])).quantize(_COORDINATE)
            longitude = Decimal(str(location["lng"])).quantize(_COORDINATE)
        except (KeyError, ArithmeticError, ValueError):
            continue
        suggestions.append(PlaceSuggestion(label=label, latitude=latitude, longitude=longitude))
        if len(suggestions) >= MAX_PLACE_SUGGESTIONS:
            break
    return suggestions


def _without_trailing_sentence_mark(text: str) -> str:
    """Drop a trailing `.`, `!` or `?`, the full stop a speech engine adds to a spoken address.

    Only those, and only at the end: an address needs its commas, slashes, `#` and hyphens, and a
    full stop inside "Dr. A.S. Rao Nagar" is part of the name.
    """

    return text.rstrip(".!? ")


def search_places(*, query: str) -> list[PlaceSuggestion]:
    """Places matching a typed address, for the mobile apps' address search.

    The web searches with Google's browser library, which a native app cannot load; this is the
    same lookup done server side. Cached per normalised query so typing the same street twice
    costs one provider call.
    """
    provider = cast(str, settings.GEOCODING_PROVIDER).lower()
    if provider != "google":
        raise GeocodingError("No geocoding provider is configured.")
    normalized = _without_trailing_sentence_mark(" ".join(query.lower().split()))
    if not normalized:
        return []
    digest = hashlib.sha256(normalized.encode("utf-8")).hexdigest()
    cache_key = f"geocoding:search:{provider}:{digest}"
    cached = cache.get(cache_key)
    if isinstance(cached, list):
        return [
            PlaceSuggestion(
                label=str(item["label"]),
                latitude=Decimal(item["latitude"]),
                longitude=Decimal(item["longitude"]),
            )
            for item in cached
            if isinstance(item, dict)
        ]

    suggestions = _google_place_search(normalized)
    cache.set(
        cache_key,
        [
            {"label": item.label, "latitude": str(item.latitude), "longitude": str(item.longitude)}
            for item in suggestions
        ],
        timeout=settings.GEOCODING_CACHE_SECONDS,
    )
    return suggestions


@dataclass(frozen=True, slots=True)
class PlacePrediction:
    """One suggestion while typing. It has no pin: `place_details` gives that once chosen."""

    place_id: str
    main_text: str
    secondary_text: str
    #: Straight line from the point given, or None when none was given.
    distance_m: int | None


GOOGLE_PLACES_URL = "https://places.googleapis.com/v1"
#: Typists this close together (4 decimals, about 11 m) share one cached answer; the error stays
#: near the 10 m the distance is rounded to.
_BIAS_CELL_DECIMALS = 4


def _google_places(
    path: str, *, body: dict[str, object] | None = None, field_mask: str = ""
) -> dict[str, object]:
    """One call to Places API (New). The key goes in a header and no failure repeats it."""
    key = cast(str, settings.GOOGLE_MAPS_SERVER_KEY)
    if cast(str, settings.GEOCODING_PROVIDER).lower() != "google" or not key:
        raise GeocodingError("No geocoding provider is configured.")
    headers = {"Accept": "application/json", "X-Goog-Api-Key": key}
    if body is not None:
        headers["Content-Type"] = "application/json"
    if field_mask:
        headers["X-Goog-FieldMask"] = field_mask
    request = Request(  # noqa: S310 - fixed HTTPS endpoint.
        f"{GOOGLE_PLACES_URL}/{path}",
        data=None if body is None else json.dumps(body).encode("utf-8"),
        headers=headers,
    )
    try:
        with urlopen(request, timeout=settings.GEOCODING_TIMEOUT_SECONDS) as response:  # noqa: S310
            payload = json.loads(response.read().decode("utf-8"))
    except (HTTPError, URLError, TimeoutError, json.JSONDecodeError) as exc:
        raise GeocodingError("Places provider request failed.") from exc
    if not isinstance(payload, dict):
        raise GeocodingError("Places provider returned malformed data.")
    return payload


def _text(value: object) -> str:
    """The string inside Google's `{"text": ...}` objects."""
    return str(value.get("text", "")).strip() if isinstance(value, dict) else ""


def autocomplete_places(
    *,
    query: str,
    session: str,
    latitude: float | None = None,
    longitude: float | None = None,
    radius_m: int | None = None,
) -> list[PlacePrediction]:
    """Places in India matching what is being typed.

    A point gives each result its distance; `radius_m` also prefers places that close to it
    (leave it out to search all of India evenly). `session` groups the typing and the final
    `place_details` call, which Google then bills as one.
    """
    normalized = " ".join(query.lower().split())
    body: dict[str, object] = {
        "input": normalized,
        "sessionToken": session,
        "includedRegionCodes": ["in"],
        "regionCode": "in",
        "languageCode": "en",
    }
    cell = ""
    if latitude is not None and longitude is not None:
        point = {
            "latitude": round(latitude, _BIAS_CELL_DECIMALS),
            "longitude": round(longitude, _BIAS_CELL_DECIMALS),
        }
        body["origin"] = point
        if radius_m is not None:
            body["locationBias"] = {"circle": {"center": point, "radius": radius_m}}
        cell = f"{point['latitude']},{point['longitude']},{radius_m}"

    digest = hashlib.sha256(f"{normalized}|{cell}".encode()).hexdigest()
    cache_key = f"geocoding:autocomplete:{digest}"
    cached = cache.get(cache_key)
    if isinstance(cached, list):
        return [PlacePrediction(**item) for item in cached]

    suggestions = _google_places("places:autocomplete", body=body).get("suggestions")
    predictions: list[PlacePrediction] = []
    for suggestion in suggestions if isinstance(suggestions, list) else []:
        place = suggestion.get("placePrediction") if isinstance(suggestion, dict) else None
        if not isinstance(place, dict):
            continue
        place_id = str(place.get("placeId", ""))
        parts = place.get("structuredFormat")
        parts = parts if isinstance(parts, dict) else {}
        main = _text(parts.get("mainText")) or _text(place.get("text"))
        if not place_id or not main:
            continue
        distance = place.get("distanceMeters")
        predictions.append(
            PlacePrediction(
                place_id=place_id,
                main_text=main,
                secondary_text=_text(parts.get("secondaryText")),
                distance_m=distance if isinstance(distance, int) else None,
            )
        )
    cache.set(
        cache_key,
        [asdict(item) for item in predictions],
        timeout=settings.PLACES_AUTOCOMPLETE_CACHE_SECONDS,
    )
    return predictions


def place_details(*, place_id: str, session: str) -> PlaceSuggestion:
    """The label and pin of a chosen suggestion. Not cached: this call closes the session."""
    params = urlencode({"sessionToken": session, "languageCode": "en", "regionCode": "in"})
    payload = _google_places(
        f"places/{quote(place_id, safe='')}?{params}",
        field_mask="displayName,formattedAddress,location",
    )
    name = _text(payload.get("displayName"))
    address = str(payload.get("formattedAddress", "")).strip()
    # A building's address often leaves its name out, and the name is what people look for.
    label = address if address.startswith(name) else ", ".join(filter(None, (name, address)))
    location = payload.get("location")
    if not label or not isinstance(location, dict):
        raise GeocodingError("Places provider returned no usable place.")
    try:
        latitude = Decimal(str(location["latitude"])).quantize(_COORDINATE)
        longitude = Decimal(str(location["longitude"])).quantize(_COORDINATE)
    except (KeyError, ArithmeticError, ValueError) as exc:
        raise GeocodingError("Places provider returned malformed data.") from exc
    return PlaceSuggestion(label=label, latitude=latitude, longitude=longitude)
