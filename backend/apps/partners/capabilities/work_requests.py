"""Team work and visit-then-quote work, asked for with the application: one application, one review.

A Partner picks the work they do on one screen. Fixed-price jobs (A1) are stored on the
application as they always were. Team work (A3, day-hire crews) and visit-then-quote work (A5,
priced on site) need Operations to approve each service, so each one is a `PartnerCapability`.

These used to be a second request on a second screen ("Specialist work") that no client ever sent
for review, so they sat in `REQUESTED` while the Partner read "we have your request". Now they
travel with the application:

* **While the application is a draft or sent back**, `replace_draft_work_requests` keeps the
  Partner's picks as `REQUESTED` capabilities. Every draft save sends the whole list, so a pick
  that is taken away is withdrawn.
* **When the application is sent**, `send_draft_work_requests` checks each pick is complete and
  moves it to `UNDER_REVIEW`. Operations decides them in the same review as the application.
* **Once the application is sent or approved**, `send_work_requests` ("Add work", or fixing a
  request Operations sent back) puts new picks straight into review.

Answers are checked for their shape on every save and for completeness only when sent: a draft is
saved before its details step is filled in.
"""

import uuid
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from typing import Final

from django.db import transaction

from apps.catalog.models import M2VariantConfiguration, ServiceVariant
from apps.identity.models import User
from apps.partners.capability_options import CAPABILITY_ASKS_FOR, requires_insurance_for
from apps.partners.exceptions import (
    BusinessTypeInvalidError,
    CapabilityTransitionError,
    LifecycleNotSupportedError,
    PartnerApplicationIncompleteError,
    PartnerTransitionError,
)
from apps.partners.models import PartnerApplication, PartnerCapability, PartnerProfile

from .lifecycle import (
    _record_transition,
    registration_question_schema,
    submit_capability_for_review,
    transition_capability,
)

#: The two kinds of work that are asked for and approved one service at a time.
WORK_ARCHETYPES: Final = (
    ServiceVariant.BookingArchetype.A3_TIME_BLOCK,
    ServiceVariant.BookingArchetype.A5_CUSTOM_PROJECT,
)

#: How the work comes in, in the words the Partner screens use. One value per archetype a Partner
#: can pick on "Work you do"; the screens never read an archetype.
WORK_KIND_BY_ARCHETYPE: Final[dict[str, str]] = {
    ServiceVariant.BookingArchetype.A1_TASK_VISIT: "FIXED_PRICE",
    ServiceVariant.BookingArchetype.A3_TIME_BLOCK: "TEAM_WORK",
    ServiceVariant.BookingArchetype.A5_CUSTOM_PROJECT: "VISIT_AND_QUOTE",
}

WORK_KIND_CHOICES: Final = (
    ("FIXED_PRICE", "Fixed price"),
    ("TEAM_WORK", "Team work, paid per day"),
    ("VISIT_AND_QUOTE", "Visit, then quote"),
)

#: Registration questions an ask already answers. The catalog import asks every team-work service
#: "How many workers can you field in a day?" as `crew_capacity`, which is the same number as
#: `max_crew_size`. The Partner is asked once; the answer is stored under both names, and the
#: question is not published a second time.
ASK_ANSWERS: Final[dict[str, tuple[str, ...]]] = {
    "max_crew_size": ("crew_capacity",),
}

#: Applications a request can go into review with. A draft or a sent-back application carries its
#: picks until it is sent; a declined, suspended or offboarded one takes no new work.
_SENT_APPLICATION_STATUSES: Final = (
    PartnerApplication.Status.SUBMITTED,
    PartnerApplication.Status.UNDER_REVIEW,
    PartnerApplication.Status.APPROVED,
)

#: Statuses the Partner may still change. Anything else has been decided or is being decided.
_EDITABLE_STATUSES: Final = (
    PartnerCapability.Status.REQUESTED,
    PartnerCapability.Status.CHANGES_REQUIRED,
)

#: Statuses taking a pick off a draft withdraws. An approved one is never removed this way.
_WITHDRAWABLE_STATUSES: Final = (
    PartnerCapability.Status.REQUESTED,
    PartnerCapability.Status.UNDER_REVIEW,
    PartnerCapability.Status.CHANGES_REQUIRED,
)


@dataclass(frozen=True, slots=True)
class WorkRequestInput:
    """One service the Partner asks for, with the details its kind of work needs."""

    variant_id: uuid.UUID
    max_crew_size: int | None = None
    max_project_value_paise: int | None = None
    registration_answers: dict[str, object] = field(default_factory=dict)


def work_kind_for(archetype: str) -> str | None:
    """`FIXED_PRICE`, `TEAM_WORK` or `VISIT_AND_QUOTE`; `None` for work not picked on this step."""
    return WORK_KIND_BY_ARCHETYPE.get(archetype)


def asks_for(archetype: str) -> tuple[str, ...]:
    """The request fields this kind of work needs, named by the server."""
    return CAPABILITY_ASKS_FOR.get(archetype, ())


def _schema_questions(schema: object) -> list[dict[str, object]]:
    if not isinstance(schema, dict):
        return []
    questions = schema.get("questions")
    if not isinstance(questions, list):
        return []
    return [question for question in questions if isinstance(question, dict)]


def _codes_answered_by_asks(archetype: str) -> set[str]:
    return {code for ask in asks_for(archetype) for code in ASK_ANSWERS.get(ask, ())}


def published_registration_questions(*, archetype: str, schema: object) -> list[dict[str, object]]:
    """The questions a Partner is shown for one service: the schema's, less those an ask answers."""
    covered = _codes_answered_by_asks(archetype)
    return [
        question for question in _schema_questions(schema) if question.get("code") not in covered
    ]


def _open_work_variants(variant_ids: Iterable[uuid.UUID]) -> dict[uuid.UUID, ServiceVariant]:
    ids = set(variant_ids)
    variants = {
        variant.id: variant
        for variant in ServiceVariant.objects.filter(
            id__in=ids,
            is_active=True,
            booking_archetype__in=WORK_ARCHETYPES,
            m2_configurations__status=M2VariantConfiguration.Status.ACTIVE,
        )
        .select_related("service")
        .distinct()
    }
    if len(variants) != len(ids):
        raise LifecycleNotSupportedError(
            "One of those services is not open for team or project work yet. "
            "Go back and choose again.",
        )
    return variants


def _answers_for(*, variant: ServiceVariant, item: WorkRequestInput) -> dict[str, object]:
    """The Partner's answers, with the ones an ask already answered filled in from it."""
    answers = dict(item.registration_answers)
    asked = {
        question.get("code")
        for question in _schema_questions(registration_question_schema(variant))
    }
    for ask in asks_for(variant.booking_archetype):
        value = getattr(item, ask, None)
        if value is None:
            continue
        for code in ASK_ANSWERS.get(ask, ()):
            if code in asked:
                answers[code] = value
    return answers


def _check_answers(
    *, variant: ServiceVariant, answers: dict[str, object], complete: bool
) -> dict[str, object]:
    """Validate answers against the variant's published schema.

    `complete=False` checks only what was given (a draft saved before its details step), so a
    required question may still be missing. `complete=True` is the check a request is sent under.
    """
    from apps.carts.item_inputs import validate_scope  # noqa: PLC0415

    schema = registration_question_schema(variant)
    if not _schema_questions(schema):
        if answers:
            raise BusinessTypeInvalidError(
                f"{variant.service.name} does not ask any questions yet.",
                field="registration_answers",
            )
        return {}
    if not complete:
        schema = {
            **schema,
            "questions": [
                {**question, "required": False} for question in _schema_questions(schema)
            ],
        }
    try:
        validate_scope(schema=schema, scope=answers)
    except ValueError as exc:
        raise BusinessTypeInvalidError(str(exc), field="registration_answers") from exc
    return answers


def _assert_complete(capability: PartnerCapability) -> None:
    """Refuse to send a request that is missing a detail its kind of work needs."""
    variant = capability.variant
    missing_ask = any(
        getattr(capability, ask, None) is None for ask in asks_for(variant.booking_archetype)
    )
    if missing_ask:
        raise PartnerApplicationIncompleteError(
            f"Add the details for {variant.service.name} before sending.",
        )
    try:
        _check_answers(
            variant=variant,
            answers=dict(capability.registration_answers or {}),
            complete=True,
        )
    except BusinessTypeInvalidError as exc:
        raise PartnerApplicationIncompleteError(
            f"Add the details for {variant.service.name} before sending.",
        ) from exc


def _live_work(partner: PartnerProfile) -> dict[uuid.UUID, PartnerCapability]:
    return {
        capability.variant_id: capability
        for capability in PartnerCapability.objects.select_for_update()
        .select_related("variant__service")
        .filter(
            partner=partner,
            archetype__in=WORK_ARCHETYPES,
            status__in=PartnerCapability.ACTIVE_STATUSES,
        )
    }


def _create_requested(
    *,
    partner: PartnerProfile,
    variant: ServiceVariant,
    item: WorkRequestInput,
    answers: dict[str, object],
) -> PartnerCapability:
    capability = PartnerCapability.objects.create(
        partner=partner,
        variant=variant,
        archetype=variant.booking_archetype,
        status=PartnerCapability.Status.REQUESTED,
        max_crew_size=item.max_crew_size,
        max_project_value_paise=item.max_project_value_paise,
        registration_answers=answers,
        requires_insurance=requires_insurance_for(variant),
    )
    _record_transition(
        capability=capability,
        from_status="",
        to_status=capability.status,
        actor=None,
        reason_code="partner_requested",
    )
    return capability


def _update_details(
    capability: PartnerCapability, *, item: WorkRequestInput, answers: dict[str, object]
) -> None:
    capability.max_crew_size = item.max_crew_size
    capability.max_project_value_paise = item.max_project_value_paise
    capability.registration_answers = answers
    capability.save(
        update_fields=(
            "max_crew_size",
            "max_project_value_paise",
            "registration_answers",
            "updated_at",
        ),
    )


@transaction.atomic
def replace_draft_work_requests(
    *,
    partner: PartnerProfile,
    requests: Sequence[WorkRequestInput],
    actor: User,
) -> None:
    """Make the draft's team and project picks exactly `requests`.

    New picks become `REQUESTED`; picks still with the Partner take the new details; a pick taken
    off the list is withdrawn unless it is already approved. Called from the application save, so
    it only ever runs while the application is a draft or sent back.
    """
    variants = _open_work_variants(item.variant_id for item in requests)
    live = _live_work(partner)
    for item in requests:
        variant = variants[item.variant_id]
        answers = _check_answers(
            variant=variant,
            answers=_answers_for(variant=variant, item=item),
            complete=False,
        )
        existing = live.get(variant.id)
        if existing is None:
            _create_requested(partner=partner, variant=variant, item=item, answers=answers)
        elif existing.status in _EDITABLE_STATUSES:
            _update_details(existing, item=item, answers=answers)

    kept = {item.variant_id for item in requests}
    for variant_id, capability in live.items():
        if variant_id in kept or capability.status not in _WITHDRAWABLE_STATUSES:
            continue
        transition_capability(
            capability_id=capability.id,
            to_status=PartnerCapability.Status.WITHDRAWN,
            actor=actor,
            reason_code="partner_withdrew",
        )


def has_work_requests(partner: PartnerProfile) -> bool:
    """Whether the Partner has asked for, or holds, any team or project work."""
    return PartnerCapability.objects.filter(
        partner=partner,
        archetype__in=WORK_ARCHETYPES,
        status__in=PartnerCapability.ACTIVE_STATUSES,
    ).exists()


@transaction.atomic
def send_draft_work_requests(*, partner: PartnerProfile, actor: User | None) -> None:
    """Send every pick still with the Partner for review, with the application.

    Checked first, all of them, so a missing detail refuses the whole send rather than sending
    half the picks.
    """
    pending = list(
        PartnerCapability.objects.select_for_update()
        .select_related("variant__service")
        .filter(
            partner=partner,
            archetype__in=WORK_ARCHETYPES,
            status__in=_EDITABLE_STATUSES,
        )
        .order_by("created_at", "id")
    )
    for capability in pending:
        _assert_complete(capability)
    for capability in pending:
        submit_capability_for_review(capability_id=capability.id, actor=actor)


def application_sends_work(partner: PartnerProfile) -> bool:
    """Whether a new request goes into review now, because the application has been sent."""
    return PartnerApplication.objects.filter(
        partner=partner,
        status__in=_SENT_APPLICATION_STATUSES,
    ).exists()


@transaction.atomic
def send_work_requests(
    *,
    partner: PartnerProfile,
    requests: Sequence[WorkRequestInput],
    actor: User,
) -> None:
    """Add work, or fix work Operations sent back, after the application has been sent.

    Every request goes into review at once. A service already being checked or already approved
    is left as it is, so sending the same list twice changes nothing.
    """
    if not application_sends_work(partner):
        raise PartnerTransitionError(
            "Finish and send your application first. The work you choose goes with it.",
        )
    variants = _open_work_variants(item.variant_id for item in requests)
    paused = set(
        PartnerCapability.objects.filter(
            partner=partner,
            variant_id__in=list(variants),
            status=PartnerCapability.Status.SUSPENDED,
        ).values_list("variant_id", flat=True)
    )
    if paused:
        names = sorted(variants[variant_id].service.name for variant_id in paused)
        raise CapabilityTransitionError(
            f"{', '.join(names)}: paused by Vsolve. Contact support to start it again.",
        )

    live = _live_work(partner)
    to_send: list[PartnerCapability] = []
    for item in requests:
        variant = variants[item.variant_id]
        answers = _check_answers(
            variant=variant,
            answers=_answers_for(variant=variant, item=item),
            complete=True,
        )
        existing = live.get(variant.id)
        if existing is None:
            capability = _create_requested(
                partner=partner, variant=variant, item=item, answers=answers
            )
        elif existing.status in _EDITABLE_STATUSES:
            _update_details(existing, item=item, answers=answers)
            capability = existing
        else:
            continue
        _assert_complete(capability)
        to_send.append(capability)
    for capability in to_send:
        submit_capability_for_review(capability_id=capability.id, actor=actor)


#: What the Partner and Operations read for each request, newest decision first per service.
_SHOWN_STATUSES: Final = (
    *PartnerCapability.ACTIVE_STATUSES,
    PartnerCapability.Status.SUSPENDED,
    PartnerCapability.Status.REJECTED,
)


def work_requests_for(partner: PartnerProfile) -> list[PartnerCapability]:
    """The Partner's team and project work, one row per service.

    A service can have an old refused or paused row and a newer live one; the newest wins, so a
    Partner who asked again sees "being checked", not last month's "not approved".
    """
    rows = (
        PartnerCapability.objects.filter(
            partner=partner,
            archetype__in=WORK_ARCHETYPES,
            status__in=_SHOWN_STATUSES,
        )
        .select_related("variant__service__subcategory__category")
        .order_by("variant_id", "-updated_at", "-created_at")
    )
    latest: dict[uuid.UUID, PartnerCapability] = {}
    for capability in rows:
        latest.setdefault(capability.variant_id, capability)
    return sorted(
        latest.values(),
        key=lambda capability: (
            capability.variant.service.subcategory.category.display_order,
            capability.variant.service.subcategory.display_order,
            capability.variant.service.display_order,
            capability.variant.service.name,
        ),
    )
