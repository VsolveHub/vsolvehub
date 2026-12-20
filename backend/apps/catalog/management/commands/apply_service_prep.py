"""Fill "The professional brings" and "Please keep ready" on every service sheet.

The words live in `apps.catalog.service_prep_content`, with the rules they follow. This command
only writes them:

* the tools go into `required_equipment` of every ACTIVE `A1VariantConfiguration` of the service's
  options (the priced ones; a quote-first service has none, so it shows keep-ready only);
* the keep-ready items become the service's `CUSTOMER_PROVIDES` policy rows, in order.

    python manage.py apply_service_prep                         # preview: saves nothing
    python manage.py apply_service_prep --apply                 # saves
    python manage.py apply_service_prep --category beautician   # one category (repeatable)
    python manage.py apply_service_prep --service ac-repair     # one service (repeatable)
    python manage.py apply_service_prep --verbose               # one line per service changed
    python manage.py apply_service_prep --overwrite --apply     # also replace what is there

**Fills only what is empty.** A service that already has keep-ready rows (switched on or off), and
an option whose tool list already has a tool, is left as it is: Operations may have written it in
Django admin, and running this again must not undo them. So a second run changes nothing.
`--overwrite` makes both lists match the content, including emptying a list the content leaves
empty (a service whose tools were found wrong); keep-ready rows it no longer needs are switched
off, never deleted. A service the content says nothing about is never touched, with or without it.
Preview an overwrite first: its "replaced" counts are every list that will change.

**Safe for bookings already made.** A booking keeps its own copy of the tools from when it was
planned, and partner matching does not read them; new bookings and offers carry the new list.

The preview runs every write inside a transaction and rolls it back, so its counts are exactly
what `--apply` will do.
"""

from __future__ import annotations

from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import Any, cast

from django.core.management.base import BaseCommand, CommandError, CommandParser
from django.db import transaction
from django.db.models import Prefetch, QuerySet

from apps.catalog.models import (
    A1VariantConfiguration,
    Category,
    Service,
    ServicePolicy,
    ServiceVariant,
)
from apps.catalog.service_prep_content import EXCLUDED_CATEGORIES, prep_for, validate_content

KEEP_READY = ServicePolicy.Kind.CUSTOMER_PROVIDES

# What happened to one list on one service. Counted per category for the summary.
ADDED = "added"
REPLACED = "replaced"
KEPT = "kept"  # already filled, left alone
SAME = "same"  # already exactly the content


@dataclass
class _Report:
    """What one run did, per category slug, for the summary table."""

    services: Counter[str] = field(default_factory=Counter)
    keep_ready: dict[str, Counter[str]] = field(default_factory=dict)
    tools: dict[str, Counter[str]] = field(default_factory=dict)
    no_content: list[str] = field(default_factory=list)
    tools_without_option: list[str] = field(default_factory=list)
    lines: list[str] = field(default_factory=list)

    def count(
        self, table: dict[str, Counter[str]], category: str, outcome: str, n: int = 1
    ) -> None:
        table.setdefault(category, Counter())[outcome] += n


class Command(BaseCommand):
    help = (
        'Fill "The professional brings" (option tools) and "Please keep ready" (CUSTOMER_PROVIDES '
        "policies) from apps/catalog/service_prep_content.py. Previews unless --apply."
    )

    def add_arguments(self, parser: CommandParser) -> None:
        parser.add_argument("--apply", action="store_true", help="Save. Without it nothing is.")
        parser.add_argument(
            "--overwrite",
            action="store_true",
            help="Also replace tools and keep-ready items a service already has.",
        )
        parser.add_argument(
            "--service",
            action="append",
            default=[],
            metavar="SLUG",
            help="Only this service. Repeat for more.",
        )
        parser.add_argument(
            "--category",
            action="append",
            default=[],
            metavar="SLUG",
            help="Only this category. Repeat for more.",
        )
        parser.add_argument(
            "--verbose", action="store_true", help="Print one line per service changed."
        )

    def handle(self, *_args: Any, **options: Any) -> None:
        problems = validate_content()
        if problems:
            raise CommandError(
                "service_prep_content.py breaks its own rules; fix it first:\n  "
                + "\n  ".join(problems)
            )

        services = self._services(options["service"], options["category"])
        report = _Report()
        with transaction.atomic():
            for service in services:
                self._fill(service, overwrite=options["overwrite"], report=report)
            if not options["apply"]:
                transaction.set_rollback(True)

        self._print(report, applied=options["apply"], verbose=options["verbose"])

    # --- Which services -------------------------------------------------------------------------

    def _services(self, slugs: Sequence[str], categories: Sequence[str]) -> list[Service]:
        excluded = sorted(set(categories) & EXCLUDED_CATEGORIES)
        if excluded:
            raise CommandError(f"These categories get no content: {', '.join(excluded)}")
        unknown = sorted(set(categories) - set(Category.objects.values_list("slug", flat=True)))
        if unknown:
            raise CommandError(f"No such category: {', '.join(unknown)}")

        queryset = (
            Service.objects.exclude(status=Service.Status.RETIRED)
            .exclude(subcategory__category__slug__in=EXCLUDED_CATEGORIES)
            .select_related("subcategory__category")
            .prefetch_related(
                Prefetch(
                    "policies",
                    queryset=ServicePolicy.objects.filter(kind=KEEP_READY).order_by(
                        "display_order", "id"
                    ),
                    to_attr="keep_ready_rows",
                ),
                Prefetch("variants", queryset=self._variants(), to_attr="all_variants"),
            )
            .order_by("subcategory__category__display_order", "subcategory__category__slug", "slug")
        )
        if categories:
            queryset = queryset.filter(subcategory__category__slug__in=categories)
        if slugs:
            queryset = queryset.filter(slug__in=slugs)
        services: list[Service] = list(queryset)

        missing = sorted(set(slugs) - {service.slug for service in services})
        if missing:
            raise CommandError(
                "Not found, retired, in an excluded category or outside --category: "
                + ", ".join(missing)
            )
        return services

    @staticmethod
    def _variants() -> QuerySet[ServiceVariant]:
        return ServiceVariant.objects.order_by("display_order", "code").prefetch_related(
            Prefetch(
                "a1_configurations",
                queryset=A1VariantConfiguration.objects.filter(
                    status=A1VariantConfiguration.Status.ACTIVE
                ),
                to_attr="active_configurations",
            )
        )

    # --- Writing one service --------------------------------------------------------------------

    def _fill(self, service: Service, *, overwrite: bool, report: _Report) -> None:
        category = service.subcategory.category.slug
        report.services[category] += 1
        prep = prep_for(category=category, subcategory=service.subcategory.slug, slug=service.slug)
        if prep is None:
            report.no_content.append(f"{category}/{service.subcategory.slug}/{service.slug}")
            return

        changes: list[str] = []
        # An empty list in the content says "none": only --overwrite acts on it, by emptying what
        # an earlier run wrote (a tool list since found wrong, keep-ready items no longer asked).
        if prep.keep_ready or overwrite:
            rows = cast(list[ServicePolicy], getattr(service, "keep_ready_rows", []))
            outcome = self._write_keep_ready(service, rows, prep.keep_ready, overwrite=overwrite)
            report.count(report.keep_ready, category, outcome)
            if outcome in (ADDED, REPLACED):
                changes.append(f"keep-ready {outcome} ({len(prep.keep_ready)})")

        if prep.tools or overwrite:
            configurations = [
                configuration
                for variant in cast(list[ServiceVariant], getattr(service, "all_variants", []))
                for configuration in cast(
                    list[A1VariantConfiguration], getattr(variant, "active_configurations", [])
                )
            ]
            if prep.tools and not configurations:
                report.tools_without_option.append(service.slug)
            outcomes = Counter(
                self._write_tools(configuration, prep.tools, overwrite=overwrite)
                for configuration in configurations
            )
            for outcome, n in outcomes.items():
                report.count(report.tools, category, outcome, n)
            written = outcomes[ADDED] + outcomes[REPLACED]
            if written:
                changes.append(f"tools on {written} option(s) ({len(prep.tools)})")

        if changes:
            report.lines.append(f"{service.slug}: {'; '.join(changes)}")

    @staticmethod
    def _write_keep_ready(
        service: Service,
        rows: list[ServicePolicy],
        labels: Sequence[str],
        *,
        overwrite: bool,
    ) -> str:
        """Make the service's keep-ready rows read `labels`, reusing rows rather than adding.

        Rows are matched by position: the first row becomes the first label, and so on. Rows past
        the last label are switched off. A new row gets a blank title, as the admin note asks.
        """
        if rows and not overwrite:
            return KEPT
        if not rows and not labels:
            return SAME
        changed = False
        for position, label in enumerate(labels, start=1):
            if position <= len(rows):
                row = rows[position - 1]
                wanted = {"text": label, "title": "", "display_order": position, "is_active": True}
                fields = [name for name, value in wanted.items() if getattr(row, name) != value]
                if fields:
                    for name in fields:
                        setattr(row, name, wanted[name])
                    row.save(update_fields=fields)
                    changed = True
            else:
                ServicePolicy.objects.create(
                    service=service, kind=KEEP_READY, text=label, display_order=position
                )
                changed = True
        for row in rows[len(labels) :]:
            if row.is_active:
                row.is_active = False
                row.save(update_fields=["is_active"])
                changed = True
        if not rows:
            return ADDED
        return REPLACED if changed else SAME

    @staticmethod
    def _write_tools(
        configuration: A1VariantConfiguration, tools: Sequence[str], *, overwrite: bool
    ) -> str:
        current = configuration.required_equipment
        wanted = list(tools)
        if current == wanted:
            return SAME
        filled = isinstance(current, list) and any(
            isinstance(entry, str) and entry.strip() for entry in current
        )
        if filled and not overwrite:
            return KEPT
        configuration.required_equipment = wanted
        configuration.save(update_fields=["required_equipment"])
        return REPLACED if filled else ADDED

    # --- Summary --------------------------------------------------------------------------------

    def _print(self, report: _Report, *, applied: bool, verbose: bool) -> None:
        if verbose and report.lines:
            self.stdout.write("Changes:")
            for line in report.lines:
                self.stdout.write(f"  {line}")
            self.stdout.write("")

        header = (
            f"{'Category':<28}{'Services':>9}  "
            f"{'Keep-ready: new':>15}{'replaced':>9}{'kept':>6}{'same':>6}  "
            f"{'Tools (options): new':>20}{'replaced':>9}{'kept':>6}{'same':>6}"
        )
        self.stdout.write(header)
        self.stdout.write("-" * len(header))
        all_keep_ready: Counter[str] = Counter()
        all_tools: Counter[str] = Counter()
        for category, services in report.services.items():
            keep_ready = report.keep_ready.get(category, Counter())
            tools = report.tools.get(category, Counter())
            self.stdout.write(self._row(category, services, keep_ready, tools))
            all_keep_ready.update(keep_ready)
            all_tools.update(tools)
        self.stdout.write("-" * len(header))
        self.stdout.write(self._row("Total", report.services.total(), all_keep_ready, all_tools))

        if report.no_content:
            self.stdout.write(
                self.style.WARNING(
                    f"\n{len(report.no_content)} service(s) have no content and were not touched "
                    "(add them to service_prep_content.py):"
                )
            )
            for slug in report.no_content:
                self.stdout.write(f"  {slug}")
        if report.tools_without_option:
            self.stdout.write(
                self.style.WARNING(
                    f"\n{len(report.tools_without_option)} service(s) have tools in the content "
                    "but no option with an active setup to hold them:"
                )
            )
            for slug in report.tools_without_option:
                self.stdout.write(f"  {slug}")

        if applied:
            self.stdout.write(self.style.SUCCESS("\nSaved."))
        else:
            self.stdout.write(
                self.style.WARNING("\nPREVIEW - nothing was saved. Run again with --apply to save.")
            )

    @staticmethod
    def _row(label: str, services: int, keep_ready: Counter[str], tools: Counter[str]) -> str:
        return (
            f"{label:<28}{services:>9}  "
            f"{keep_ready[ADDED]:>15}{keep_ready[REPLACED]:>9}{keep_ready[KEPT]:>6}"
            f"{keep_ready[SAME]:>6}  "
            f"{tools[ADDED]:>20}{tools[REPLACED]:>9}{tools[KEPT]:>6}{tools[SAME]:>6}"
        )
