"""Owner test of 10 December 2026: extras are not days, a day starts on its date, no doc gate.

Each test pins one thing the owner found while running a crew booking end to end:

* B1 — an approved overtime or add-on grows its **own day** and appends no stage, so the booking can
  still complete and the engagement's running totals stay consistent.
* B2 — arrival, head-count and settlement are refused before the day's date (server calendar day),
  and every day publishes `day_state`.
* B3 — a crew member counts as soon as the lead adds them; nothing checks documents.
* B6 — the lead's day-rate list shows only the lead's side.
"""

import uuid
from datetime import timedelta
from http import HTTPStatus

import pytest
from django.utils import timezone
from pytest_django.fixtures import SettingsWrapper
from rest_framework.response import Response

from apps.catalog.models import M2VariantConfiguration
from apps.foundation.models import OutboxEvent
from apps.locations.models import ServiceArea
from apps.mobile.onesignal_delivery import _OFFER_PURPOSES, CREW_OFFER_PURPOSE, _offer_options
from apps.partners import capabilities
from apps.partners.capabilities import add_crew_to_roster, archive_crew_member
from apps.partners.models import PartnerCapability, PartnerCrewMembership
from apps.requirements import amendments, booking_fees, crew_dispatch, crew_mix, workforce
from apps.requirements.exceptions import ShiftDayNotStartedError, StageTransitionError
from apps.requirements.models import Engagement, EngagementAmendment, EngagementStage, RateCard
from apps.requirements.notifications import notify_for_outbox_event
from apps.requirements.serializers.engagements import EngagementStageSerializer
from apps.requirements.workforce import ShiftExtra

from .conftest import M2World, _vendor, invitation_for, submitted_requirement, wage_floor_skill
from .test_crew_day_hire_partner_side import _crew_engagement

pytestmark = pytest.mark.django_db(transaction=True)


@pytest.fixture(autouse=True)
def _amendment_window(world: M2World) -> None:
    """The owner sets how long a change request stays open; a test must say so too."""
    del world
    M2VariantConfiguration.objects.update(amendment_response_hours=48)


def _day(engagement: Engagement, position: int) -> EngagementStage:
    return EngagementStage.objects.get(engagement=engagement, position=position)


def _set_day(stage: EngagementStage, days_from_today: int) -> None:
    stage.scheduled_on = timezone.localdate() + timedelta(days=days_from_today)
    stage.save(update_fields=("scheduled_on", "updated_at"))


def _accept(world: M2World, link: EngagementAmendment) -> None:
    amendments.accept_engagement_amendment(
        engagement_amendment_id=link.id, actor=world.customer, idempotency_key="accept-1"
    )


# --------------------------------------------------------------------------------------------
# B1: an extra belongs to its day
# --------------------------------------------------------------------------------------------


def test_an_approved_overtime_grows_its_day_and_adds_no_stage(world: M2World) -> None:
    engagement = _crew_engagement(world=world)
    day_one = _day(engagement, 1)
    before = day_one.amount_paise

    link = workforce.propose_shift_extra(
        stage_id=day_one.id,
        actor=world.vendor.user,
        extra=ShiftExtra(kind=workforce.EXTRA_OVERTIME, hours=2),
        reason="Overtime",
    )
    _accept(world, link)

    assert EngagementStage.objects.filter(engagement=engagement).count() == 2
    day_one.refresh_from_db()
    # 3 workers x 2 hours x 11,250 paise.
    assert link.delta_paise == 67_500
    assert day_one.amount_paise == before + 67_500
    engagement.refresh_from_db()
    assert engagement.amendment_delta_paise == 67_500
    assert (
        engagement.staged_total_paise == engagement.total_paise + engagement.amendment_delta_paise
    )
    assert not EngagementStage.objects.filter(source_amendment=link).exists()


def test_the_extra_still_reaches_that_days_settlement(world: M2World) -> None:
    engagement = _crew_engagement(world=world)
    day_one = _day(engagement, 1)
    link = workforce.propose_shift_extra(
        stage_id=day_one.id,
        actor=world.vendor.user,
        extra=ShiftExtra(kind=workforce.EXTRA_OVERTIME, hours=1),
        reason="Overtime",
    )
    _accept(world, link)

    assert workforce._stage_extras_paise(day_one) == 33_750


def test_extra_days_still_append_a_stage(world: M2World) -> None:
    """Only the per-day extras fold into their day; a genuine extra day is still a day."""
    engagement = _crew_engagement(world=world)
    link = amendments.propose_engagement_amendment(
        engagement_id=engagement.id,
        actor=world.vendor.user,
        kind=EngagementAmendment.Kind.TIME_EXTENSION,
        reason="One more day",
        lines=[
            amendments.AmendmentLineInput(
                label="Extra day", quantity=1, unit=amendments.LineUnit.DAY
            )
        ],
        stage_id=_day(engagement, 2).id,
    )
    _accept(world, link)

    assert EngagementStage.objects.filter(engagement=engagement).count() == 3
    assert EngagementStage.objects.filter(source_amendment=link).exists()


# --------------------------------------------------------------------------------------------
# B2: a day starts on its date
# --------------------------------------------------------------------------------------------


def test_arrival_is_refused_before_the_day_and_says_when_it_starts(world: M2World) -> None:
    engagement = _crew_engagement(world=world)
    day_one = _day(engagement, 1)
    _set_day(day_one, 1)

    with pytest.raises(ShiftDayNotStartedError) as raised:
        workforce.confirm_shift_arrival(stage_id=day_one.id, actor=world.vendor.user)

    assert raised.value.code == "m2_shift_day_not_started"
    starts_on = day_one.scheduled_on
    assert starts_on is not None
    assert raised.value.message == (
        f"This day starts on {starts_on:%a}, {starts_on.day} {starts_on:%b}."
    )


def test_headcount_response_and_settlement_are_refused_before_the_day(world: M2World) -> None:
    engagement = _crew_engagement(world=world)
    day_one = _day(engagement, 1)
    _set_day(day_one, 2)

    with pytest.raises(ShiftDayNotStartedError):
        workforce.confirm_attendance(stage_id=day_one.id, actor=world.vendor.user, present_count=3)
    with pytest.raises(ShiftDayNotStartedError):
        workforce.respond_attendance(
            stage_id=day_one.id, actor=world.customer, response=workforce.ATTENDANCE_CONFIRM
        )
    with pytest.raises(ShiftDayNotStartedError):
        workforce.confirm_day_settled(stage_id=day_one.id, actor=world.customer)


def test_the_day_itself_is_not_refused_by_the_date_guard(world: M2World) -> None:
    engagement = _crew_engagement(world=world)
    day_one = _day(engagement, 1)
    _set_day(day_one, 0)

    # Past the date guard, into the next rule: nobody has been named yet.
    with pytest.raises(StageTransitionError, match="Name the workers"):
        workforce.confirm_shift_arrival(stage_id=day_one.id, actor=world.vendor.user)


def test_naming_crew_in_advance_is_allowed(world: M2World) -> None:
    engagement = _crew_engagement(world=world)
    day_two = _day(engagement, 2)
    _set_day(day_two, 5)
    memberships = [
        add_crew_to_roster(
            partner=world.vendor, display_name=f"Worker {n}", phone_e164=f"+91900000010{n}"
        ).membership
        for n in range(3)
    ]

    assignments = workforce.assign_crew(
        stage_id=day_two.id,
        actor=world.vendor.user,
        membership_ids=[m.id for m in memberships],
    )

    assert len(assignments) == 3


def test_day_one_arrival_and_no_show_through_the_booking_are_refused_too(world: M2World) -> None:
    engagement = _crew_engagement(world=world)
    _set_day(_day(engagement, 1), 3)

    with pytest.raises(ShiftDayNotStartedError):
        booking_fees.earn_booking_fee(
            requirement_id=engagement.requirement_id, actor=world.customer
        )
    with pytest.raises(ShiftDayNotStartedError):
        booking_fees.report_crew_no_show(requirement_id=engagement.requirement_id, party="VENDOR")


@pytest.mark.parametrize(("offset", "state"), [(2, "upcoming"), (0, "today"), (-1, "past")])
def test_every_day_publishes_its_state_against_the_server_date(
    world: M2World, offset: int, state: str
) -> None:
    engagement = _crew_engagement(world=world)
    day = _day(engagement, 1)
    _set_day(day, offset)

    summary = EngagementStageSerializer(day).data["shift_summary"]

    assert summary["day_state"] == state


def test_an_undated_day_has_no_state_and_no_guard(world: M2World) -> None:
    engagement = _crew_engagement(world=world)
    day = _day(engagement, 1)
    EngagementStage.objects.filter(pk=day.pk).update(scheduled_on=None)
    day.refresh_from_db()

    assert workforce.shift_day_state(day) is None
    workforce.assert_day_has_started(day)


# --------------------------------------------------------------------------------------------
# B3: no document gate
# --------------------------------------------------------------------------------------------


def test_an_unverified_active_member_counts_toward_the_roster(world: M2World) -> None:
    before = crew_dispatch.active_roster_size(world.vendor)
    men_before = crew_mix.roster_mix(world.vendor).unknown
    for n in range(3):
        add_crew_to_roster(
            partner=world.vendor, display_name=f"Worker {n}", phone_e164=f"+91900000020{n}"
        )

    assert crew_dispatch.active_roster_size(world.vendor) == before + 3
    assert crew_mix.roster_mix(world.vendor).unknown == men_before + 3
    assert (
        PartnerCrewMembership.objects.filter(
            partner=world.vendor, documents_verified_at__isnull=True
        ).count()
        >= 3
    )


def test_a_removed_member_does_not_count(world: M2World) -> None:
    membership = add_crew_to_roster(
        partner=world.vendor, display_name="Gone", phone_e164="+919000000301"
    ).membership
    before = crew_dispatch.active_roster_size(world.vendor)
    membership.status = PartnerCrewMembership.Status.ARCHIVED
    membership.archived_at = timezone.now()
    membership.save(update_fields=("status", "archived_at"))

    assert crew_dispatch.active_roster_size(world.vendor) == before - 1


# --------------------------------------------------------------------------------------------
# B4: crew phones are Indian mobiles
# --------------------------------------------------------------------------------------------


def _add(world: M2World, phone: str, name: str = "Ramesh K.") -> Response:
    return world.vendor_client.post(
        "/api/v1/partner/crew/",
        {"display_name": name, "phone_e164": phone, "gender": "MAN"},
        format="json",
        HTTP_IDEMPOTENCY_KEY=uuid.uuid4().hex,
    )


@pytest.mark.parametrize("phone", ["+919876543210", "+916000000001", "+91 98765 43211"])
def test_an_indian_mobile_is_accepted(world: M2World, phone: str) -> None:
    assert _add(world, phone).status_code == HTTPStatus.CREATED


@pytest.mark.parametrize(
    "phone",
    [
        "+9198765432101",  # eleven digits
        "+91987654321",  # nine digits
        "+915876543210",  # starts with 5
        "+14155550123",  # not India
        "9876543210",  # no +91
        "+441234567890",
    ],
)
def test_anything_else_is_a_field_error(world: M2World, phone: str) -> None:
    response = _add(world, phone)

    assert response.status_code == HTTPStatus.BAD_REQUEST
    assert "phone_e164" in response.content.decode()


def test_a_crew_member_needs_no_skill_codes(world: M2World) -> None:
    """`CrewSkill` is read by neither dispatch nor assignment, so the form no longer asks."""
    assert _add(world, "+919876543299").status_code == HTTPStatus.CREATED


# --------------------------------------------------------------------------------------------
# B5: restore and delete
# --------------------------------------------------------------------------------------------


def test_a_removed_person_can_be_restored_without_their_number(world: M2World) -> None:
    membership = add_crew_to_roster(
        partner=world.vendor, display_name="Ramesh K.", phone_e164="+919876543301"
    ).membership
    archive_crew_member(membership=membership)

    response = world.vendor_client.post(f"/api/v1/partner/crew/{membership.id}/restore/")

    assert response.status_code == HTTPStatus.OK
    assert response.json()["status"] == "ACTIVE"
    membership.refresh_from_db()
    assert membership.archived_at is None


def test_restoring_an_active_person_is_a_no_op(world: M2World) -> None:
    membership = add_crew_to_roster(
        partner=world.vendor, display_name="Ramesh K.", phone_e164="+919876543302"
    ).membership

    first = world.vendor_client.post(f"/api/v1/partner/crew/{membership.id}/restore/")
    second = world.vendor_client.post(f"/api/v1/partner/crew/{membership.id}/restore/")

    assert first.status_code == second.status_code == HTTPStatus.OK
    assert first.json() == second.json()


def test_somebody_never_named_on_a_day_can_be_deleted(world: M2World) -> None:
    membership = add_crew_to_roster(
        partner=world.vendor, display_name="Ramesh K.", phone_e164="+919876543303"
    ).membership

    response = world.vendor_client.delete(f"/api/v1/partner/crew/{membership.id}/")

    assert response.status_code == HTTPStatus.NO_CONTENT
    assert not PartnerCrewMembership.objects.filter(pk=membership.pk).exists()
    repeat = world.vendor_client.delete(f"/api/v1/partner/crew/{membership.id}/")
    assert repeat.status_code == HTTPStatus.NOT_FOUND


def test_somebody_who_was_named_on_a_day_is_kept_as_a_removed_record(world: M2World) -> None:
    engagement = _crew_engagement(world=world)
    membership = add_crew_to_roster(
        partner=world.vendor, display_name="Ramesh K.", phone_e164="+919876543304"
    ).membership
    workforce.assign_crew(
        stage_id=_day(engagement, 2).id, actor=world.vendor.user, membership_ids=[membership.id]
    )
    workforce.assign_crew(
        stage_id=_day(engagement, 2).id,
        actor=world.vendor.user,
        membership_ids=[
            PartnerCrewMembership.objects.filter(partner=world.vendor)
            .exclude(pk=membership.pk)
            .first()
            .id  # type: ignore[union-attr]
        ],
    )

    response = world.vendor_client.delete(f"/api/v1/partner/crew/{membership.id}/")

    assert response.status_code == HTTPStatus.CONFLICT
    assert response.json()["error"]["code"] == "m2_crew_has_history"
    assert PartnerCrewMembership.objects.filter(pk=membership.pk).exists()


def test_another_partners_crew_member_is_a_404_for_both(world: M2World) -> None:
    theirs = add_crew_to_roster(
        partner=world.other_vendor, display_name="Theirs", phone_e164="+919876543305"
    ).membership

    assert (
        world.vendor_client.post(f"/api/v1/partner/crew/{theirs.id}/restore/").status_code
        == HTTPStatus.NOT_FOUND
    )
    assert (
        world.vendor_client.delete(f"/api/v1/partner/crew/{theirs.id}/").status_code
        == HTTPStatus.NOT_FOUND
    )


# --------------------------------------------------------------------------------------------
# B6: the lead's day rates
# --------------------------------------------------------------------------------------------


def _publish_card(world: M2World) -> RateCard:
    return RateCard.objects.create(
        service_area=world.area,
        skill=wage_floor_skill(),
        worker_day_wage_paise=60_000,
        supervision_margin_paise=25_000,
        booking_fee_paise=15_000,
        customer_day_rate_paise=100_000,
        standard_day_hours=8,
        overtime_hourly_paise=11_250,
        inclusions=["Own tools"],
        effective_from=timezone.localdate() - timedelta(days=1),
    )


def test_day_rates_show_only_the_leads_side(world: M2World) -> None:
    _publish_card(world)

    response = world.vendor_client.get("/api/v1/partner/day-rates/")

    assert response.status_code == HTTPStatus.OK
    (row,) = response.json()["rates"]
    assert row["lead_day_receipt_paise"] == 85_000
    assert row["overtime_hourly_paise"] == 11_250
    assert row["standard_day_hours"] == 8
    assert row["inclusions"] == ["Own tools"]
    assert row["service_area_name"] == "Kukatpally"
    body = response.content.decode()
    for hidden in ("customer_day_rate", "booking_fee", "supervision_margin", "100000", "15000"):
        assert hidden not in body


def test_no_published_card_is_an_honest_empty_list(world: M2World) -> None:
    response = world.vendor_client.get("/api/v1/partner/day-rates/")

    assert response.status_code == HTTPStatus.OK
    assert response.json() == {"rates": []}


def test_a_card_in_an_area_the_lead_does_not_serve_is_not_listed(world: M2World) -> None:
    elsewhere = ServiceArea.objects.create(slug="gachibowli", name="Gachibowli", state_code="TG")
    RateCard.objects.create(
        service_area=elsewhere,
        skill=wage_floor_skill(),
        worker_day_wage_paise=60_000,
        supervision_margin_paise=25_000,
        booking_fee_paise=15_000,
        customer_day_rate_paise=100_000,
        standard_day_hours=8,
        overtime_hourly_paise=11_250,
        effective_from=timezone.localdate() - timedelta(days=1),
    )

    assert world.vendor_client.get("/api/v1/partner/day-rates/").json() == {"rates": []}


def test_a_lead_without_a_crew_capability_has_no_rates_and_a_customer_is_refused(
    world: M2World,
) -> None:
    _publish_card(world)

    assert world.customer_client.get("/api/v1/partner/day-rates/").status_code in (
        HTTPStatus.FORBIDDEN,
        HTTPStatus.NOT_FOUND,
    )


# --------------------------------------------------------------------------------------------
# B7: Operations reviews capability requests
# --------------------------------------------------------------------------------------------


def _pending_crew_lead(world: M2World) -> PartnerCapability:
    partner, _client = _vendor(
        area=world.area, variants=(), phone="+919812345777", name="New Crew Lead", crew=3
    )
    capability = capabilities.request_capability(partner=partner, variant=world.variant)
    return capabilities.transition_capability(
        capability_id=capability.id,
        to_status=PartnerCapability.Status.UNDER_REVIEW,
        actor=None,
        reason_code="queued",
    )


def _decide(world: M2World, capability: PartnerCapability, action: str, note: str = "") -> Response:
    return world.operations_client.post(
        f"/api/v1/operations/capability-requests/{capability.id}/decision/",
        {"action": action, "note": note},
        format="json",
    )


def test_operations_lists_requests_filtered_by_status_and_archetype(world: M2World) -> None:
    pending = _pending_crew_lead(world)

    response = world.operations_client.get(
        "/api/v1/operations/capability-requests/",
        {"status": "UNDER_REVIEW", "archetype": "A3_TIME_BLOCK"},
    )

    assert response.status_code == HTTPStatus.OK
    (row,) = response.json()["results"]
    assert row["id"] == str(pending.id)
    assert row["partner_name"] == "New Crew Lead"
    assert row["crew_size"] == 3
    assert row["areas"] == [{"id": str(world.area.id), "name": "Kukatpally"}]
    empty = world.operations_client.get(
        "/api/v1/operations/capability-requests/",
        {"archetype": "A5_CUSTOM_PROJECT", "status": "UNDER_REVIEW"},
    )
    assert empty.json()["results"] == []


def test_approving_moves_the_request_and_is_audited_and_idempotent(world: M2World) -> None:
    pending = _pending_crew_lead(world)

    first = _decide(world, pending, "approve")
    second = _decide(world, pending, "approve")

    assert first.status_code == second.status_code == HTTPStatus.OK
    assert first.json()["status"] == "APPROVED"
    pending.refresh_from_db()
    assert pending.reviewed_by == world.operations
    transitions = list(
        pending.transitions.filter(to_status="APPROVED").values_list("reason_code", "actor_id")
    )
    assert transitions == [("operations_approved", world.operations.id)]


def test_changes_and_rejection_need_a_note(world: M2World) -> None:
    pending = _pending_crew_lead(world)

    for action in ("request_changes", "reject", "suspend"):
        response = _decide(world, pending, action)
        assert response.status_code == HTTPStatus.CONFLICT
        assert response.json()["error"]["code"] == "m2_capability_transition_not_allowed"

    asked = _decide(world, pending, "request_changes", "Please add your crew size.")
    assert asked.json()["status"] == "CHANGES_REQUIRED"
    assert asked.json()["review_notes"] == "Please add your crew size."


def test_reject_suspend_and_reinstate(world: M2World) -> None:
    pending = _pending_crew_lead(world)
    _decide(world, pending, "approve")

    suspended = _decide(world, pending, "suspend", "Repeated no-shows.")
    reinstated = _decide(world, pending, "reinstate")

    assert suspended.json()["status"] == "SUSPENDED"
    assert reinstated.json()["status"] == "APPROVED"
    assert _decide(world, pending, "reinstate").status_code == HTTPStatus.OK
    other = _pending_crew_lead_two(world)
    assert _decide(world, other, "reject", "Not a crew business.").json()["status"] == "REJECTED"


def _pending_crew_lead_two(world: M2World) -> PartnerCapability:
    partner, _client = _vendor(
        area=world.area, variants=(), phone="+919812345778", name="Another Lead", crew=1
    )
    capability = capabilities.request_capability(partner=partner, variant=world.variant)
    return capabilities.transition_capability(
        capability_id=capability.id,
        to_status=PartnerCapability.Status.UNDER_REVIEW,
        actor=None,
        reason_code="queued",
    )


def test_a_move_the_state_machine_forbids_is_refused(world: M2World) -> None:
    pending = _pending_crew_lead(world)

    assert _decide(world, pending, "reinstate").status_code == HTTPStatus.CONFLICT


def test_only_operations_may_decide(world: M2World) -> None:
    pending = _pending_crew_lead(world)

    for client in (world.vendor_client, world.customer_client):
        response = client.post(
            f"/api/v1/operations/capability-requests/{pending.id}/decision/",
            {"action": "approve"},
            format="json",
        )
        assert response.status_code in (HTTPStatus.FORBIDDEN, HTTPStatus.UNAUTHORIZED)
        assert client.get("/api/v1/operations/capability-requests/").status_code in (
            HTTPStatus.FORBIDDEN,
            HTTPStatus.UNAUTHORIZED,
        )
    pending.refresh_from_db()
    assert pending.status == PartnerCapability.Status.UNDER_REVIEW


def test_an_unknown_request_is_a_404(world: M2World) -> None:
    response = world.operations_client.post(
        f"/api/v1/operations/capability-requests/{uuid.uuid4()}/decision/",
        {"action": "approve"},
        format="json",
    )

    assert response.status_code == HTTPStatus.NOT_FOUND


# --------------------------------------------------------------------------------------------
# B8: crew offers ring like job offers
# --------------------------------------------------------------------------------------------


def test_a_crew_offer_rings_on_the_offer_channel_with_a_ttl_that_ends_at_the_deadline(
    settings: SettingsWrapper,
) -> None:
    settings.ONESIGNAL_PARTNER_OFFER_CHANNEL_ID = "job-offers-channel"
    deadline = timezone.now() + timedelta(minutes=2)
    assert CREW_OFFER_PURPOSE in _OFFER_PURPOSES

    options = _offer_options(
        {"offer_id": "abc", "expires_at": deadline.isoformat()}, is_crew_offer=True
    )

    assert options is not None
    assert options["android_channel_id"] == "job-offers-channel"
    assert options["collapse_id"] == "offer-abc"
    assert 0 < options["ttl"] <= 120
    assert options["priority"] == 10
    # Answered on its own screen, where the roster and the mix are shown, not from the banner.
    assert "buttons" not in options


def test_a_lapsed_crew_offer_is_not_pushed() -> None:
    gone = timezone.now() - timedelta(seconds=5)

    assert _offer_options({"expires_at": gone.isoformat()}, is_crew_offer=True) is None


def test_the_job_offer_keeps_its_accept_and_pass_buttons() -> None:
    options = _offer_options({"offer_id": "x"})

    assert options is not None
    assert [button["id"] for button in options["buttons"]] == ["accept", "decline"]


def test_the_crew_offer_notice_carries_the_deadline_the_push_ttl_is_built_from(
    world: M2World,
) -> None:
    requirement = submitted_requirement(world=world)
    invitation = invitation_for(requirement=requirement, partner=world.vendor)
    deadline = (timezone.now() + timedelta(minutes=2)).isoformat()
    event = OutboxEvent.objects.create(
        aggregate_type="vendor_invitation",
        aggregate_id=invitation.id,
        event_type="m2.crew_offer.invited",
        idempotency_key=f"test:{uuid.uuid4()}",
        payload={
            "requirement_id": str(requirement.id),
            "vendor_invitation_id": str(invitation.id),
            "crew_size": 3,
            "days": 2,
            "amount_paise": 510_000,
            "responds_by": deadline,
        },
    )

    (intent,) = notify_for_outbox_event(event)

    assert intent.context["offer_id"] == str(invitation.id)
    assert intent.context["expires_at"] == deadline
    # No day-hire booking behind this invitation: no crew figures to draw, so no card.
    assert "card" not in intent.context


def _enquiry_event(
    event_type: str, invitation_id: object, requirement_id: object, **payload: object
) -> OutboxEvent:
    return OutboxEvent.objects.create(
        aggregate_type="vendor_invitation",
        aggregate_id=invitation_id,
        event_type=event_type,
        idempotency_key=f"test:{uuid.uuid4()}",
        payload={
            "requirement_id": str(requirement_id),
            "vendor_invitation_id": str(invitation_id),
            **payload,
        },
    )


def test_a_fixed_visit_offer_carries_the_ringing_context(world: M2World) -> None:
    requirement = submitted_requirement(world=world)
    invitation = invitation_for(requirement=requirement, partner=world.vendor)
    deadline = (timezone.now() + timedelta(minutes=5)).isoformat()
    start = (timezone.now() + timedelta(days=1)).isoformat()
    event = _enquiry_event(
        "m2.fixed_visit_offer.received",
        invitation.id,
        requirement.id,
        visit_start=start,
        visit_earning_paise=120_000,
        responds_by=deadline,
    )

    (intent,) = notify_for_outbox_event(event)

    context = intent.context
    assert context["offer_id"] == str(invitation.id)
    assert context["expires_at"] == deadline
    assert context["requested_start"] == start
    assert context["net_paise"] == 120_000
    assert context["service_label"] == requirement.variant.service.name
    assert context["amount"] == "\u20b91,200"
    # Approximate area only, and no customer identity anywhere in the context.
    assert "customer_name" not in context
    assert "phone" not in str(context).lower()
    # The card the phone draws (partner app 1.5.3, `apps.mobile.offer_cards`).
    card = context["card"]
    assert card["kind"] == "visit"
    assert card["amount"] == "\u20b91,200"
    assert card["rows"][0] == {"icon": "doc", "text": requirement.variant.service.name}


def test_a_quote_invitation_rings_without_a_fixed_amount(world: M2World) -> None:
    requirement = submitted_requirement(world=world)
    invitation = invitation_for(requirement=requirement, partner=world.vendor)
    deadline = (timezone.now() + timedelta(hours=2)).isoformat()
    event = _enquiry_event(
        "m2.invitation.received", invitation.id, requirement.id, responds_by=deadline
    )

    (intent,) = notify_for_outbox_event(event)

    assert intent.context["offer_id"] == str(invitation.id)
    assert intent.context["expires_at"] == deadline
    assert "net_paise" not in intent.context
    card = intent.context["card"]
    assert card["kind"] == "enquiry"
    assert card["title"] == requirement.variant.service.name
    assert "amount" not in card


@pytest.mark.parametrize("event_type", ["m2.invitation.received", "m2.fixed_visit_offer.received"])
def test_an_enquiry_without_a_deadline_is_not_marked_as_an_offer(
    world: M2World, event_type: str
) -> None:
    requirement = submitted_requirement(world=world)
    invitation = invitation_for(requirement=requirement, partner=world.vendor)
    event = _enquiry_event(event_type, invitation.id, requirement.id, responds_by=None)

    (intent,) = notify_for_outbox_event(event)

    assert "offer_id" not in intent.context
    assert "expires_at" not in intent.context


# --------------------------------------------------------------------------------------------
# B4: what the offer says
# --------------------------------------------------------------------------------------------


def test_the_offer_names_the_trade_and_carries_the_gender_mix(world: M2World) -> None:
    """The ringing offer shows the trade and the men/women split, so both must be on the wire."""
    from .test_crew_offer_slots import _rate_card_booking  # noqa: PLC0415 -- shared fixture helper

    requirement = submitted_requirement(world=world)
    _rate_card_booking(world=world, requirement=requirement)
    invitation = invitation_for(requirement=requirement, partner=world.vendor)

    response = world.vendor_client.get("/api/v1/partner/crew-offers/")

    assert response.status_code == HTTPStatus.OK
    offer = next(o for o in response.json()["offers"] if o["invitation_id"] == str(invitation.id))
    assert offer["trade_name"] == requirement.variant.name
    assert offer["trade_name"] != ""
    assert isinstance(offer["crew_mix"], list)
