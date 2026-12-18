"""Set one approved service partner's starting point, travel distance and usual hours.

Built for launch, for the partner who joined before distance-based coverage, and kept for
Operations-assisted corrections. It runs the same domain commands as the partner's own profile
screen (`update_work_preferences`, `replace_partner_schedule`), so the server's rules apply
unchanged: the PIN is confirmed against the geocoder, nearby areas are derived by the server,
Operations exclusions stay in force and the weekly hours stay one shared calendar.

Safe by construction:

* Preview by default. Everything runs inside a transaction that is rolled back; ``--apply``
  commits it.
* Never touches reservations, bookings, offers, payments or consent receipts. Live reservations
  are compared before and after, and any difference aborts the run.
* Days off and dated special hours are carried over untouched when weekly hours are replaced.
* It does not record the scheduled auto-assignment agreement. Only the partner can give that,
  in the app; the command says when it is still missing.

Example (preview, then apply):

    python manage.py set_partner_work_base --partner-phone +919800000000 \\
        --latitude 17.440081 --longitude 78.348915 --pin 500032 --radius-km 10 \\
        --days 0,1,2,3,4,5 --starts 09:00 --ends 18:00
    python manage.py set_partner_work_base ... --apply
"""

from datetime import datetime, time
from typing import Any

from django.core.management.base import BaseCommand, CommandError, CommandParser
from django.db import transaction
from django.utils import timezone

from apps.assignments.models import Reservation
from apps.locations.models import ServiceAreaPostalCode
from apps.partners.coverage import locate_postal_codes
from apps.partners.exceptions import PartnerDomainError
from apps.partners.models import PartnerApplication, PartnerProfile
from apps.partners.serializers.onboarding import WorkBaseSerializer
from apps.partners.services.application import update_work_preferences
from apps.partners.services.base import ScheduleExceptionInput, ScheduleRuleInput
from apps.partners.services.schedule import replace_partner_schedule, scheduled_consent

_DAY_NAMES = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")


class _PreviewRollbackError(Exception):
    """Raised to roll a preview back after it has been printed."""


class Command(BaseCommand):
    help = (
        "Preview (default) or apply one approved service partner's starting point, travel "
        "distance and weekly hours. Bookings and reservations are never changed."
    )

    def add_arguments(self, parser: CommandParser) -> None:
        parser.add_argument("--partner-phone", required=True, help="The partner's login phone.")
        parser.add_argument("--latitude", required=True, help="Starting point, e.g. 17.440081.")
        parser.add_argument("--longitude", required=True, help="Starting point, e.g. 78.348915.")
        parser.add_argument(
            "--pin", required=True, help="The starting point's 6-digit PIN (checked by geocoder)."
        )
        parser.add_argument("--radius-km", required=True, type=int, choices=(5, 10, 15, 20))
        parser.add_argument(
            "--days",
            help="Weekly working days, Monday=0 … Sunday=6, e.g. 0,1,2,3,4,5. Omit to keep hours.",
        )
        parser.add_argument("--starts", help="Usual start time, HH:MM (24-hour).")
        parser.add_argument("--ends", help="Usual end time, HH:MM (24-hour).")
        parser.add_argument(
            "--overnight", action="store_true", help="The end time is on the next day."
        )
        parser.add_argument(
            "--instant-only",
            action="store_true",
            help="Switch the partner to instant jobs only (no scheduled auto-assignment).",
        )
        parser.add_argument("--apply", action="store_true", help="Commit. Without it: preview.")

    def handle(self, *_args: Any, **options: Any) -> None:
        partner = (
            PartnerProfile.objects.select_related("user", "application")
            .filter(user__phone_number=options["partner_phone"])
            .first()
        )
        if partner is None:
            raise CommandError("No partner has that phone number.")
        application = partner.application
        if (
            application.track != PartnerApplication.Track.SERVICES
            or application.status != PartnerApplication.Status.APPROVED
        ):
            raise CommandError("Only an approved service partner can be updated here.")
        rules = self._weekly_rules(options)

        self.stdout.write(self.style.MIGRATE_HEADING("Before"))
        self._describe(partner)
        held_before = self._live_reservations(partner)

        try:
            with transaction.atomic():
                self._apply(partner, options, rules)
                partner.refresh_from_db()
                self.stdout.write(self.style.MIGRATE_HEADING("After"))
                self._describe(partner)
                if self._live_reservations(partner) != held_before:
                    raise CommandError("Live reservations changed; nothing was saved.")
                if not options["apply"]:
                    raise _PreviewRollbackError
        except _PreviewRollbackError:
            self.stdout.write(self.style.WARNING("Preview only. Re-run with --apply to save."))
            return
        except PartnerDomainError as exc:
            raise CommandError(f"Refused: {exc}") from exc
        self.stdout.write(self.style.SUCCESS("Saved. Bookings and reservations are unchanged."))

    def _apply(
        self, partner: PartnerProfile, options: dict[str, Any], days: list[tuple[int, time, time]]
    ) -> None:
        base = WorkBaseSerializer(
            data={
                "base_latitude": options["latitude"],
                "base_longitude": options["longitude"],
                "base_postal_code": options["pin"],
                "travel_radius_km": options["radius_km"],
            }
        )
        if not base.is_valid():
            raise CommandError(f"Starting point refused: {base.errors}")
        # Resolve nearby PINs now, so the derived areas are complete rather than a cold cache.
        locate_postal_codes(
            list(
                ServiceAreaPostalCode.objects.filter(
                    service_area__is_active=True, postal_code__is_active=True
                ).values_list("postal_code__code", flat=True)
            )
        )
        user = partner.user
        # Hours first: a move copies one shared week to newly derived areas, and refuses when the
        # current areas disagree. Setting the week first gives the move one week to copy.
        if days:
            self._replace_hours(partner, days, overnight=bool(options["overnight"]))
        update_work_preferences(user=user, work_base=dict(base.validated_data))
        if options["instant_only"]:
            update_work_preferences(user=user, instant_only=True)

    @staticmethod
    def _replace_hours(
        partner: PartnerProfile, days: list[tuple[int, time, time]], *, overnight: bool
    ) -> None:
        area_ids = list(
            partner.service_area_links.filter(is_active=True).values_list(
                "service_area_id", flat=True
            )
        )
        rules: list[ScheduleRuleInput] = [
            {
                "service_area_id": area_id,
                "weekday": weekday,
                "starts_at": starts_at,
                "ends_at": ends_at,
                "ends_next_day": overnight,
            }
            for area_id in area_ids
            for weekday, starts_at, ends_at in days
        ]
        # Days off and special hours survive a weekly change, exactly as in the apps.
        kept: list[ScheduleExceptionInput] = [
            {
                "service_area_id": row.service_area_id,
                "date": row.date,
                "is_available": row.is_available,
                "starts_at": row.starts_at,
                "ends_at": row.ends_at,
                "ends_next_day": row.ends_next_day,
                "reason": row.reason,
            }
            for row in partner.availability_exceptions.filter(service_area_id__in=area_ids)
        ]
        replace_partner_schedule(user=partner.user, rules=rules, exceptions=kept)

    @staticmethod
    def _weekly_rules(options: dict[str, Any]) -> list[tuple[int, time, time]]:
        raw_days, starts, ends = options.get("days"), options.get("starts"), options.get("ends")
        if not raw_days:
            if starts or ends:
                raise CommandError("Give --days with --starts and --ends.")
            return []
        if not (starts and ends):
            raise CommandError("Give --starts and --ends with --days.")
        try:
            weekdays = sorted({int(value) for value in raw_days.split(",")})
            starts_at = datetime.strptime(starts, "%H:%M").time()
            ends_at = datetime.strptime(ends, "%H:%M").time()
        except ValueError as exc:
            raise CommandError("Days are 0-6 separated by commas; times are HH:MM.") from exc
        if any(day not in range(len(_DAY_NAMES)) for day in weekdays):
            raise CommandError("Days are 0 (Monday) to 6 (Sunday).")
        return [(day, starts_at, ends_at) for day in weekdays]

    @staticmethod
    def _live_reservations(partner: PartnerProfile) -> set[tuple[object, ...]]:
        return set(
            Reservation.objects.filter(
                partner=partner,
                status__in=(Reservation.Status.TENTATIVE, Reservation.Status.CONFIRMED),
            ).values_list("id", "status", "occupied_range")
        )

    def _describe(self, partner: PartnerProfile) -> None:
        out = self.stdout.write
        radius = f"{partner.travel_radius_km} km" if partner.travel_radius_km else "not set"
        out(f"  Starting PIN: {partner.base_postal_code or 'not set'} · travel distance: {radius}")
        out(
            f"  Instant only: {partner.instant_only} · scheduled paused: {partner.scheduled_paused}"
        )
        areas = [
            link.service_area.name
            for link in partner.service_area_links.select_related("service_area").filter(
                is_active=True
            )
        ]
        out(f"  Working areas ({len(areas)}): {', '.join(sorted(areas)) or 'none'}")
        week: dict[tuple[str, str], list[str]] = {}
        for rule in partner.availability_rules.filter(is_active=True).order_by("weekday"):
            span = (rule.starts_at.strftime("%H:%M"), rule.ends_at.strftime("%H:%M"))
            if _DAY_NAMES[rule.weekday] not in week.setdefault(span, []):
                week[span].append(_DAY_NAMES[rule.weekday])
        hours = "; ".join(f"{' '.join(d)} {a}-{b}" for (a, b), d in week.items()) or "none"
        out(f"  Weekly hours: {hours}")
        upcoming = partner.availability_exceptions.filter(date__gte=timezone.localdate()).count()
        out(f"  Upcoming dated exceptions (days off / special hours): {upcoming}")
        consent = scheduled_consent(partner)
        out(
            "  Scheduled auto-assignment agreed: "
            + (consent.accepted_at.isoformat() if consent else "NO (partner must agree in the app)")
        )
        out(f"  Live reservations: {len(self._live_reservations(partner))}")
