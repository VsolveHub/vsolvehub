"""Each "How it works" step points at its own photo (`seed_process_step_images`)."""

from io import StringIO
from typing import Any

import pytest
from django.core.management import call_command

from apps.catalog.icons import ServiceIconKey
from apps.catalog.models import Category, Service, ServicePolicy, Subcategory
from apps.catalog.serializers import ServicePolicySerializer

pytestmark = pytest.mark.django_db
MEDIA = "https://media.example.com"


def _service(category_slug: str, subcategory_slug: str, slug: str) -> Service:
    category, _ = Category.objects.get_or_create(
        slug=category_slug, defaults={"name": category_slug.title(), "icon_key": "wrench"}
    )
    subcategory, _ = Subcategory.objects.get_or_create(
        category=category, slug=subcategory_slug, defaults={"name": subcategory_slug.title()}
    )
    return Service.objects.create(
        subcategory=subcategory,
        slug=slug,
        name=slug.title(),
        icon_key=ServiceIconKey.ELECTRICAL,
        short_description="A short description.",
        description="A description.",
        status=Service.Status.ACTIVE,
    )


def _step(service: Service, order: int) -> ServicePolicy:
    return ServicePolicy.objects.create(
        service=service,
        kind=ServicePolicy.Kind.PROCESS,
        title=f"Step {order}",
        text="What happens.",
        display_order=order,
    )


def _seed(*args: str) -> str:
    out = StringIO()
    call_command("seed_process_step_images", *args, stdout=out)
    return out.getvalue()


@pytest.fixture
def r2(settings: Any) -> None:
    settings.R2_PUBLIC_ENABLED = True
    settings.R2_PUBLIC_BASE_URL = MEDIA


@pytest.mark.usefixtures("r2")
def test_each_step_gets_the_r2_photo_for_its_category_sub_service_and_number() -> None:
    service = _service("plumber", "tap-mixer", "tap-repair")
    first, fifth = _step(service, 1), _step(service, 5)

    output = _seed()

    first.refresh_from_db()
    fifth.refresh_from_db()
    assert first.image_url == f"{MEDIA}/catalog/process-steps/plumber/tap-mixer/step-1.webp"
    assert fifth.image_url == f"{MEDIA}/catalog/process-steps/plumber/tap-mixer/step-5.webp"
    assert "Updated 2 of 2 steps" in output


@pytest.mark.usefixtures("r2")
def test_a_sub_service_slug_used_in_two_categories_gets_each_categorys_photo() -> None:
    construction = _step(_service("construction", "consultation", "site-consultation"), 1)
    events = _step(_service("events", "consultation", "event-consultation"), 1)

    _seed()

    construction.refresh_from_db()
    events.refresh_from_db()
    assert construction.image_url.endswith("/process-steps/construction/consultation/step-1.webp")
    assert events.image_url.endswith("/process-steps/events/consultation/step-1.webp")


@pytest.mark.usefixtures("r2")
def test_steps_with_no_photo_and_other_kinds_stay_blank() -> None:
    service = _service("plumber", "tap-mixer", "tap-repair")
    unnumbered, sixth = _step(service, 0), _step(service, 6)
    included = ServicePolicy.objects.create(
        service=service, kind=ServicePolicy.Kind.INCLUDED, text="Verified plumber", display_order=1
    )
    job_step = _step(_service("career-jobs", "drivers", "driver-job"), 1)

    output = _seed()

    for policy in (unnumbered, sixth, included, job_step):
        policy.refresh_from_db()
        assert policy.image_url == ""
    assert "Updated 0 of 2 steps; 2 skipped" in output


@pytest.mark.usefixtures("r2")
def test_dry_run_changes_nothing_and_a_second_run_finds_nothing_to_do() -> None:
    step = _step(_service("plumber", "tap-mixer", "tap-repair"), 1)

    assert "Would update 1 of 1 steps" in _seed("--dry-run")
    step.refresh_from_db()
    assert step.image_url == ""

    _seed()
    assert "Updated 0 of 1 steps" in _seed()


def test_without_r2_the_catalog_path_is_saved_for_upload_catalog_images(settings: Any) -> None:
    settings.R2_PUBLIC_ENABLED = False
    step = _step(_service("plumber", "tap-mixer", "tap-repair"), 2)

    _seed()

    step.refresh_from_db()
    assert step.image_url == "/catalog/process-steps/plumber/tap-mixer/step-2.webp"


def test_the_step_photo_is_published_and_blank_when_there_is_none() -> None:
    service = _service("plumber", "tap-mixer", "tap-repair")
    step = _step(service, 1)
    step.image_url = f"{MEDIA}/catalog/process-steps/plumber/tap-mixer/step-1.webp"
    step.save(update_fields=("image_url",))

    assert ServicePolicySerializer(step).data["image_url"] == step.image_url
    assert ServicePolicySerializer(_step(service, 2)).data["image_url"] == ""
