"""Load placeholder Rides data so the rider flow can be tried by hand. Development only.

Two guards, copied from `seed_m2_demo`: `settings.DEBUG` must be true, and
`--i-understand-this-is-dev-only` must be passed even then.

## Placeholders

Every rate below is a **placeholder** standing in for Operations' real prices, which they set
through `operations/rides/rate-cards/`. They are not anyone's decision.

An area and vehicle type that already has an active card is left alone, so running this again,
or after Operations has set a price, never overwrites a real one.

It writes a Ride card for each Ride-tab vehicle, Pick up & Drop cards for bike and auto, and the
Taxi brief's §2 Rental and Outstation cards (docs/taxi/README.md). EV Cab copies the Cab ride
card; Premium, SUV and Innova are its money fields x 1.15, x 1.30 and x 1.50, rounded to the
rupee. The brief gives no pickup waiting for Rental and Outstation, so those cards copy the Cab
ride card's (3 free minutes, then 2 rupees a minute): a placeholder like everything else here.

It also writes PLACEHOLDER pass plans (a ₹0 launch offer for 30 days or 100 trips on any
vehicle, and a 24-hour day pass per vehicle: bike ₹19, auto ₹29, cab and EV cab ₹49, premium and
SUV ₹69, Innova ₹79, Tempo Traveller ₹99), and eight approved test captains, one per vehicle
type, with an active launch pass on +91 90000 777 01-08. The five whose vehicle can go outstation
also get an approved, dated commercial permit: without one no private trip request reaches them.

A plan whose code already exists is left alone, like a rate card. A database seeded before
26 November 2026 therefore keeps its old 24-hour `launch-pass` and its ₹49 `day-pass` for every
vehicle: switch `day-pass` off and edit `launch-pass` in Operations, or seed a fresh database.
"""

from datetime import timedelta
from fractions import Fraction
from typing import Any

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError, CommandParser
from django.db import transaction
from django.utils import timezone

from apps.identity.models import Role, User, UserRole
from apps.locations.models import ServiceArea
from apps.partners.driving_papers import valid_paper_filter
from apps.partners.models import PartnerApplication, PartnerDocument, PartnerProfile
from apps.rides.models import (
    CaptainPass,
    CaptainPassPlan,
    CaptainVehicle,
    RideKind,
    RideRateCard,
    VehicleType,
)

AREA_SLUG = "hyderabad-500032"

#: Eight approved test captains, one per vehicle type, on their own reserved number block
#: (+91 90000 777 0x). Phone, name, vehicle, plate. Not put on duty: tests do that.
TEST_CAPTAINS: tuple[tuple[str, str, str, str], ...] = (
    ("+919000077701", "Test Captain Bike", VehicleType.BIKE, "TS09TC0001"),
    ("+919000077702", "Test Captain Auto", VehicleType.AUTO, "TS09TC0002"),
    ("+919000077703", "Test Captain Cab", VehicleType.CAB, "TS09TC0003"),
    ("+919000077704", "Test Captain EV Cab", VehicleType.EV_CAB, "TS09TC0004"),
    ("+919000077705", "Test Captain Premium", VehicleType.PREMIUM, "TS09TC0005"),
    ("+919000077706", "Test Captain SUV", VehicleType.SUV, "TS09TC0006"),
    ("+919000077707", "Test Captain Innova", VehicleType.INNOVA, "TS09TC0007"),
    ("+919000077708", "Test Captain Tempo", VehicleType.TEMPO, "TS09TC0008"),
)
TEST_VEHICLE_MODELS: dict[str, str] = {
    VehicleType.BIKE: "Honda Shine",
    VehicleType.AUTO: "Bajaj RE",
    VehicleType.CAB: "Maruti Dzire",
    VehicleType.EV_CAB: "Tata Nexon EV",
    VehicleType.PREMIUM: "Honda City",
    VehicleType.SUV: "Mahindra XUV700",
    VehicleType.INNOVA: "Toyota Innova Crysta",
    VehicleType.TEMPO: "Force Traveller",
}

#: PLACEHOLDER pass plans (Taxi brief A4): a launch offer for every vehicle and a day pass per
#: vehicle. Operations sets real ones.
PLACEHOLDER_PASS_PLANS: tuple[dict[str, object], ...] = (
    {
        "code": "launch-pass",
        "name": "Launch offer",
        "price_paise": 0,
        "duration_hours": 720,
        "max_trips": 100,
        "vehicle_type": None,
    },
    *(
        {
            "code": f"day-pass-{vehicle_type.lower()}",
            "name": "Day pass",
            "price_paise": price_paise,
            "duration_hours": 24,
            "vehicle_type": vehicle_type,
        }
        for vehicle_type, price_paise in (
            (VehicleType.BIKE, 1900),
            (VehicleType.AUTO, 2900),
            (VehicleType.CAB, 4900),
            (VehicleType.EV_CAB, 4900),
            (VehicleType.PREMIUM, 6900),
            (VehicleType.SUV, 6900),
            (VehicleType.INNOVA, 7900),
            (VehicleType.TEMPO, 9900),
        )
    ),
)

#: PLACEHOLDER rates in paise. Base, included metres, per km, per minute, minimum,
#: free waiting minutes, waiting per minute.
PLACEHOLDER_RATES: dict[str, dict[str, int]] = {
    VehicleType.BIKE: {
        "base_fare_paise": 1500,
        "included_distance_m": 1000,
        "per_km_paise": 600,
        "per_minute_paise": 100,
        "minimum_fare_paise": 2500,
        "free_waiting_minutes": 3,
        "waiting_per_minute_paise": 100,
    },
    VehicleType.AUTO: {
        "base_fare_paise": 3000,
        "included_distance_m": 1500,
        "per_km_paise": 1300,
        "per_minute_paise": 150,
        "minimum_fare_paise": 3500,
        "free_waiting_minutes": 3,
        "waiting_per_minute_paise": 150,
    },
    VehicleType.CAB: {
        "base_fare_paise": 5000,
        "included_distance_m": 2000,
        "per_km_paise": 1600,
        "per_minute_paise": 200,
        "minimum_fare_paise": 8000,
        "free_waiting_minutes": 3,
        "waiting_per_minute_paise": 200,
    },
}

#: The ride card's money fields; included metres and free minutes are never multiplied.
_MONEY_FIELDS = (
    "base_fare_paise",
    "per_km_paise",
    "per_minute_paise",
    "minimum_fare_paise",
    "waiting_per_minute_paise",
)


def _cab_times(multiplier: Fraction) -> dict[str, int]:
    """The Cab ride card with its money fields x `multiplier`, rounded half up to the rupee."""
    rates = dict(PLACEHOLDER_RATES[VehicleType.CAB])
    for name in _MONEY_FIELDS:
        rupees = Fraction(rates[name], 100) * multiplier
        rates[name] = int(rupees + Fraction(1, 2)) * 100
    return rates


PLACEHOLDER_RATES[VehicleType.EV_CAB] = dict(PLACEHOLDER_RATES[VehicleType.CAB])
PLACEHOLDER_RATES[VehicleType.PREMIUM] = _cab_times(Fraction(115, 100))
PLACEHOLDER_RATES[VehicleType.SUV] = _cab_times(Fraction(130, 100))
PLACEHOLDER_RATES[VehicleType.INNOVA] = _cab_times(Fraction(150, 100))

#: Pickup waiting on Rental and Outstation cards: the Cab ride card's (a placeholder, see above).
_TAXI_WAITING = {
    "free_waiting_minutes": PLACEHOLDER_RATES[VehicleType.CAB]["free_waiting_minutes"],
    "waiting_per_minute_paise": PLACEHOLDER_RATES[VehicleType.CAB]["waiting_per_minute_paise"],
}

#: PLACEHOLDER Rental cards (Taxi brief §2), in rupees: 2 h, 4 h, 8 h (None = not offered), extra
#: per km and extra per minute.
_RENTAL_PRICES: dict[str, tuple[int | None, int, int, int, int]] = {
    VehicleType.CAB: (449, 849, 1599, 12, 2),
    VehicleType.EV_CAB: (449, 849, 1599, 12, 2),
    VehicleType.PREMIUM: (549, 999, 1899, 14, 2),
    VehicleType.SUV: (599, 1099, 1999, 15, 3),
    VehicleType.INNOVA: (799, 1399, 2499, 18, 3),
    VehicleType.TEMPO: (None, 2299, 3999, 25, 4),
}
PLACEHOLDER_RENTAL_RATES: dict[str, dict[str, Any]] = {
    vehicle_type: {
        "base_fare_paise": 0,
        "included_distance_m": 0,
        "per_km_paise": extra_km * 100,
        "per_minute_paise": extra_minute * 100,
        "minimum_fare_paise": 0,
        **_TAXI_WAITING,
        "rental_2h_paise": two * 100 if two is not None else None,
        "rental_4h_paise": four * 100,
        "rental_8h_paise": eight * 100,
    }
    for vehicle_type, (two, four, eight, extra_km, extra_minute) in _RENTAL_PRICES.items()
}

#: PLACEHOLDER Outstation cards (Taxi brief §2), in rupees per km: one way, round trip. The one-way
#: minimum is 40 km at the one-way rate; a round trip bills at least 250 km a day.
_OUTSTATION_PRICES: dict[str, tuple[int, int]] = {
    VehicleType.CAB: (15, 12),
    VehicleType.PREMIUM: (17, 14),
    VehicleType.SUV: (20, 16),
    VehicleType.INNOVA: (23, 19),
    VehicleType.TEMPO: (30, 25),
}
PLACEHOLDER_OUTSTATION_RATES: dict[str, dict[str, Any]] = {
    vehicle_type: {
        "base_fare_paise": 0,
        "included_distance_m": 0,
        "per_km_paise": one_way * 100,
        "per_minute_paise": 0,
        "minimum_fare_paise": 40 * one_way * 100,
        **_TAXI_WAITING,
        "round_trip_per_km_paise": round_trip * 100,
        "round_trip_min_km_per_day": 250,
    }
    for vehicle_type, (one_way, round_trip) in _OUTSTATION_PRICES.items()
}

#: PLACEHOLDER Pick up & Drop cards (bike and auto only): the same price fields as a ride, plus the
#: D5 limits (docs/parcel/README.md): bike 10 kg, 40 x 30 x 20 cm; auto 50 kg, 1.3 x 3.5 x 3.3 ft.
PLACEHOLDER_PARCEL_LIMITS: dict[str, dict[str, Any]] = {
    VehicleType.BIKE: {"max_parcel_weight_grams": 10_000, "parcel_size_label": "40 x 30 x 20 cm"},
    VehicleType.AUTO: {
        "max_parcel_weight_grams": 50_000,
        "parcel_size_label": "1.3 x 3.5 x 3.3 ft",
    },
}


class Command(BaseCommand):
    help = (
        "Load PLACEHOLDER Rides, Pick up & Drop, Rental and Outstation rate cards for "
        "hyderabad-500032, pass plans and test captains. Development only."
    )

    def add_arguments(self, parser: CommandParser) -> None:
        parser.add_argument(
            "--i-understand-this-is-dev-only",
            action="store_true",
            dest="acknowledged",
            help="Required. Every price this command writes is a placeholder.",
        )

    def handle(self, *args: Any, **options: Any) -> None:
        if not settings.DEBUG:
            raise CommandError(
                "seed_rides_demo writes placeholder prices and is forbidden outside local "
                "development. settings.DEBUG is False."
            )
        if not options["acknowledged"]:
            raise CommandError(
                "Pass --i-understand-this-is-dev-only. Every rate this command writes is a "
                "placeholder for Operations' real prices."
            )

        area = ServiceArea.objects.filter(slug=AREA_SLUG).first()
        if area is None:
            raise CommandError(
                f"Service area {AREA_SLUG} does not exist. Run seed_m2_demo first, which creates it."
            )

        with transaction.atomic():
            for kind, vehicle_type, rates in self._cards():
                label = f"{kind} {vehicle_type}"
                cards = RideRateCard.objects.filter(
                    service_area=area, vehicle_type=vehicle_type, kind=kind
                )
                if cards.filter(is_active=True).exists():
                    self.stdout.write(f"{label}: active card already exists, left alone.")
                    continue
                last = cards.order_by("-version").first()
                RideRateCard.objects.create(
                    service_area=area,
                    vehicle_type=vehicle_type,
                    kind=kind,
                    version=(last.version + 1) if last else 1,
                    **rates,
                )
                self.stdout.write(f"{label}: PLACEHOLDER rate card created.")

            for plan in PLACEHOLDER_PASS_PLANS:
                code = str(plan["code"])
                _, created = CaptainPassPlan.objects.get_or_create(
                    code=code, defaults={k: v for k, v in plan.items() if k != "code"}
                )
                state = "PLACEHOLDER pass plan created" if created else "already exists, left alone"
                self.stdout.write(f"{code}: {state}.")

            launch = CaptainPassPlan.objects.get(code="launch-pass")
            for phone, name, vehicle_type, plate in TEST_CAPTAINS:
                self._seed_captain(phone, name, vehicle_type, plate, launch)

        self.stdout.write(self.style.SUCCESS("Rides placeholder data is ready."))

    @staticmethod
    def _cards() -> list[tuple[str, str, dict[str, Any]]]:
        """Every card to seed: ride, parcel, rental and outstation, for each allowed vehicle."""
        cards: list[tuple[str, str, dict[str, Any]]] = [
            (RideKind.RIDE, vt, rates) for vt, rates in PLACEHOLDER_RATES.items()
        ]
        cards += [
            (RideKind.PARCEL, vt, {**PLACEHOLDER_RATES[vt], **limits})
            for vt, limits in PLACEHOLDER_PARCEL_LIMITS.items()
        ]
        cards += [(RideKind.RENTAL, vt, r) for vt, r in PLACEHOLDER_RENTAL_RATES.items()]
        cards += [(RideKind.OUTSTATION, vt, r) for vt, r in PLACEHOLDER_OUTSTATION_RATES.items()]
        return cards

    def _seed_captain(
        self, phone: str, name: str, vehicle_type: str, plate: str, plan: CaptainPassPlan
    ) -> None:
        """An approved captain with a vehicle and an active pass, ready to go on duty.

        Written directly, as `seed_trade_partners` does, so the `partner` role is granted here:
        the onboarding path that normally grants it is skipped.
        """
        user, _ = User.objects.update_or_create(phone_number=phone, defaults={"full_name": name})
        role, _ = Role.objects.get_or_create(
            code="partner", defaults={"name": "Partner", "is_system": True}
        )
        UserRole.objects.update_or_create(user=user, role=role, defaults={"revoked_at": None})
        partner, _ = PartnerProfile.objects.update_or_create(
            user=user, defaults={"display_name": name}
        )
        application, _ = PartnerApplication.objects.update_or_create(
            partner=partner,
            defaults={
                "track": PartnerApplication.Track.RIDE_CAPTAIN,
                "status": PartnerApplication.Status.APPROVED,
            },
        )
        CaptainVehicle.objects.update_or_create(
            partner=partner,
            defaults={
                "vehicle_type": vehicle_type,
                "registration_number": plate,
                "make_model": TEST_VEHICLE_MODELS[vehicle_type],
                "colour": "White",
            },
        )
        now = timezone.now()
        if vehicle_type in PLACEHOLDER_OUTSTATION_RATES:
            self._seed_permit(application)
        if not CaptainPass.objects.filter(
            partner=partner, status=CaptainPass.Status.ACTIVE, ends_at__gt=now
        ).exists():
            CaptainPass.objects.filter(partner=partner, status=CaptainPass.Status.ACTIVE).update(
                status=CaptainPass.Status.EXPIRED, updated_at=now
            )
            CaptainPass.objects.create(
                partner=partner,
                plan=plan,
                max_trips=plan.max_trips,
                status=CaptainPass.Status.ACTIVE,
                starts_at=now,
                ends_at=now + timedelta(hours=plan.duration_hours),
            )
        self.stdout.write(f"{name} ({phone}): approved, {vehicle_type}, active pass.")

    @staticmethod
    def _seed_permit(application: PartnerApplication) -> None:
        """An approved permit good for a year. No file is stored: only its row is needed."""
        kind = PartnerDocument.Kind.COMMERCIAL_PERMIT
        today = timezone.localdate()
        # Good past the longest trip that can be booked today.
        if PartnerDocument.objects.filter(
            valid_paper_filter(kind, on_day=today + timedelta(days=30)), application=application
        ).exists():
            return
        last = application.documents.filter(kind=kind).order_by("-version").first()
        version = (last.version + 1) if last else 1
        PartnerDocument.objects.create(
            application=application,
            kind=kind,
            version=version,
            object_key=f"partner-documents/demo/{application.pk}/permit-{version}.pdf",
            content_type="application/pdf",
            size_bytes=1024,
            sha256="0" * 64,
            status=PartnerDocument.Status.APPROVED,
            expires_on=today + timedelta(days=365),
        )
