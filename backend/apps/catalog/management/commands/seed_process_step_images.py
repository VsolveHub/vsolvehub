"""Point every "how it works" step at its photo.

Each sub-service has five step photos at
`/catalog/process-steps/<category>/<subcategory>/step-<1..5>.webp`; every service in that
sub-service shares them. Sub-service slugs repeat across categories (`renovation-projects`,
`consultation`), so the category is part of the path. A step's number is its `display_order`.

    python manage.py seed_process_step_images --dry-run
    python manage.py seed_process_step_images

Safe to run again, and after any catalogue import. With R2 configured the full bucket address
is saved; otherwise the `/catalog/...` path, which `upload_catalog_images` later rewrites.
"""

from typing import Any

from django.core.management.base import BaseCommand, CommandParser
from django.db import transaction

from apps.catalog.models import ServicePolicy
from apps.foundation.catalog_media import catalog_image_url

#: Categories whose pages have no "how it works" section, so they have no step photos.
EXCLUDED_CATEGORIES = {"career-jobs", "rental-services", "rooms-pg-hostel-hotels"}
STEP_COUNT = 5


def process_step_path(category_slug: str, subcategory_slug: str, step: int) -> str:
    return f"/catalog/process-steps/{category_slug}/{subcategory_slug}/step-{step}.webp"


class Command(BaseCommand):
    help = "Save each PROCESS step's photo address from its category, sub-service and number."

    def add_arguments(self, parser: CommandParser) -> None:
        parser.add_argument(
            "--dry-run", action="store_true", help="Report what would change; change nothing."
        )

    def handle(self, *_args: Any, **options: Any) -> None:
        steps = (
            ServicePolicy.objects.filter(kind=ServicePolicy.Kind.PROCESS)
            .exclude(service__subcategory__category__slug__in=EXCLUDED_CATEGORIES)
            .select_related("service__subcategory__category")
        )
        changed: list[ServicePolicy] = []
        skipped = 0
        for step in steps:
            if not 1 <= step.display_order <= STEP_COUNT:
                skipped += 1
                continue
            subcategory = step.service.subcategory
            url = catalog_image_url(
                process_step_path(subcategory.category.slug, subcategory.slug, step.display_order)
            )
            if step.image_url != url:
                step.image_url = url
                changed.append(step)

        if not options["dry_run"]:
            with transaction.atomic():
                ServicePolicy.objects.bulk_update(changed, ["image_url"], batch_size=500)
        verb = "Would update" if options["dry_run"] else "Updated"
        self.stdout.write(
            self.style.SUCCESS(
                f"{verb} {len(changed)} of {steps.count()} steps; "
                f"{skipped} skipped (step number outside 1-{STEP_COUNT})."
            )
        )
