"""Operations copies one area's rate cards to other areas (Rides v2 D9)."""

import uuid
from typing import Any

import pytest

from apps.identity.models import Role, User, UserRole
from apps.locations.models import ServiceArea
from apps.rides.models import TAXI_RATE_FIELDS, RateCardCopy, RideRateCard
from tests.rides.helpers import customer_client, make_user, operations_client, partner_client
from tests.rides.ride_world import make_area
from tests.rides.taxi_world import outstation_card, rental_card

pytestmark = pytest.mark.django_db

COPY = "/api/v1/operations/rides/rate-cards/copy/"


@pytest.fixture
def source() -> ServiceArea:
    """A bike ride card, an SUV rental card and an SUV outstation card."""
    area = make_area()
    rental_card(area, "SUV")
    outstation_card(area, "SUV")
    return area


@pytest.fixture
def ops() -> Any:
    return operations_client(make_user("Ops Person"))


def copy(client: Any, source: ServiceArea, *targets: ServiceArea, confirm: bool = True) -> Any:
    return client.post(
        COPY,
        {
            "source_area_id": str(source.pk),
            "target_area_ids": [str(area.pk) for area in targets],
            "confirm": confirm,
        },
        format="json",
    )


def active_cards(area: ServiceArea) -> list[RideRateCard]:
    return list(RideRateCard.objects.filter(service_area=area, is_active=True))


def test_a_preview_says_what_would_be_created_and_writes_nothing(
    ops: Any, source: ServiceArea
) -> None:
    target = make_area()
    RideRateCard.objects.filter(service_area=target).delete()
    before = RideRateCard.objects.count()

    response = copy(ops, source, target, confirm=False)

    body = response.json()
    assert response.status_code == 200
    assert (body["confirmed"], body["created"], body["skipped"]) == (False, 3, 0)
    assert {card["outcome"] for card in body["cards"]} == {"will_create"}
    assert RideRateCard.objects.count() == before
    assert RateCardCopy.objects.count() == 0


def test_a_confirmed_copy_makes_the_same_cards_in_every_target(
    ops: Any, source: ServiceArea
) -> None:
    first, second = make_area(), make_area()
    for area in (first, second):
        RideRateCard.objects.filter(service_area=area).delete()

    body = copy(ops, source, first, second).json()

    assert (body["confirmed"], body["created"], body["skipped"]) == (True, 6, 0)
    for area in (first, second):
        cards = active_cards(area)
        assert sorted((c.kind, c.vehicle_type) for c in cards) == sorted(
            (c.kind, c.vehicle_type) for c in active_cards(source)
        )
        for card in cards:
            original = RideRateCard.objects.get(
                service_area=source, kind=card.kind, vehicle_type=card.vehicle_type, is_active=True
            )
            assert card.version == 1 and card.created_by is not None
            assert card.base_fare_paise == original.base_fare_paise
            assert {n: getattr(card, n) for n in TAXI_RATE_FIELDS} == {
                n: getattr(original, n) for n in TAXI_RATE_FIELDS
            }


def test_an_active_card_in_the_target_is_never_overwritten(ops: Any, source: ServiceArea) -> None:
    target = make_area()  # already has its own bike ride card
    own = RideRateCard.objects.get(service_area=target, vehicle_type="BIKE", is_active=True)
    RideRateCard.objects.filter(pk=own.pk).update(base_fare_paise=9999)

    body = copy(ops, source, target).json()

    assert (body["created"], body["skipped"]) == (2, 1)
    assert [c["outcome"] for c in body["cards"] if c["vehicle_type"] == "BIKE"] == ["exists"]
    own.refresh_from_db()
    assert (own.base_fare_paise, own.is_active, own.version) == (9999, True, 1)
    assert len(active_cards(target)) == 3


def test_copying_again_creates_nothing_and_is_still_recorded(ops: Any, source: ServiceArea) -> None:
    target = make_area()
    RideRateCard.objects.filter(service_area=target).delete()
    copy(ops, source, target)
    cards = RideRateCard.objects.count()

    body = copy(ops, source, target).json()

    assert (body["created"], body["skipped"]) == (0, 3)
    assert RideRateCard.objects.count() == cards
    assert RateCardCopy.objects.count() == 2


def test_the_preview_matches_what_the_confirmed_copy_then_does(
    ops: Any, source: ServiceArea
) -> None:
    target = make_area()

    preview = copy(ops, source, target, confirm=False).json()["cards"]
    done = copy(ops, source, target).json()["cards"]

    assert [(c["kind"], c["vehicle_type"]) for c in preview if c["outcome"] == "will_create"] == [
        (c["kind"], c["vehicle_type"]) for c in done if c["outcome"] == "created"
    ]


def test_every_confirmed_copy_is_audited_with_who_from_where_to_where(
    ops: Any, source: ServiceArea
) -> None:
    first, second = make_area(), make_area()

    copy(ops, source, first, second)

    [audit] = RateCardCopy.objects.all()
    assert audit.actor is not None and audit.actor.full_name == "Ops Person"
    assert audit.source_area_id == source.pk
    assert audit.target_area_ids == [str(first.pk), str(second.pk)]
    assert audit.created_count + audit.skipped_count == 6
    assert audit.created_at is not None


def test_a_switched_off_card_is_not_copied_and_the_source_is_untouched(
    ops: Any, source: ServiceArea
) -> None:
    RideRateCard.objects.filter(service_area=source, kind="OUTSTATION").update(is_active=False)
    target = make_area()
    RideRateCard.objects.filter(service_area=target).delete()

    def snapshot() -> list[tuple[Any, int, bool]]:
        cards = RideRateCard.objects.filter(service_area=source).order_by("kind")
        return [(c.pk, c.version, c.is_active) for c in cards]

    before = snapshot()

    body = copy(ops, source, target).json()

    assert body["created"] == 2
    assert not RideRateCard.objects.filter(service_area=target, kind="OUTSTATION").exists()
    assert snapshot() == before


def a_partner() -> User:
    user = make_user("Partner")
    role, _ = Role.objects.get_or_create(code="partner", defaults={"name": "Partner"})
    UserRole.objects.get_or_create(user=user, role=role, revoked_at=None)
    return user


def test_a_rider_may_not_copy(source: ServiceArea) -> None:
    response = copy(customer_client(make_user("Rider")), source, make_area())

    assert response.status_code == 403
    assert not RateCardCopy.objects.exists()


def test_a_captain_may_not_copy(source: ServiceArea) -> None:
    response = copy(partner_client(a_partner()), source, make_area())

    assert response.status_code == 403
    assert not RateCardCopy.objects.exists()


@pytest.mark.parametrize(
    "body",
    [
        {"target_area_ids": []},
        {"target_area_ids": ["not-a-uuid"]},
        {"target_area_ids": [str(uuid.uuid4())]},  # no such area
        {"source_area_id": "not-a-uuid"},
        {"source_area_id": None},
    ],
)
def test_bad_input_is_refused(ops: Any, source: ServiceArea, body: dict[str, Any]) -> None:
    target = make_area()
    request = {"source_area_id": str(source.pk), "target_area_ids": [str(target.pk)], **body}

    assert ops.post(COPY, request, format="json").status_code == 400
    assert not RateCardCopy.objects.exists()


def test_an_area_cannot_be_copied_onto_itself(ops: Any, source: ServiceArea) -> None:
    assert copy(ops, source, source).status_code == 400


def test_an_unknown_source_is_not_found(ops: Any) -> None:
    body = {"source_area_id": str(uuid.uuid4()), "target_area_ids": [str(make_area().pk)]}

    assert ops.post(COPY, body, format="json").status_code == 404


def test_a_source_with_no_active_cards_says_so(ops: Any) -> None:
    empty = ServiceArea.objects.create(slug="empty-area", name="Empty", timezone="Asia/Kolkata")

    response = copy(ops, empty, make_area())

    assert response.status_code == 400
    assert not RateCardCopy.objects.exists()
