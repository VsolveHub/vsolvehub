from datetime import timedelta
from http import HTTPStatus

import pytest
from django.db import IntegrityError, connection, transaction
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APIClient

from apps.catalog.icons import ServiceIconKey
from apps.catalog.models import (
    A1VariantConfiguration,
    Category,
    Service,
    ServicePolicy,
    ServiceQuestion,
    ServiceQuestionOption,
    ServiceVariant,
    Subcategory,
)
from apps.pricing.models import PricingPolicy, ServiceRate, TaskRate
from apps.requirements.management.commands.import_catalog_v3 import (
    Command as ImportCatalogV3,
)

pytestmark = pytest.mark.django_db
CURRENT_RATE_PAISE = 19_900


def _service(*, slug: str = "switch-socket-repair") -> tuple[Service, ServiceVariant]:
    category = Category.objects.create(
        slug="technician",
        name="Technician",
        icon_key="wrench",
    )
    subcategory = Subcategory.objects.create(
        category=category,
        slug="electrician",
        name="Electrician",
    )
    service = Service.objects.create(
        subcategory=subcategory,
        slug=slug,
        name="Switch / Socket Repair",
        icon_key=ServiceIconKey.ELECTRICAL,
        short_description="Repair a faulty switch or socket.",
        description="A verified electrician repairs the selected electrical point.",
        status=Service.Status.ACTIVE,
    )
    variant = ServiceVariant.objects.create(
        service=service,
        code="standard",
        name="Standard repair",
        pricing_strategy=ServiceVariant.PricingStrategy.DURATION,
        booking_archetype=ServiceVariant.BookingArchetype.A1_TASK_VISIT,
        required_skill_code="electrician",
        tax_category_code="technician-repair",
    )
    TaskRate.objects.create(
        variant=variant,
        task_code=slug,
        unit_price_paise=CURRENT_RATE_PAISE,
        base_duration_minutes=10,
        marginal_duration_minutes=30,
    )
    PricingPolicy.objects.create(
        code="m1-technician",
        version=1,
        minimum_service_subtotal_paise=CURRENT_RATE_PAISE,
        gst_rate_basis_points=1_800,
        platform_fee_mode=PricingPolicy.PlatformFeeMode.FIXED,
        platform_fee_value=2_900,
        commission_basis_points=1_800,
        commission_floor_paise=0,
        commission_cap_paise=100_000,
    )
    return service, variant


def test_public_catalog_uses_current_effective_rate() -> None:
    service, variant = _service()
    now = timezone.now()
    ServiceRate.objects.create(
        variant=variant,
        amount_paise=CURRENT_RATE_PAISE,
        effective_from=now - timedelta(days=1),
    )
    ServiceRate.objects.create(
        variant=variant,
        amount_paise=29_900,
        effective_from=now + timedelta(days=1),
    )

    categories = APIClient().get("/api/v1/categories/")
    services = APIClient().get("/api/v1/categories/technician/services/")
    detail = APIClient().get(f"/api/v1/services/{service.slug}/")

    assert categories.status_code == HTTPStatus.OK
    assert categories.json()[0]["slug"] == "technician"
    assert categories.json()[0]["subcategories"][0]["slug"] == "electrician"
    assert services.status_code == HTTPStatus.OK
    assert services.json()[0]["icon_key"] == ServiceIconKey.ELECTRICAL
    assert services.json()[0]["starting_price"] == {
        "amount_paise": CURRENT_RATE_PAISE,
        "currency": "INR",
    }
    assert detail.status_code == HTTPStatus.OK
    assert detail.json()["icon_key"] == ServiceIconKey.ELECTRICAL
    variant_payload = detail.json()["variants"][0]
    assert variant_payload["starting_price"]["amount_paise"] == CURRENT_RATE_PAISE
    assert variant_payload["fulfilment_archetype"] == "A1_TASK_VISIT"
    assert variant_payload["minimum_service_subtotal"]["amount_paise"] == CURRENT_RATE_PAISE
    assert variant_payload["task_lines"] == [
        {
            "code": "switch-socket-repair",
            "label": "Switch / Socket Repair",
            "unit_price": {"amount_paise": CURRENT_RATE_PAISE, "currency": "INR"},
            "marginal_duration_minutes": 30,
        }
    ]
    assert "pricing_strategy" not in variant_payload
    assert "recommended_duration_minutes" not in variant_payload


def test_category_subcategories_follow_their_merchandising_order() -> None:
    category = Category.objects.create(slug="electrician", name="Electrician")
    expected = (
        ("switch-socket", "Switch & socket"),
        ("fans", "Fans"),
        ("lighting", "Lights"),
        ("wiring", "Wiring"),
        ("doorbell-security", "Doorbell & security"),
        ("mcb-fuse", "MCB & fuse"),
    )
    for display_order, (slug, name) in reversed(tuple(enumerate(expected, start=1))):
        Subcategory.objects.create(
            category=category,
            slug=slug,
            name=name,
            display_order=display_order,
        )

    response = APIClient().get("/api/v1/categories/")

    assert response.status_code == HTTPStatus.OK
    assert [item["slug"] for item in response.json()[0]["subcategories"]] == [
        slug for slug, _name in expected
    ]


def test_configuration_contains_questions_options_and_policies() -> None:
    service, variant = _service()
    ServiceRate.objects.create(variant=variant, amount_paise=19_900)
    question = ServiceQuestion.objects.create(
        variant=variant,
        code="work-type",
        prompt="What do you need?",
        kind=ServiceQuestion.Kind.SINGLE_CHOICE,
        is_required=True,
    )
    ServiceQuestionOption.objects.create(
        question=question,
        code="repair",
        label="Repair a switch or socket",
    )
    ServicePolicy.objects.create(
        service=service,
        kind=ServicePolicy.Kind.INCLUDED,
        text="Verified electrician",
    )

    response = APIClient().get(f"/api/v1/services/{service.slug}/configuration/")

    assert response.status_code == HTTPStatus.OK
    payload = response.json()
    assert payload["variants"][0]["questions"][0]["code"] == "work-type"
    assert payload["variants"][0]["questions"][0]["options"][0]["code"] == "repair"
    assert payload["policies"][0]["text"] == "Verified electrician"


def test_service_without_current_rate_is_not_bookable_or_listed() -> None:
    service, variant = _service()
    ServiceRate.objects.create(
        variant=variant,
        amount_paise=19_900,
        effective_from=timezone.now() + timedelta(days=1),
    )

    listing = APIClient().get("/api/v1/categories/technician/services/")
    detail = APIClient().get(f"/api/v1/services/{service.slug}/")

    assert listing.status_code == HTTPStatus.OK
    assert listing.json() == []
    assert detail.status_code == HTTPStatus.NOT_FOUND


def test_inactive_catalog_records_are_not_exposed() -> None:
    service, variant = _service()
    ServiceRate.objects.create(variant=variant, amount_paise=19_900)
    service.status = Service.Status.PAUSED
    service.save(update_fields=("status",))

    response = APIClient().get("/api/v1/categories/technician/services/")

    assert response.status_code == HTTPStatus.OK
    assert response.json() == []


def test_compact_service_index_is_ordered_cacheable_and_contains_no_images() -> None:
    electrical_service, electrical_variant = _service()
    electrical_service.subcategory.category.display_order = 2
    electrical_service.subcategory.category.save(update_fields=("display_order",))
    ServiceRate.objects.create(variant=electrical_variant, amount_paise=CURRENT_RATE_PAISE)

    beauty = Category.objects.create(
        slug="beauty",
        name="Beauty",
        icon_key="sparkles",
        display_order=1,
    )
    face_care = Subcategory.objects.create(
        category=beauty,
        slug="face-care",
        name="Face care",
        display_order=1,
    )

    def priced_service(*, slug: str, name: str, status: str) -> Service:
        service = Service.objects.create(
            subcategory=face_care,
            slug=slug,
            name=name,
            icon_key=ServiceIconKey.FACE_CARE,
            short_description=name,
            status=status,
            display_order=1,
        )
        variant = ServiceVariant.objects.create(
            service=service,
            code="standard",
            name="Standard",
            pricing_strategy=ServiceVariant.PricingStrategy.FIXED,
            booking_archetype=ServiceVariant.BookingArchetype.A1_TASK_VISIT,
            required_skill_code="face-care",
            tax_category_code="beauty-service",
        )
        ServiceRate.objects.create(variant=variant, amount_paise=CURRENT_RATE_PAISE)
        return service

    face_cleanup = priced_service(
        slug="face-cleanup",
        name="Face Cleanup",
        status=Service.Status.ACTIVE,
    )
    priced_service(
        slug="paused-facial",
        name="Paused Facial",
        status=Service.Status.PAUSED,
    )

    response = APIClient().get("/api/v1/services/")

    assert response.status_code == HTTPStatus.OK
    assert response["Cache-Control"] == "public, max-age=300, stale-while-revalidate=600"
    payload = response.json()
    assert [item["slug"] for item in payload] == [face_cleanup.slug, electrical_service.slug]
    assert set(payload[0]) == {
        "id",
        "slug",
        "name",
        "icon_key",
        "display_order",
        "category_id",
        "category_slug",
        "category_name",
        "category_display_order",
        "subcategory_id",
        "subcategory_slug",
        "subcategory_name",
        "subcategory_display_order",
    }
    assert payload[0]["icon_key"] == ServiceIconKey.FACE_CARE
    assert payload[0]["category_slug"] == beauty.slug
    assert payload[0]["subcategory_slug"] == face_care.slug
    assert "cover" not in payload[0]
    assert "starting_price" not in payload[0]
    assert "short_description" not in payload[0]


def test_service_icon_key_is_rejected_outside_the_controlled_vocabulary() -> None:
    category = Category.objects.create(slug="repairs", name="Repairs")
    subcategory = Subcategory.objects.create(
        category=category,
        slug="general-repairs",
        name="General repairs",
    )

    with pytest.raises(IntegrityError), transaction.atomic():
        Service.objects.create(
            subcategory=subcategory,
            slug="guessed-icon-service",
            name="Guessed icon service",
            icon_key="name-derived-magic-wand",
            short_description="Must fail before publication.",
            status=Service.Status.ACTIVE,
        )


def _configuration(
    variant: ServiceVariant,
    *,
    version: int,
    status: str,
    equipment: list[object],
) -> A1VariantConfiguration:
    return A1VariantConfiguration.objects.create(
        variant=variant,
        version=version,
        status=status,
        required_equipment=equipment,
    )


def _priced_option(service: Service, *, code: str) -> ServiceVariant:
    option = ServiceVariant.objects.create(
        service=service,
        code=code,
        name=f"Option {code}",
        pricing_strategy=ServiceVariant.PricingStrategy.DURATION,
        booking_archetype=ServiceVariant.BookingArchetype.A1_TASK_VISIT,
        required_skill_code="electrician",
        tax_category_code="technician-repair",
    )
    ServiceRate.objects.create(variant=option, amount_paise=CURRENT_RATE_PAISE)
    return option


def test_service_detail_publishes_equipment_from_the_active_configuration_only() -> None:
    service, variant = _service()
    ServiceRate.objects.create(variant=variant, amount_paise=CURRENT_RATE_PAISE)
    _configuration(
        variant,
        version=1,
        status=A1VariantConfiguration.Status.RETIRED,
        equipment=["old ladder"],
    )
    _configuration(
        variant,
        version=2,
        status=A1VariantConfiguration.Status.ACTIVE,
        equipment=["screwdriver set", "drill", "measuring tape"],
    )
    _configuration(
        variant,
        version=3,
        status=A1VariantConfiguration.Status.DRAFT,
        equipment=["draft tester"],
    )
    bare = _priced_option(service, code="bare")
    _configuration(
        bare,
        version=1,
        status=A1VariantConfiguration.Status.DRAFT,
        equipment=["draft only"],
    )

    response = APIClient().get(f"/api/v1/services/{service.slug}/")

    assert response.status_code == HTTPStatus.OK
    by_code = {row["code"]: row for row in response.json()["variants"]}
    assert by_code["standard"]["equipment"] == ["screwdriver set", "drill", "measuring tape"]
    assert by_code["bare"]["equipment"] == []


def test_service_detail_equipment_is_empty_without_any_configuration() -> None:
    service, variant = _service()
    ServiceRate.objects.create(variant=variant, amount_paise=CURRENT_RATE_PAISE)

    response = APIClient().get(f"/api/v1/services/{service.slug}/")

    assert response.status_code == HTTPStatus.OK
    assert response.json()["variants"][0]["equipment"] == []


def test_service_detail_equipment_is_trimmed_and_deduplicated_ignoring_case() -> None:
    service, variant = _service()
    ServiceRate.objects.create(variant=variant, amount_paise=CURRENT_RATE_PAISE)
    _configuration(
        variant,
        version=1,
        status=A1VariantConfiguration.Status.ACTIVE,
        equipment=["Drill", "  ", "drill ", " Spirit level ", "", 7, "SPIRIT LEVEL", "tester"],
    )

    response = APIClient().get(f"/api/v1/services/{service.slug}/")

    assert response.json()["variants"][0]["equipment"] == ["Drill", "Spirit level", "tester"]


def test_category_cards_do_not_carry_equipment() -> None:
    _service_row, variant = _service()
    ServiceRate.objects.create(variant=variant, amount_paise=CURRENT_RATE_PAISE)
    _configuration(
        variant,
        version=1,
        status=A1VariantConfiguration.Status.ACTIVE,
        equipment=["drill"],
    )

    response = APIClient().get("/api/v1/categories/technician/services/")

    assert response.status_code == HTTPStatus.OK
    assert "equipment" not in response.json()[0]
    assert "variants" not in response.json()[0]


def test_customer_provides_and_faq_policies_are_published_with_title_and_text() -> None:
    service, variant = _service()
    ServiceRate.objects.create(variant=variant, amount_paise=CURRENT_RATE_PAISE)
    ServicePolicy.objects.create(
        service=service,
        kind=ServicePolicy.Kind.CUSTOMER_PROVIDES,
        text="Power point",
        display_order=1,
    )
    ServicePolicy.objects.create(
        service=service,
        kind=ServicePolicy.Kind.CUSTOMER_PROVIDES,
        text="Ladder or stool",
        display_order=2,
        is_active=False,
    )
    ServicePolicy.objects.create(
        service=service,
        kind=ServicePolicy.Kind.FAQ,
        title="Are spare parts included?",
        text="No. Parts are quoted and approved by you before they are fitted.",
        display_order=1,
    )
    ServicePolicy.objects.create(
        service=service,
        kind=ServicePolicy.Kind.FAQ,
        title="Switched off question",
        text="Never shown.",
        display_order=2,
        is_active=False,
    )

    response = APIClient().get(f"/api/v1/services/{service.slug}/")

    assert response.status_code == HTTPStatus.OK
    policies = [
        (row["kind"], row["title"], row["text"], row["display_order"])
        for row in response.json()["policies"]
    ]
    assert ("CUSTOMER_PROVIDES", "", "Power point", 1) in policies
    assert (
        "FAQ",
        "Are spare parts included?",
        "No. Parts are quoted and approved by you before they are fitted.",
        1,
    ) in policies
    assert all(text not in {"Ladder or stool", "Never shown."} for _, _, text, _ in policies)


def test_service_detail_query_count_does_not_grow_with_options() -> None:
    service, variant = _service()
    ServiceRate.objects.create(variant=variant, amount_paise=CURRENT_RATE_PAISE)
    _configuration(
        variant,
        version=1,
        status=A1VariantConfiguration.Status.ACTIVE,
        equipment=["drill"],
    )
    client = APIClient()
    url = f"/api/v1/services/{service.slug}/"
    client.get(url)  # Warm any one-off lookups so both measurements compare like with like.

    with CaptureQueriesContext(connection) as one_option:
        assert client.get(url).status_code == HTTPStatus.OK

    for code in ("second", "third", "fourth"):
        option = _priced_option(service, code=code)
        _configuration(
            option,
            version=1,
            status=A1VariantConfiguration.Status.ACTIVE,
            equipment=[f"{code} tool"],
        )

    with CaptureQueriesContext(connection) as four_options:
        response = client.get(url)

    assert response.status_code == HTTPStatus.OK
    assert len(response.json()["variants"]) == 4
    assert len(four_options) == len(one_option)


def test_catalog_import_rewrites_only_the_kinds_it_owns() -> None:
    """A re-run of the import keeps the lines Operations entered by hand."""
    service, _variant = _service()
    keep_ready = ServicePolicy.objects.create(
        service=service,
        kind=ServicePolicy.Kind.CUSTOMER_PROVIDES,
        text="Power point",
    )
    question = ServicePolicy.objects.create(
        service=service,
        kind=ServicePolicy.Kind.FAQ,
        title="Are parts included?",
        text="No, they are quoted first.",
    )
    retired = ServicePolicy.objects.create(
        service=service,
        kind=ServicePolicy.Kind.EXCLUDED,
        text="A line the template no longer has",
        display_order=9,
    )

    ImportCatalogV3._write_policies(
        service=service,
        included=("Labour for the repair",),
        excluded=(),
        good_to_know="Extra work is approved by you first.",
    )

    keep_ready.refresh_from_db()
    question.refresh_from_db()
    retired.refresh_from_db()
    assert keep_ready.is_active
    assert question.is_active
    assert not retired.is_active
    assert ServicePolicy.objects.filter(
        service=service,
        kind=ServicePolicy.Kind.INCLUDED,
        text="Labour for the repair",
        is_active=True,
    ).exists()
