from django.urls import path

from apps.locations.views import (
    AddressDetailView,
    AddressListCreateView,
    PlaceAutocompleteView,
    PlaceDetailsView,
    PlaceSearchView,
    ReverseGeocodeView,
    ServiceabilityCheckView,
)

app_name = "locations"

urlpatterns = [
    path("addresses/", AddressListCreateView.as_view(), name="address-list"),
    path("addresses/<uuid:address_id>/", AddressDetailView.as_view(), name="address-detail"),
    path("geocoding/reverse/", ReverseGeocodeView.as_view(), name="reverse-geocode"),
    path("geocoding/search/", PlaceSearchView.as_view(), name="place-search"),
    path("geocoding/autocomplete/", PlaceAutocompleteView.as_view(), name="place-autocomplete"),
    path("geocoding/places/<slug:place_id>/", PlaceDetailsView.as_view(), name="place-details"),
    path(
        "serviceability/check/",
        ServiceabilityCheckView.as_view(),
        name="serviceability-check",
    ),
]
