"""One catalogue search: cleaning, fillers, synonyms, endings, ranking, spelling, closest, log."""

from datetime import timedelta
from http import HTTPStatus

import pytest
from django.conf import settings
from django.core.cache import cache
from django.core.exceptions import ValidationError
from django.db import DatabaseError
from django.utils import timezone
from rest_framework.test import APIClient

from apps.catalog.models import (
    Category,
    SearchQueryLog,
    SearchSynonym,
    Service,
    ServiceVariant,
    Subcategory,
)
from apps.catalog.search import search_catalogue
from apps.catalog.tasks import delete_old_search_logs, purge_old_search_logs
from apps.pricing.models import ServiceRate
from tests.catalog.synonyms import reseed_synonyms

pytestmark = pytest.mark.django_db

URL = "/api/v1/search/"


@pytest.fixture(autouse=True)
def _fresh_throttle() -> None:
    cache.clear()
    # A transactional test elsewhere in the run flushes the seeded synonyms.
    reseed_synonyms()


def _category(slug: str, name: str, *, order: int = 0, active: bool = True) -> Category:
    return Category.objects.create(slug=slug, name=name, display_order=order, is_active=active)


def _service(
    subcategory: Subcategory,
    name: str,
    *,
    description: str = "",
    status: str = Service.Status.ACTIVE,
    priced: bool = True,
) -> Service:
    slug = name.lower().replace(" ", "-")
    service = Service.objects.create(
        subcategory=subcategory,
        slug=slug,
        name=name,
        short_description=description or f"{name}.",
        status=status,
    )
    variant = ServiceVariant.objects.create(
        service=service,
        code="standard",
        name="Standard",
        pricing_strategy=ServiceVariant.PricingStrategy.FIXED,
        booking_archetype=ServiceVariant.BookingArchetype.A1_TASK_VISIT,
        required_skill_code="technician",
        tax_category_code="technician-repair",
    )
    if priced:
        ServiceRate.objects.create(
            variant=variant,
            amount_paise=49_900,
            effective_from=timezone.now() - timedelta(days=1),
        )
    return service


@pytest.fixture
def catalogue() -> dict[str, Service]:
    """A small fixture catalogue. Never live data."""

    ac = _category("ac-services", "AC Services", order=1)
    split = Subcategory.objects.create(category=ac, slug="split-ac", name="Split AC")
    home = _category("home-cleaning", "Home Cleaning", order=2)
    deep = Subcategory.objects.create(category=home, slug="deep", name="Deep Cleaning")
    appliances = _category("appliances", "Appliances", order=3)
    heater = Subcategory.objects.create(
        category=appliances, slug="water-heater", name="Water Heater"
    )
    water = Subcategory.objects.create(
        category=appliances, slug="water-purifier", name="Water Purifier"
    )
    return {
        "ac_service": _service(split, "AC Service", description="Cleaning and gas check."),
        "ac_general": _service(split, "AC General Service", description="Routine check."),
        "ac_cooling": _service(
            split, "Cooling Issue Repair", description="Fixes an AC that is not cooling."
        ),
        "gas": _service(split, "Gas Refill", description="Included with an AC service visit."),
        "surface": _service(deep, "Surface Cleaning", description="Wipe-down of worktops."),
        "geyser": _service(
            heater, "Geyser Pipe Connection", description="Connect a geyser to the water pipe."
        ),
        "ro_repair": _service(water, "RO Repair", description="Fix a leaking purifier."),
        "ro_service": _service(water, "RO Service", description="Filter change."),
        "tap": _service(deep, "Tap Leak Repair", description="Stops a dripping tap."),
        "plumb": _service(heater, "Plumbing Repair", description="Pipes and fittings."),
        "hidden": _service(split, "AC Hidden Service", status=Service.Status.PAUSED),
        "unpriced": _service(split, "AC Unpriced Service", priced=False),
    }


def _slugs(text: str) -> list[str]:
    return [service.slug for service in search_catalogue(text).services]


@pytest.mark.parametrize("text", ["AC service", "AC service.", "A.C. service", "a c service"])
@pytest.mark.usefixtures("catalogue")
def test_spoken_text_finds_what_typed_text_finds(text: str) -> None:
    result = search_catalogue(text)

    assert result.match == "all_words"
    assert result.searched_for == "ac service"
    assert {"ac-service", "ac-general-service"} <= {s.slug for s in result.services}


@pytest.mark.usefixtures("catalogue")
def test_ac_does_not_match_the_middle_of_surface() -> None:
    assert "surface-cleaning" not in _slugs("AC")
    assert "surface-cleaning" not in _slugs("A.C. service.")


@pytest.mark.usefixtures("catalogue")
def test_fillers_are_dropped() -> None:
    result = search_catalogue("I need AC not cooling please")

    assert result.searched_for == "ac cooling"
    assert result.services[0].slug == "cooling-issue-repair"


@pytest.mark.usefixtures("catalogue")
def test_a_search_of_only_fillers_still_looks_for_the_words() -> None:
    result = search_catalogue("home")

    assert result.searched_for == "home"
    assert "surface-cleaning" in {s.slug for s in result.services} or result.match == "none"


@pytest.mark.usefixtures("catalogue")
def test_word_endings_are_trimmed() -> None:
    assert "ac-general-service" in _slugs("servicing")
    assert "ac-general-service" in _slugs("AC servicing")


@pytest.mark.usefixtures("catalogue")
def test_a_synonym_from_the_table_works() -> None:
    SearchSynonym.objects.create(phrase="Cooling Box!", means="ac")

    result = search_catalogue("cooling box service")

    assert result.searched_for == "ac service"
    assert "ac-service" in {s.slug for s in result.services}


@pytest.mark.usefixtures("catalogue")
def test_the_seeded_air_conditioner_synonyms_work() -> None:
    for text in ("air conditioner service", "air conditioning service", "a/c service"):
        result = search_catalogue(text)
        assert result.searched_for == "ac service"
        assert "ac-service" in {s.slug for s in result.services}


@pytest.mark.usefixtures("catalogue")
def test_an_inactive_synonym_is_ignored() -> None:
    SearchSynonym.objects.filter(phrase="air conditioner").update(is_active=False)

    result = search_catalogue("air conditioner service")

    assert result.searched_for != "ac service"
    assert "ac-service" not in {s.slug for s in result.services if result.match == "all_words"}


@pytest.mark.usefixtures("catalogue")
def test_a_longer_phrase_wins_over_its_first_word() -> None:
    # "air conditioner" is seeded; a shorter phrase that starts the same way must not beat it.
    SearchSynonym.objects.create(phrase="air", means="geyser")

    assert search_catalogue("air conditioner service").searched_for == "ac service"


def test_a_synonym_phrase_is_saved_cleaned() -> None:
    row = SearchSynonym.objects.create(phrase="  Cool-Box!! ", means=" AC ")

    row.refresh_from_db()
    assert (row.phrase, row.means) == ("cool box", "ac")


def test_a_synonym_phrase_is_at_most_three_words() -> None:
    with pytest.raises(ValidationError):
        SearchSynonym(phrase="one two three four", means="ac").full_clean()


def test_the_assistants_old_synonyms_are_seeded() -> None:
    means = {row.phrase: row.means for row in SearchSynonym.objects.all()}

    assert means["plumber"] == "plumb"
    assert means["fridge"] == "fridge refrigerat"
    assert means["heater"] == "geyser heater"
    assert means["air conditioner"] == "ac"
    assert means["air conditioning"] == "ac"


@pytest.mark.usefixtures("catalogue")
def test_an_exact_name_beats_a_description_mention() -> None:
    # "Gas Refill" mentions "AC service" in its description; "AC Service" is the name.
    slugs = _slugs("AC service")

    assert slugs[0] == "ac-service"
    assert slugs.index("ac-service") < slugs.index("gas-refill")


@pytest.mark.usefixtures("catalogue")
def test_equal_scores_order_by_name() -> None:
    slugs = _slugs("RO")

    assert slugs == sorted(slugs, key=lambda slug: slug) or slugs[:2] == ["ro-repair", "ro-service"]
    assert _slugs("RO") == _slugs("RO")


@pytest.mark.usefixtures("catalogue")
def test_spelling_is_fixed_only_when_nothing_matched() -> None:
    result = search_catalogue("ac sarvice")

    assert result.match == "spelling"
    assert result.searched_for == "ac service"
    assert "ac-service" in {s.slug for s in result.services}
    assert search_catalogue("AC service").match == "all_words"


@pytest.mark.usefixtures("catalogue")
def test_a_misspelt_synonym_target_is_fixed() -> None:
    result = search_catalogue("geysar pipe")

    assert "geyser-pipe-connection" in {s.slug for s in result.services}


@pytest.mark.usefixtures("catalogue")
def test_closest_services_match_some_of_the_words() -> None:
    result = search_catalogue("geyser repair")

    assert result.match == "some_words"
    assert next(s.slug for s in result.services) == "geyser-pipe-connection"
    assert len(result.services) <= 10


@pytest.mark.usefixtures("catalogue")
def test_nothing_matches_an_unknown_word() -> None:
    result = search_catalogue("xyz")

    assert result.match == "none"
    assert result.services == []


@pytest.mark.usefixtures("catalogue")
def test_a_hidden_or_unpriced_service_is_never_returned() -> None:
    for text in ("AC", "AC hidden", "AC unpriced service", "hidden service"):
        slugs = _slugs(text)
        assert "ac-hidden-service" not in slugs
        assert "ac-unpriced-service" not in slugs


@pytest.mark.usefixtures("catalogue")
def test_a_service_under_an_inactive_category_is_never_returned() -> None:
    Category.objects.filter(slug="appliances").update(is_active=False)

    assert "geyser-pipe-connection" not in _slugs("geyser")


@pytest.mark.usefixtures("catalogue")
def test_the_result_lists_at_most_fifty_services() -> None:
    sub = Subcategory.objects.get(slug="split-ac")
    for number in range(60):
        _service(sub, f"Bulk AC Job {number}")

    assert len(search_catalogue("bulk ac job").services) == 50


@pytest.mark.usefixtures("catalogue")
def test_matching_categories_are_returned() -> None:
    result = search_catalogue("AC services")

    assert [ref.slug for ref in result.categories] == ["ac-services"]


@pytest.mark.usefixtures("catalogue")
def test_an_empty_query_is_none() -> None:
    result = search_catalogue("  ...  ")

    assert (result.match, result.searched_for, result.services) == ("none", "", [])


# --- the endpoint -----------------------------------------------------------------------------


@pytest.mark.usefixtures("catalogue")
def test_the_endpoint_returns_the_documented_shape() -> None:
    response = APIClient().get(URL, {"q": "AC sarvice."})

    assert response.status_code == HTTPStatus.OK
    body = response.json()
    assert set(body) == {"query", "searched_for", "match", "services", "categories"}
    assert body["query"] == "AC sarvice."
    assert body["searched_for"] == "ac service"
    assert body["match"] == "spelling"
    first = body["services"][0]
    # The same card the category list returns.
    card = APIClient().get("/api/v1/categories/ac-services/services/").json()[0]
    assert set(first) == set(card)
    assert body["categories"] == [{"slug": "ac-services", "name": "AC Services"}]
    assert "no-store" in response["Cache-Control"]


@pytest.mark.usefixtures("catalogue")
def test_the_endpoint_needs_no_sign_in() -> None:
    assert APIClient().get(URL, {"q": "tap leak"}).status_code == HTTPStatus.OK


@pytest.mark.usefixtures("catalogue")
def test_the_endpoint_trims_the_query() -> None:
    assert APIClient().get(URL, {"q": "  tap leak  "}).json()["query"] == "tap leak"


@pytest.mark.usefixtures("catalogue")
def test_the_endpoint_rejects_an_empty_query() -> None:
    assert APIClient().get(URL, {"q": ""}).status_code == HTTPStatus.BAD_REQUEST
    assert APIClient().get(URL, {"q": "   "}).status_code == HTTPStatus.BAD_REQUEST
    assert APIClient().get(URL).status_code == HTTPStatus.BAD_REQUEST


@pytest.mark.usefixtures("catalogue")
def test_the_endpoint_rejects_a_query_over_120_characters() -> None:
    assert APIClient().get(URL, {"q": "a" * 120}).status_code == HTTPStatus.OK
    assert APIClient().get(URL, {"q": "a" * 121}).status_code == HTTPStatus.BAD_REQUEST


@pytest.mark.usefixtures("catalogue")
def test_an_unknown_input_is_rejected() -> None:
    assert (
        APIClient().get(URL, {"q": "ac", "input": "telepathy"}).status_code
        == HTTPStatus.BAD_REQUEST
    )


@pytest.mark.usefixtures("catalogue")
def test_the_endpoint_is_throttled_per_ip() -> None:
    client = APIClient()
    statuses = [client.get(URL, {"q": "ac"}).status_code for _ in range(61)]

    assert statuses[:60] == [HTTPStatus.OK] * 60
    assert statuses[60] == HTTPStatus.TOO_MANY_REQUESTS


# --- the log ----------------------------------------------------------------------------------


@pytest.mark.usefixtures("catalogue")
def test_a_search_is_logged_without_anything_else() -> None:
    APIClient().get(URL, {"q": "AC service."})
    APIClient().get(URL, {"q": "ac sarvice", "input": "voice"})
    APIClient().get(URL, {"q": "xyz"})

    rows = list(
        SearchQueryLog.objects.order_by("created_at", "id").values_list(
            "searched_for", "match", "input"
        )
    )
    assert rows == [
        ("ac service", "all_words", "typed"),
        ("ac service", "spelling", "voice"),
        ("xyz", "none", "typed"),
    ]
    assert SearchQueryLog.objects.filter(match="none").get().result_count == 0
    stored = {field.name for field in SearchQueryLog._meta.get_fields()}
    assert stored == {"id", "searched_for", "match", "result_count", "input", "created_at"}


@pytest.mark.parametrize("query", ["9876543210", "call 98765 43210", "98765-43210 ac", "123456"])
@pytest.mark.usefixtures("catalogue")
def test_a_query_with_a_phone_number_is_not_logged(query: str) -> None:
    assert APIClient().get(URL, {"q": query}).status_code == HTTPStatus.OK

    assert SearchQueryLog.objects.count() == 0


@pytest.mark.usefixtures("catalogue")
def test_a_short_number_is_logged() -> None:
    APIClient().get(URL, {"q": "2 bhk cleaning 12345"})

    assert SearchQueryLog.objects.count() == 1


@pytest.mark.usefixtures("catalogue")
def test_a_logged_query_is_at_most_120_characters() -> None:
    APIClient().get(URL, {"q": "a" * 120})

    assert len(SearchQueryLog.objects.get().searched_for) <= 120


@pytest.mark.usefixtures("catalogue")
def test_a_failed_log_write_never_fails_the_search(monkeypatch: pytest.MonkeyPatch) -> None:
    def boom(*_args: object, **_kwargs: object) -> None:
        raise DatabaseError

    monkeypatch.setattr(SearchQueryLog.objects, "create", boom)

    assert APIClient().get(URL, {"q": "tap leak"}).status_code == HTTPStatus.OK


def test_the_cleanup_deletes_rows_older_than_90_days_only() -> None:
    old = SearchQueryLog.objects.create(searched_for="old", match="none", result_count=0)
    edge = SearchQueryLog.objects.create(searched_for="edge", match="none", result_count=0)
    fresh = SearchQueryLog.objects.create(searched_for="fresh", match="none", result_count=0)
    now = timezone.now()
    SearchQueryLog.objects.filter(pk=old.pk).update(created_at=now - timedelta(days=91))
    SearchQueryLog.objects.filter(pk=edge.pk).update(created_at=now - timedelta(days=89))

    assert delete_old_search_logs(now=now) == 1

    assert set(SearchQueryLog.objects.values_list("searched_for", flat=True)) == {"edge", "fresh"}
    assert fresh.pk and purge_old_search_logs() == 0


def test_the_cleanup_is_scheduled() -> None:
    schedule = settings.CELERY_BEAT_SCHEDULE["catalog-purge-search-logs"]
    assert schedule["task"] == "apps.catalog.tasks.purge_old_search_logs"
