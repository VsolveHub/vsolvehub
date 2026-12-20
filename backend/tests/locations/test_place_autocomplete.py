"""Search like a ride app: Places Autocomplete (New) and place details, server side."""

import json
from http import HTTPStatus
from typing import Any
from unittest import mock
from urllib.error import URLError

import pytest
from django.core.cache import cache
from django.test import override_settings
from rest_framework.test import APIClient

from apps.identity.models import User

pytestmark = pytest.mark.django_db

AUTOCOMPLETE = "/api/v1/geocoding/autocomplete/"
DETAILS = "/api/v1/geocoding/places/ChIJ_kapil-1/"
URLOPEN = "apps.locations.geocoding.urlopen"
GOOGLE = override_settings(GEOCODING_PROVIDER="google", GOOGLE_MAPS_SERVER_KEY="server-key")
NEAR = {"q": "Kapil", "session": "s-1", "latitude": 17.44012, "longitude": 78.34891}


def signed_in() -> APIClient:
    user, _ = User.objects.get_or_create(phone_number="+919800000071")
    client = APIClient()
    client.force_authenticate(user)
    return client


@pytest.fixture(autouse=True)
def clear_cache() -> None:
    cache.clear()


class FakeUrlResponse:
    def __init__(self, payload: dict[str, Any]) -> None:
        self.payload = payload

    def __enter__(self) -> "FakeUrlResponse":
        return self

    def __exit__(self, *args: object) -> None:
        del args

    def read(self) -> bytes:
        return json.dumps(self.payload).encode()


def _suggestions() -> FakeUrlResponse:
    prediction = {
        "placeId": "ChIJ_kapil-1",
        "structuredFormat": {
            "mainText": {"text": "Kapil Towers"},
            "secondaryText": {"text": "Financial District, Hyderabad"},
        },
        "distanceMeters": 3400,
    }
    return FakeUrlResponse({"suggestions": [{"placePrediction": prediction}]})


@GOOGLE
def test_suggestions_carry_name_area_and_distance() -> None:
    with mock.patch(URLOPEN, return_value=_suggestions()) as opened:
        response = signed_in().get(AUTOCOMPLETE, {**NEAR, "radius_m": 50000})

    assert response.status_code == HTTPStatus.OK
    assert response.json() == {
        "results": [
            {
                "place_id": "ChIJ_kapil-1",
                "main_text": "Kapil Towers",
                "secondary_text": "Financial District, Hyderabad",
                "distance_m": 3400,
            }
        ]
    }
    request = opened.call_args.args[0]
    assert "server-key" not in request.full_url
    body = json.loads(request.data)
    point = {"latitude": 17.4401, "longitude": 78.3489}
    assert body["origin"] == point
    assert body["locationBias"] == {"circle": {"center": point, "radius": 50000}}
    assert (body["sessionToken"], body["includedRegionCodes"]) == ("s-1", ["in"])


@GOOGLE
def test_without_a_radius_all_of_india_is_searched_and_distances_stay() -> None:
    with mock.patch(URLOPEN, return_value=_suggestions()) as opened:
        signed_in().get(AUTOCOMPLETE, NEAR)

    body = json.loads(opened.call_args.args[0].data)
    assert "locationBias" not in body
    assert "origin" in body


@GOOGLE
def test_the_same_query_nearby_is_answered_from_cache_but_not_far_away() -> None:
    with mock.patch(URLOPEN, side_effect=[_suggestions(), _suggestions()]) as opened:
        signed_in().get(AUTOCOMPLETE, NEAR)
        signed_in().get(AUTOCOMPLETE, {**NEAR, "q": " kapil ", "session": "s-2"})
        assert opened.call_count == 1
        signed_in().get(AUTOCOMPLETE, {**NEAR, "latitude": 17.5})

    assert opened.call_count == 2


@GOOGLE
def test_no_match_is_an_empty_list() -> None:
    with mock.patch(URLOPEN, return_value=FakeUrlResponse({})):
        response = signed_in().get(AUTOCOMPLETE, NEAR)

    assert response.json() == {"results": []}


@pytest.mark.parametrize(
    "params",
    [
        {"q": "Ka", "session": "s-1"},
        {"q": "Kapil"},
        {"q": "Kapil", "session": "has spaces"},
        {"q": "Kapil", "session": "s-1", "latitude": 17.4},
        {"q": "Kapil", "session": "s-1", "radius_m": 5000},
        {**NEAR, "radius_m": 50001},
    ],
)
def test_bad_input_is_refused(params: dict[str, Any]) -> None:
    assert signed_in().get(AUTOCOMPLETE, params).status_code == HTTPStatus.BAD_REQUEST


@GOOGLE
def test_details_give_the_label_and_pin_in_the_same_session() -> None:
    payload = FakeUrlResponse(
        {
            "displayName": {"text": "Kapil Towers"},
            "formattedAddress": "Financial District, Hyderabad 500032",
            "location": {"latitude": 17.4145123, "longitude": 78.3418},
        }
    )
    with mock.patch(URLOPEN, return_value=payload) as opened:
        response = signed_in().get(DETAILS, {"session": "s-1"})

    assert response.json() == {
        "label": "Kapil Towers, Financial District, Hyderabad 500032",
        "latitude": "17.414512",
        "longitude": "78.341800",
    }
    assert "sessionToken=s-1" in opened.call_args.args[0].full_url


@GOOGLE
@pytest.mark.parametrize("url", [AUTOCOMPLETE, DETAILS])
def test_an_outage_is_said_honestly(url: str) -> None:
    with mock.patch(URLOPEN, side_effect=URLError("down")):
        response = signed_in().get(url, NEAR)

    assert response.status_code == HTTPStatus.SERVICE_UNAVAILABLE
    assert response.json()["error"]["code"] == "geocoding_unavailable"


@override_settings(GEOCODING_PROVIDER="unconfigured")
def test_without_a_provider_it_is_unavailable() -> None:
    response = signed_in().get(AUTOCOMPLETE, NEAR)

    assert response.status_code == HTTPStatus.SERVICE_UNAVAILABLE


def test_signed_out_callers_are_refused_before_google_is_called() -> None:
    with mock.patch(URLOPEN) as opened:
        results = APIClient().get(AUTOCOMPLETE, NEAR)
        details = APIClient().get(DETAILS, {"session": "s-1"})

    assert {results.status_code, details.status_code} <= {
        HTTPStatus.UNAUTHORIZED,
        HTTPStatus.FORBIDDEN,
    }
    opened.assert_not_called()


@GOOGLE
def test_details_have_their_own_tighter_limit_and_typing_is_not_blocked_by_it() -> None:
    place = {
        "displayName": {"text": "Kapil Towers"},
        "formattedAddress": "Hyderabad",
        "location": {"latitude": 17.41, "longitude": 78.34},
    }
    client = signed_in()
    with mock.patch(URLOPEN, side_effect=[FakeUrlResponse(place) for _ in range(21)]):
        codes = [client.get(DETAILS, {"session": f"s-{n}"}).status_code for n in range(21)]
    assert codes[:20] == [HTTPStatus.OK] * 20
    assert codes[20] == HTTPStatus.TOO_MANY_REQUESTS

    with mock.patch(URLOPEN, return_value=_suggestions()):
        assert client.get(AUTOCOMPLETE, NEAR).status_code == HTTPStatus.OK


@GOOGLE
def test_suggestions_are_kept_only_briefly() -> None:
    with (
        mock.patch(URLOPEN, return_value=_suggestions()),
        mock.patch("apps.locations.geocoding.cache.set") as stored,
    ):
        signed_in().get(AUTOCOMPLETE, NEAR)

    assert stored.call_args.kwargs["timeout"] == 600
