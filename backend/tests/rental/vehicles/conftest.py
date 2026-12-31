"""A partner's vehicle at each point of its listing, with a private storage kept in memory."""

import hashlib
import uuid
from dataclasses import dataclass, field
from datetime import timedelta
from decimal import Decimal
from typing import Any

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone

from apps.foundation.storage import SignedReview, SignedUpload, VerifiedObject
from apps.rental.models import RentalPhotoUpload
from apps.rental.vehicles import listings, papers
from apps.rental.vehicles.models import RentalVehicle, VehiclePaper
from tests.rental.conftest import role_client

FILE = b"%PDF-1.4 a paper"
DIGEST = hashlib.sha256(FILE).hexdigest()


@dataclass
class FakeStorage:
    stored: VerifiedObject = field(
        default_factory=lambda: VerifiedObject(len(FILE), "application/pdf", DIGEST)
    )
    deleted: list[str] = field(default_factory=list)

    def create_signed_upload(self, *, object_key: str) -> SignedUpload:
        return SignedUpload(
            upload_url=f"https://storage.test/{object_key}",
            upload_token="t",  # noqa: S106 - a fake token, not a credential
            resumable_url="https://storage.test/resumable",
            expires_at=timezone.now() + timedelta(hours=2),
        )

    def verify_object(self, *, object_key: str, maximum_size_bytes: int) -> VerifiedObject:
        assert object_key and maximum_size_bytes
        return self.stored

    def create_signed_review(self, *, object_key: str, expires_in_seconds: int) -> SignedReview:
        return SignedReview(
            review_url=f"https://storage.test/view/{object_key}",
            expires_at=timezone.now() + timedelta(seconds=expires_in_seconds),
        )

    def delete_object(self, *, object_key: str) -> None:
        self.deleted.append(object_key)


@pytest.fixture
def storage(monkeypatch: pytest.MonkeyPatch) -> FakeStorage:
    fake = FakeStorage()
    monkeypatch.setattr(papers, "paper_storage", lambda: fake)
    return fake


@pytest.fixture
def owner_client(rental_world: Any) -> Any:
    return role_client(rental_world["owner"], "partner")


@pytest.fixture
def ops(db: None) -> Any:  # noqa: ARG001
    user = get_user_model().objects.create(phone_number="+919800000072", full_name="Ops Vehicles")
    return role_client(user, "operations")


def photo_urls(partner: Any, count: int = 4) -> list[str]:
    """Photos this partner really uploaded, by the address the app gets back."""
    urls = []
    for _ in range(count):
        upload = RentalPhotoUpload.objects.create(
            partner=partner,
            stored_file=f"rental-ads/{partner.pk}/{uuid.uuid4().hex}.jpg",
            original_name="photo.jpg",
            content_type="image/jpeg",
            size_bytes=10,
        )
        urls.append(f"http://testserver{upload.stored_file.url}")
    return urls


def details(partner: Any, **changes: Any) -> dict[str, Any]:
    angles = ("FRONT", "REAR", "LEFT", "RIGHT")
    return {
        "kind": "CAR",
        "make": "Hyundai",
        "model": "Creta",
        "year": 2025,
        "registration_number": "ts 09 ab 1234",
        "colour": "White",
        "fuel": "PETROL",
        "gearbox": "AUTOMATIC",
        "body_type": "SUV",
        "seats": 5,
        "features": ["AIR_CONDITIONING"],
        "photos": [
            {"url": url, "angle": angle}
            for url, angle in zip(photo_urls(partner), angles, strict=True)
        ],
        "daily_rate_paise": 250_000,
        "deposit_paise": 300_000,
        "km_limit_per_day": 300,
        "extra_km_paise": 1200,
        "pickup_address_line": "12, Ayyappa Society Main Road",
        "pickup_area": "Madhapur",
        "pickup_city": "Hyderabad",
        "pickup_pincode": "500081",
        "pickup_latitude": "17.448294",
        "pickup_longitude": "78.391487",
        **changes,
    }


def add_paper(vehicle: RentalVehicle, kind: str, *, days: int = 365) -> VehiclePaper:
    grant = papers.start_paper_upload(
        vehicle=vehicle,
        kind=kind,
        content_type="application/pdf",
        size_bytes=len(FILE),
        sha256=DIGEST,
    )
    paper = papers.verify_paper_upload(vehicle=vehicle, paper_id=grant.paper.pk)
    listings.paper_uploaded(
        vehicle_id=vehicle.pk,
        paper=paper,
        expires_on=timezone.localdate() + timedelta(days=days),
    )
    paper.refresh_from_db()
    return paper


@pytest.fixture
def draft(rental_world: Any, storage: FakeStorage) -> RentalVehicle:  # noqa: ARG001
    partner = rental_world["partner"]
    raw = details(partner)
    # What the request body's two pin fields become once checked.
    raw["pickup_pin"] = (
        Decimal(raw.pop("pickup_latitude")),
        Decimal(raw.pop("pickup_longitude")),
    )
    vehicle = listings.create_vehicle(partner=partner, details=raw)
    for kind in VehiclePaper.Kind.values:
        add_paper(vehicle, kind)
    vehicle.refresh_from_db()
    return vehicle


@pytest.fixture
def waiting(draft: RentalVehicle) -> RentalVehicle:
    listings.submit_vehicle(partner=draft.asset.partner, vehicle_id=draft.pk)
    return RentalVehicle.objects.get(pk=draft.pk)


@pytest.fixture
def live(waiting: RentalVehicle) -> RentalVehicle:
    actor = get_user_model().objects.create(phone_number="+919800000073", full_name="Reviewer")
    listings.approve_vehicle(vehicle_id=waiting.pk, revision=waiting.revision, actor=actor)
    return RentalVehicle.objects.get(pk=waiting.pk)
