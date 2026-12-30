"""Listing a vehicle: it never goes on sale without Operations, and a tool still does."""

from datetime import timedelta
from typing import Any

import pytest
from django.utils import timezone
from pytest_django.fixtures import SettingsWrapper
from rest_framework.test import APIClient

from apps.identity.models import User
from apps.notifications.models import NotificationIntent
from apps.rental.models import RentalAsset
from apps.rental.services import RentalStateError, auto_publish_asset, create_booking
from apps.rental.vehicles import listings
from apps.rental.vehicles.models import RentalVehicle, VehiclePaper
from apps.rental.vehicles.notices import send_paper_reminders
from apps.rental.vehicles.papers import delete_abandoned_uploads
from tests.rental.conftest import role_client
from tests.rental.vehicles.conftest import FILE, FakeStorage, add_paper, details

pytestmark = pytest.mark.django_db

VEHICLES = "/api/v1/partner/rentals/vehicles"
QUEUE = "/api/v1/ops/rentals/vehicles"


def state_of(client: APIClient, vehicle: RentalVehicle) -> str:
    return str(client.get(f"{VEHICLES}/{vehicle.pk}").json()["state"])


def decide(ops: Any, vehicle: RentalVehicle, **body: Any) -> Any:
    vehicle.refresh_from_db()
    return ops.post(
        f"{QUEUE}/{vehicle.pk}/decision", {"revision": vehicle.revision, **body}, format="json"
    )


class TestAdding:
    def test_a_new_vehicle_is_a_draft_that_says_what_is_missing(
        self, owner_client: Any, rental_world: Any
    ) -> None:
        response = owner_client.post(VEHICLES, details(rental_world["partner"]), format="json")

        assert response.status_code == 201
        body = response.json()
        assert body["state"] == "DRAFT"
        assert body["title"] == "Hyundai Creta"
        assert body["registration_number"] == "TS 09 AB 1234"
        assert body["late_fee_per_hour_paise"] == 15_000  # Operations' starting late fee.
        assert [photo["angle"] for photo in body["photos"]] == ["FRONT", "REAR", "LEFT", "RIGHT"]
        assert body["todo"] == [
            "Upload the registration certificate.",
            "Upload the insurance.",
            "Upload the pollution certificate.",
            "Upload the rental permit.",
        ]
        assert not listings.live_vehicles(timezone.localdate()).exists()

    def test_one_number_is_listed_once(self, owner_client: Any, draft: RentalVehicle) -> None:
        again = details(draft.asset.partner, registration_number="TS-09-AB-1234")

        response = owner_client.post(VEHICLES, again, format="json")

        assert response.status_code == 400
        assert response.json()["error"]["code"] == "vehicle_already_listed"
        assert RentalVehicle.objects.count() == RentalAsset.objects.count() == 1

    def test_deleting_a_vehicle_frees_its_number(
        self, owner_client: Any, draft: RentalVehicle
    ) -> None:
        assert owner_client.delete(f"{VEHICLES}/{draft.pk}").status_code == 204

        response = owner_client.post(VEHICLES, details(draft.asset.partner), format="json")

        assert response.status_code == 201

    @pytest.mark.parametrize(
        ("change", "code"),
        [
            ({"registration_number": "HELLO"}, "vehicle_number_invalid"),
            ({"gearbox": "GEARLESS"}, "vehicle_gearbox_invalid"),
            ({"seats": None}, "vehicle_seats_required"),
            ({"year": 1950}, "vehicle_year_invalid"),
            ({"kind": "BIKE", "gearbox": "GEARED"}, "vehicle_engine_required"),
            (
                {"photos": [{"url": "https://elsewhere.test/a.jpg", "angle": "FRONT"}]},
                "vehicle_photo_invalid",
            ),
        ],
    )
    def test_details_that_make_no_sense_are_refused(
        self, owner_client: Any, rental_world: Any, change: dict[str, Any], code: str
    ) -> None:
        body = details(rental_world["partner"], **change)

        response = owner_client.post(VEHICLES, body, format="json")

        assert response.status_code == 400
        assert response.json()["error"]["code"] == code
        assert not RentalAsset.objects.exists()

    def test_an_electric_scooter_needs_no_engine_size(
        self, owner_client: Any, rental_world: Any
    ) -> None:
        body = details(
            rental_world["partner"],
            kind="SCOOTER",
            fuel="ELECTRIC",
            gearbox="GEARLESS",
            helmet_count=2,
            registration_number="22 BH 1234 AA",
        )

        saved = owner_client.post(VEHICLES, body, format="json").json()

        assert saved["engine_cc"] is None
        assert saved["seats"] is None
        assert saved["features"] == []

    def test_nobody_can_add_one_while_self_drive_is_closed(
        self, owner_client: Any, rental_world: Any, settings: SettingsWrapper
    ) -> None:
        settings.SELF_DRIVE_ACCESS = "off"

        response = owner_client.post(VEHICLES, details(rental_world["partner"]), format="json")

        assert response.status_code == 403
        assert response.json()["error"]["code"] == "self_drive_not_open"

    def test_another_partners_vehicle_is_not_found(self, draft: RentalVehicle) -> None:
        other = User.objects.create(phone_number="+919911120009", full_name="Other")
        type(draft.asset.partner).objects.create(user=other, display_name="Other Co")
        client = role_client(other, "partner")

        assert client.get(f"{VEHICLES}/{draft.pk}").status_code == 404
        assert client.patch(f"{VEHICLES}/{draft.pk}", {}, format="json").status_code == 404
        assert client.delete(f"{VEHICLES}/{draft.pk}").status_code == 404


class TestPapers:
    def test_a_paper_is_uploaded_privately_and_waits_for_a_check(
        self, owner_client: Any, draft: RentalVehicle, storage: FakeStorage
    ) -> None:
        declared = {
            "kind": "INSURANCE",
            "content_type": storage.stored.content_type,
            "size_bytes": len(FILE),
            "sha256": storage.stored.sha256,
        }
        grant = owner_client.post(f"{VEHICLES}/{draft.pk}/papers", declared, format="json").json()
        body = owner_client.post(
            f"{VEHICLES}/{draft.pk}/papers/{grant['paper_id']}",
            {"expires_on": "2099-05-31"},
            format="json",
        ).json()

        insurance = next(paper for paper in body["papers"] if paper["kind"] == "INSURANCE")
        assert insurance["state"] == "CHECKING"
        assert insurance["expires_on"] == "2099-05-31"
        assert insurance["paper_id"] == grant["paper_id"]
        assert "view_url" not in insurance

    def test_a_file_that_is_not_the_declared_one_is_refused(
        self, owner_client: Any, draft: RentalVehicle, storage: FakeStorage
    ) -> None:
        declared = {
            "kind": "PERMIT",
            "content_type": "application/pdf",
            "size_bytes": len(FILE),
            "sha256": "0" * 64,
        }
        grant = owner_client.post(f"{VEHICLES}/{draft.pk}/papers", declared, format="json").json()

        response = owner_client.post(
            f"{VEHICLES}/{draft.pk}/papers/{grant['paper_id']}", {}, format="json"
        )

        assert storage.stored.sha256 != "0" * 64
        assert response.status_code == 400
        assert VehiclePaper.objects.get(pk=grant["paper_id"]).status == "FAILED"

    def test_an_expired_paper_cannot_be_sent_for_a_check(self, draft: RentalVehicle) -> None:
        add_paper(draft, "INSURANCE", days=-1)

        with pytest.raises(RentalStateError, match="insurance has expired"):
            listings.submit_vehicle(partner=draft.asset.partner, vehicle_id=draft.pk)


class TestApproval:
    def test_sending_a_vehicle_does_not_put_it_on_sale(
        self, owner_client: Any, draft: RentalVehicle
    ) -> None:
        response = owner_client.post(
            f"{VEHICLES}/{draft.pk}/action", {"action": "submit"}, format="json"
        )

        assert response.json()["state"] == "IN_REVIEW"
        assert not listings.live_vehicles(timezone.localdate()).exists()

    def test_the_partner_cannot_approve_it_through_any_action(
        self, owner_client: Any, waiting: RentalVehicle
    ) -> None:
        live = owner_client.post(
            f"{VEHICLES}/{waiting.pk}/action", {"action": "go-live"}, format="json"
        )
        old_app = [
            owner_client.post(f"/api/v1/partner/rentals/assets/{waiting.pk}/{action}")
            for action in ("submit", "resume")
        ]

        assert live.json()["error"]["code"] == "vehicle_not_approved"
        assert [response.status_code for response in old_app] == [404, 404]
        assert state_of(owner_client, waiting) == "IN_REVIEW"

    def test_operations_sees_the_vehicle_with_links_to_its_papers(
        self, ops: Any, waiting: RentalVehicle
    ) -> None:
        (row,) = ops.get(QUEUE).json()["results"]

        assert row["id"] == str(waiting.pk)
        assert row["registration_number"] == "TS 09 AB 1234"
        assert row["partner_phone"] == waiting.asset.partner.user.phone_number
        assert len(row["papers"]) == 4
        assert all(p["view_url"].startswith("https://storage.test/view/") for p in row["papers"])

    def test_approval_puts_it_on_sale_and_tells_the_partner(
        self, ops: Any, owner_client: Any, waiting: RentalVehicle
    ) -> None:
        assert decide(ops, waiting, action="approve").status_code == 204

        assert state_of(owner_client, waiting) == "LIVE"
        assert [v.pk for v in listings.live_vehicles(timezone.localdate())] == [waiting.pk]
        assert set(waiting.papers.values_list("status", flat=True)) == {"APPROVED"}
        notice = NotificationIntent.objects.get(template_code="rental_vehicle_approved")
        assert notice.recipient_id == waiting.asset.partner.user_id
        assert ops.get(QUEUE).json()["results"] == []

    def test_a_vehicle_told_not_to_go_live_is_approved_paused(
        self, ops: Any, owner_client: Any, waiting: RentalVehicle
    ) -> None:
        url = f"{VEHICLES}/{waiting.pk}"
        owner_client.patch(url, {"go_live_when_approved": False}, format="json")

        decide(ops, waiting, action="approve")

        assert state_of(owner_client, waiting) == "PAUSED"

    def test_details_changed_after_the_reviewer_opened_it_are_not_approved(
        self, ops: Any, owner_client: Any, waiting: RentalVehicle
    ) -> None:
        opened = waiting.revision
        owner_client.patch(f"{VEHICLES}/{waiting.pk}", {"colour": "Black"}, format="json")

        response = ops.post(
            f"{QUEUE}/{waiting.pk}/decision",
            {"action": "approve", "revision": opened},
            format="json",
        )

        assert response.status_code == 400
        assert response.json()["error"]["code"] == "vehicle_changed"
        assert state_of(owner_client, waiting) == "IN_REVIEW"

    def test_a_rejection_says_why_and_can_be_fixed(
        self, ops: Any, owner_client: Any, waiting: RentalVehicle
    ) -> None:
        assert decide(ops, waiting, action="reject").json()["error"]["code"] == (
            "vehicle_reason_required"
        )
        decide(
            ops,
            waiting,
            action="reject",
            reason="Photos are unclear",
            message="Plate is out of frame.",
        )

        body = owner_client.get(f"{VEHICLES}/{waiting.pk}").json()
        assert body["state"] == "CHANGES_NEEDED"
        assert body["reason"] == "Photos are unclear. Plate is out of frame."
        again = owner_client.post(
            f"{VEHICLES}/{waiting.pk}/action", {"action": "submit"}, format="json"
        )
        assert again.json()["state"] == "IN_REVIEW"

    def test_a_refused_paper_must_be_replaced_before_sending_again(
        self, ops: Any, owner_client: Any, waiting: RentalVehicle
    ) -> None:
        decide(
            ops,
            waiting,
            action="ask-for-paper",
            paper_kinds=["INSURANCE"],
            message="Policy number is unreadable.",
        )

        body = owner_client.get(f"{VEHICLES}/{waiting.pk}").json()
        insurance = next(paper for paper in body["papers"] if paper["kind"] == "INSURANCE")
        assert (insurance["state"], insurance["reason"]) == (
            "REJECTED",
            "Policy number is unreadable.",
        )
        assert body["todo"] == ["Replace the insurance."]

        add_paper(waiting, "INSURANCE")
        listings.submit_vehicle(partner=waiting.asset.partner, vehicle_id=waiting.pk)
        assert state_of(owner_client, waiting) == "IN_REVIEW"

    def test_only_operations_can_see_or_decide(
        self, owner_client: Any, waiting: RentalVehicle
    ) -> None:
        assert owner_client.get(QUEUE).status_code == 403
        assert decide(owner_client, waiting, action="approve").status_code == 403


class TestAfterApproval:
    @pytest.mark.parametrize(
        ("change", "state"),
        [
            ({"daily_rate_paise": 260_000}, "LIVE"),
            ({"km_limit_per_day": None}, "LIVE"),
            ({"features": []}, "LIVE"),
            ({"registration_number": "TS 09 AB 9999"}, "IN_REVIEW"),
            ({"colour": "Black"}, "IN_REVIEW"),
        ],
    )
    def test_only_a_change_operations_checked_needs_a_new_check(
        self, owner_client: Any, live: RentalVehicle, change: dict[str, Any], state: str
    ) -> None:
        body = owner_client.patch(f"{VEHICLES}/{live.pk}", change, format="json").json()

        assert body["state"] == state

    def test_a_new_cover_needs_no_check_but_a_new_photo_does(
        self, owner_client: Any, live: RentalVehicle
    ) -> None:
        url = f"{VEHICLES}/{live.pk}"
        photos = owner_client.get(url).json()["photos"]

        reordered = owner_client.patch(url, {"photos": photos[::-1]}, format="json").json()
        assert reordered["state"] == "LIVE"
        assert reordered["photos"][0]["angle"] == "RIGHT"

        fewer = owner_client.patch(url, {"photos": photos[1:]}, format="json").json()
        assert fewer["state"] == "IN_REVIEW"

    def test_a_paused_vehicle_stays_paused_after_a_new_check(
        self, ops: Any, owner_client: Any, live: RentalVehicle
    ) -> None:
        url = f"{VEHICLES}/{live.pk}"
        owner_client.post(f"{url}/action", {"action": "pause"}, format="json")
        owner_client.patch(url, {"colour": "Black"}, format="json")

        decide(ops, live, action="approve")

        assert state_of(owner_client, live) == "PAUSED"

    def test_an_expired_paper_hides_the_vehicle_at_once(
        self, owner_client: Any, live: RentalVehicle
    ) -> None:
        live.papers.filter(kind="INSURANCE").update(
            expires_on=timezone.localdate() - timedelta(days=1)
        )

        assert state_of(owner_client, live) == "PAPERS_EXPIRED"
        assert not listings.live_vehicles(timezone.localdate()).exists()
        response = owner_client.post(
            f"{VEHICLES}/{live.pk}/action", {"action": "go-live"}, format="json"
        )
        assert response.json()["error"]["code"] == "vehicle_papers_expired"

    def test_the_last_valid_day_still_counts(self, owner_client: Any, live: RentalVehicle) -> None:
        live.papers.filter(kind="INSURANCE").update(expires_on=timezone.localdate())

        assert state_of(owner_client, live) == "LIVE"

    def test_each_expiry_notice_is_sent_once(self, live: RentalVehicle) -> None:
        today = timezone.localdate()
        live.papers.filter(kind="INSURANCE").update(expires_on=today + timedelta(days=15))
        live.papers.filter(kind="PERMIT").update(expires_on=today - timedelta(days=1))

        send_paper_reminders()
        send_paper_reminders()

        codes = NotificationIntent.objects.filter(
            template_code__startswith="rental_vehicle_paper"
        ).values_list("template_code", flat=True)
        assert sorted(codes) == ["rental_vehicle_paper_expired", "rental_vehicle_paper_expiring"]


class TestOldPathsAndTools:
    def test_vehicles_are_left_out_of_every_tool_list(
        self, ops: Any, owner_client: Any, live: RentalVehicle
    ) -> None:
        visitor = APIClient()

        assert visitor.get("/api/v1/rentals").json() == []
        assert visitor.get(f"/api/v1/rentals/{live.asset.slug}").status_code == 404
        assert owner_client.get("/api/v1/partner/rentals/assets").json() == []
        assert ops.get("/api/v1/ops/rentals").json()["results"] == []

    def test_a_vehicle_cannot_be_booked_or_approved_the_tool_way(
        self, ops: Any, live: RentalVehicle, rental_world: Any
    ) -> None:
        start = timezone.localdate() + timedelta(days=2)
        with pytest.raises(RentalStateError) as refused:
            create_booking(
                customer=rental_world["customer"],
                asset_id=live.pk,
                start_date=start,
                end_date=start + timedelta(days=1),
            )
        moderated = ops.post(
            f"/api/v1/ops/rentals/{live.pk}/moderate",
            {"action": "APPROVE", "reason": "ok"},
            format="json",
        )

        assert refused.value.code == "rental_is_vehicle"
        assert moderated.json()["error"]["code"] == "rental_is_vehicle"

    def test_a_tool_still_goes_on_sale_at_once(self, rental_world: Any) -> None:
        tool = auto_publish_asset(
            partner=rental_world["partner"],
            variant_id=rental_world["variant"].id,
            title="Drill",
            daily_rate_paise=10_000,
            image_urls=["https://example.test/drill.jpg"],
            pickup_address_line="12, Main Road",
            pickup_city="Hyderabad",
            pickup_pincode="500081",
        )

        assert tool.moderation_status == "APPROVED"
        assert [row["id"] for row in APIClient().get("/api/v1/rentals").json()] == [str(tool.id)]


def test_deleting_the_account_retires_vehicles_and_deletes_the_files(
    live: RentalVehicle, storage: FakeStorage
) -> None:
    keys = set(live.papers.values_list("object_key", flat=True))

    listings.erase_partner_vehicles(live.asset.partner)
    delete_abandoned_uploads()

    live.refresh_from_db()
    assert live.retired_at is not None
    assert set(storage.deleted) == keys
    assert not live.papers.filter(object_deleted_at__isnull=True).exists()
