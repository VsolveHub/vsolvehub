"""`apply_service_prep` fills "The professional brings" and "Please keep ready", and only that.

The words come from `service_prep_content.py`; these tests read them through `prep_for` rather
than repeating them, so rewording a label does not break a test.
"""

from io import StringIO
from typing import Any

import pytest
from django.core.management import call_command
from django.core.management.base import CommandError

from apps.catalog.icons import ServiceIconKey
from apps.catalog.models import (
    A1VariantConfiguration,
    Category,
    Service,
    ServicePolicy,
    ServiceVariant,
    Subcategory,
)
from apps.catalog.service_prep_content import (
    LADDER,
    SERVICE_OVERRIDES,
    SUBCATEGORY_DEFAULTS,
    Prep,
    _prep_problems,
    label_problems,
    prep_for,
    validate_content,
)

pytestmark = pytest.mark.django_db

KEEP_READY = ServicePolicy.Kind.CUSTOMER_PROVIDES
ACTIVE = A1VariantConfiguration.Status.ACTIVE

# A trade with both lists, one with keep-ready only (quote first), and a slug that overrides its
# trade's default. The made-up slugs are not overrides, so they take the trade default.
AC_REPAIR = ("ac-services", "ac-repair-gas")
AC_PROJECTS = ("ac-services", "ac-projects")
OVERRIDDEN = ("ac-services", "ac-install-shifting", "ac-window-installation")


def _service(
    category_slug: str,
    subcategory_slug: str,
    slug: str,
    *,
    status: str = Service.Status.ACTIVE,
) -> Service:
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
        status=status,
    )


def _option(
    service: Service,
    code: str = "standard",
    *,
    equipment: list[str] | None = None,
) -> A1VariantConfiguration:
    variant = ServiceVariant.objects.create(
        service=service,
        code=code,
        name=code.title(),
        pricing_strategy=ServiceVariant.PricingStrategy.FIXED,
        booking_archetype=ServiceVariant.BookingArchetype.A1_TASK_VISIT,
        required_skill_code="ac-technician",
        tax_category_code="technician-repair",
    )
    return A1VariantConfiguration.objects.create(
        variant=variant, version=1, status=ACTIVE, required_equipment=equipment or []
    )


def _keep_ready(service: Service, *, active_only: bool = True) -> list[str]:
    rows = ServicePolicy.objects.filter(service=service, kind=KEEP_READY)
    if active_only:
        rows = rows.filter(is_active=True)
    return list(rows.order_by("display_order").values_list("text", flat=True))


def _run(*args: str) -> str:
    out = StringIO()
    call_command("apply_service_prep", *args, stdout=out)
    return out.getvalue()


def _expected(category: str, subcategory: str, slug: str) -> tuple[list[str], list[str]]:
    prep = prep_for(category=category, subcategory=subcategory, slug=slug)
    assert prep is not None
    return list(prep.tools), list(prep.keep_ready)


# --- The content ------------------------------------------------------------------------------


def test_the_content_follows_its_own_rules() -> None:
    assert validate_content() == []


@pytest.mark.parametrize(
    "label",
    [
        "List of faulty points",
        "Ends with a stop.",
        "lower case start",
        " Padded",
        "Unbelievably-long",
    ],
)
def test_a_label_that_would_not_sit_well_on_a_tile_is_flagged(label: str) -> None:
    assert label_problems(label)


def test_a_tile_sized_label_passes() -> None:
    assert label_problems("Power socket nearby") == []


@pytest.mark.parametrize("tool", ["Ladder", "Step stool", "Ironing board", "Lawn mower"])
def test_a_tool_too_big_for_a_two_wheeler_is_refused(tool: str) -> None:
    problems = _prep_problems("probe", Prep(tools=(tool,), keep_ready=("Power socket nearby",)))

    assert any("too big to carry" in problem for problem in problems)


def test_no_service_asks_the_professional_to_carry_a_ladder() -> None:
    every = [*SUBCATEGORY_DEFAULTS.values(), *SERVICE_OVERRIDES.values()]

    assert not [tool for prep in every for tool in prep.tools if "ladder" in tool.casefold()]
    # The jobs at height ask the customer for one instead.
    assert any(LADDER in prep.keep_ready for prep in every)


def test_a_one_item_list_without_its_comma_is_refused() -> None:
    # ("Steam iron") is a string, not a tuple: it would show one tool per letter.
    problems = _prep_problems("probe", Prep(tools="Steam iron"))  # type: ignore[arg-type]

    assert problems == ['probe: tools must be a tuple of labels, like ("Drill",)']


def test_career_listings_get_nothing() -> None:
    assert prep_for(category="career-jobs", subcategory="anything", slug="driver-job") is None


# --- Preview and apply ------------------------------------------------------------------------


def test_the_preview_saves_nothing() -> None:
    service = _service(*AC_REPAIR, "test-ac-repair")
    configuration = _option(service)

    output = _run()

    configuration.refresh_from_db()
    assert configuration.required_equipment == []
    assert _keep_ready(service) == []
    assert "PREVIEW" in output


def test_apply_writes_the_tools_to_every_active_option_and_the_keep_ready_rows_in_order() -> None:
    service = _service(*AC_REPAIR, "test-ac-repair")
    first, second = _option(service, "one"), _option(service, "two")
    tools, keep_ready = _expected(*AC_REPAIR, "test-ac-repair")

    output = _run("--apply")

    for configuration in (first, second):
        configuration.refresh_from_db()
        assert configuration.required_equipment == tools
    rows = ServicePolicy.objects.filter(service=service, kind=KEEP_READY).order_by("display_order")
    assert [row.text for row in rows] == keep_ready
    assert [row.display_order for row in rows] == list(range(1, len(keep_ready) + 1))
    assert all(row.title == "" and row.is_active for row in rows)
    assert "Saved." in output


def test_only_the_active_configuration_is_written() -> None:
    service = _service(*AC_REPAIR, "test-ac-repair")
    active = _option(service)
    draft = A1VariantConfiguration.objects.create(
        variant=active.variant, version=2, status=A1VariantConfiguration.Status.DRAFT
    )

    _run("--apply")

    draft.refresh_from_db()
    assert draft.required_equipment == []


def test_a_second_run_changes_nothing() -> None:
    service = _service(*AC_REPAIR, "test-ac-repair")
    _option(service)
    _run("--apply")
    rows_before = list(
        ServicePolicy.objects.filter(service=service).values_list("id", "text", "display_order")
    )

    _run("--apply", "--verbose")

    rows_after = list(
        ServicePolicy.objects.filter(service=service).values_list("id", "text", "display_order")
    )
    assert rows_after == rows_before


def test_a_slug_override_replaces_the_trade_default() -> None:
    service = _service(*OVERRIDDEN)
    configuration = _option(service)

    _run("--apply")

    configuration.refresh_from_db()
    override = SERVICE_OVERRIDES[OVERRIDDEN[2]]
    assert configuration.required_equipment == list(override.tools)
    assert _keep_ready(service) == list(override.keep_ready)


def test_a_quote_first_service_gets_keep_ready_only() -> None:
    service = _service(*AC_PROJECTS, "test-ac-project")
    _, keep_ready = _expected(*AC_PROJECTS, "test-ac-project")

    _run("--apply")

    assert _keep_ready(service) == keep_ready


def test_tools_with_no_option_to_hold_them_are_reported() -> None:
    _service(*AC_REPAIR, "test-ac-repair-no-option")

    output = _run()

    assert "no option with an active setup" in output
    assert "test-ac-repair-no-option" in output


# --- What it never touches --------------------------------------------------------------------


def test_lists_a_service_already_has_are_left_alone() -> None:
    service = _service(*AC_REPAIR, "test-ac-repair")
    configuration = _option(service, equipment=["Own tool"])
    # Switched off by Operations: still theirs, so the service is not refilled.
    ServicePolicy.objects.create(
        service=service, kind=KEEP_READY, text="Own item", display_order=1, is_active=False
    )

    _run("--apply")

    configuration.refresh_from_db()
    assert configuration.required_equipment == ["Own tool"]
    assert _keep_ready(service, active_only=False) == ["Own item"]


def test_overwrite_replaces_both_lists_and_switches_off_rows_it_no_longer_needs() -> None:
    service = _service(*AC_REPAIR, "test-ac-repair")
    configuration = _option(service, equipment=["Own tool"])
    tools, keep_ready = _expected(*AC_REPAIR, "test-ac-repair")
    extra = len(keep_ready) + 2
    for order in range(1, extra + 1):
        ServicePolicy.objects.create(
            service=service, kind=KEEP_READY, text=f"Old {order}", display_order=order
        )

    _run("--apply", "--overwrite")

    configuration.refresh_from_db()
    assert configuration.required_equipment == tools
    assert _keep_ready(service) == keep_ready
    # Nothing deleted: the spare rows are switched off.
    assert ServicePolicy.objects.filter(service=service, kind=KEEP_READY).count() == extra


def test_overwrite_empties_tools_the_content_no_longer_lists() -> None:
    # A quote-first trade lists no tools: an option there holding old ones is cleared on overwrite.
    service = _service(*AC_PROJECTS, "test-ac-project")
    configuration = _option(service, equipment=["Laptop"])

    _run("--apply")
    configuration.refresh_from_db()
    assert configuration.required_equipment == ["Laptop"]

    _run("--apply", "--overwrite")
    configuration.refresh_from_db()
    assert configuration.required_equipment == []


def test_other_policy_kinds_are_never_touched() -> None:
    service = _service(*AC_REPAIR, "test-ac-repair")
    included = ServicePolicy.objects.create(
        service=service, kind=ServicePolicy.Kind.INCLUDED, text="Gas top-up", display_order=1
    )

    _run("--apply", "--overwrite")

    included.refresh_from_db()
    assert included.is_active
    assert included.text == "Gas top-up"


def test_career_retired_and_unknown_services_are_untouched() -> None:
    career = _service("career-jobs", "drivers", "driver-job")
    career_configuration = _option(career)
    retired = _service(*AC_REPAIR, "test-ac-retired", status=Service.Status.RETIRED)
    retired_configuration = _option(retired)
    unknown = _service("ac-services", "not-a-trade", "test-unknown")

    output = _run("--apply")

    for configuration in (career_configuration, retired_configuration):
        configuration.refresh_from_db()
        assert configuration.required_equipment == []
    for service in (career, retired, unknown):
        assert _keep_ready(service, active_only=False) == []
    assert "ac-services/not-a-trade/test-unknown" in output
    assert "driver-job" not in output


# --- Choosing services ------------------------------------------------------------------------


def test_service_filter_writes_only_that_service() -> None:
    chosen = _service(*AC_REPAIR, "test-ac-repair")
    other = _service(*AC_REPAIR, "test-ac-repair-other")

    _run("--apply", "--service", "test-ac-repair")

    assert _keep_ready(chosen)
    assert _keep_ready(other) == []


@pytest.mark.parametrize(
    "args",
    [
        ("--service", "no-such-service"),
        ("--category", "no-such-category"),
        ("--category", "career-jobs"),
    ],
)
def test_a_wrong_filter_is_refused(args: tuple[str, str]) -> None:
    _service(*AC_REPAIR, "test-ac-repair")

    with pytest.raises(CommandError):
        _run(*args)


def test_it_refuses_to_run_when_the_content_breaks_its_rules(monkeypatch: Any) -> None:
    service = _service(*AC_REPAIR, "test-ac-repair")
    monkeypatch.setattr(
        "apps.catalog.management.commands.apply_service_prep.validate_content",
        lambda: ["some/trade: tools 'X.' must start with a capital or digit and have no full stop"],
    )

    with pytest.raises(CommandError, match="breaks its own rules"):
        _run("--apply")

    assert _keep_ready(service) == []


# --- Importers keep what this wrote -----------------------------------------------------------


@pytest.mark.parametrize("command", ["seed_technician_catalog", "seed_task_catalog"])
def test_a_reseed_keeps_the_tools_already_on_an_option(command: str) -> None:
    call_command(command)
    configuration = A1VariantConfiguration.objects.filter(status=ACTIVE).first()
    assert configuration is not None
    configuration.required_equipment = ["Written later"]
    configuration.save(update_fields=["required_equipment"])

    call_command(command)

    configuration.refresh_from_db()
    assert configuration.required_equipment == ["Written later"]
