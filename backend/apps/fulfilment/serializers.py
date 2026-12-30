"""Request and response shapes for the booking-fulfilment API.

Two rules shape every serializer here, and both come from `07-api-events-and-operations.md`.

**Projections are actor-scoped, not model-scoped.** A Customer sees their visit: status, times,
their Partner's display name, what was done. A Partner sees the same visit as work: the tasks,
the OTP state, the evidence they filed — and never the sibling units of the same Booking Group,
never another Partner's earnings. Operations sees the audit trail on top. Three serializers over
one `Booking` is deliberate; one serializer with conditional fields is how a field leaks.

**Nothing accepts a status, a price or a time the server owns.** Request serializers carry an
`expected_version` and the few genuinely client-authored values (a reason, an OTP code, a task
outcome). Everything else is read from the domain layer.
"""

from datetime import timedelta
from decimal import Decimal
from typing import Any

from django.conf import settings
from django.utils import timezone
from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from apps.assignments.models import PartnerOffer
from apps.carts.models import QuoteLine
from apps.commerce.models import Booking
from apps.fulfilment.gates import (
    BookingGates,
    GatedAction,
    booking_gates,
    discloses_site_details,
)
from apps.fulfilment.models import (
    BookingStatusHistory,
    CompletionResponse,
    CompletionSubmission,
    MoreTimeBlock,
    MoreTimeRequest,
    ScopeAmendment,
    ScopeAmendmentLine,
    WorkEvidence,
    WorkOutcome,
    WorkTask,
)
from apps.locations.models import Address
from apps.locations.pins import directions_url
from apps.locations.serializers import PartnerSiteAddressSerializer, site_address_payload
from apps.loyalty.selectors import coins_reward_for_booking
from apps.payouts.models import PartnerLedgerEntry
from apps.payouts.services import estimated_booking_earning


class VersionedCommandSerializer(serializers.Serializer[dict[str, Any]]):
    """The floor every state-changing fulfilment command sits on.

    `expected_version` is required, never defaulted. A command that would apply to whatever
    state it happens to find is the thing optimistic concurrency exists to prevent, and a
    default here would silently reintroduce it for every caller that forgot the field.
    """

    expected_version = serializers.IntegerField(min_value=1)


class ReasonedCommandSerializer(VersionedCommandSerializer):
    reason = serializers.CharField(max_length=240, allow_blank=False, trim_whitespace=True)


# --------------------------------------------------------------------------------------------
# Shared read projections
# --------------------------------------------------------------------------------------------


class WorkTaskSerializer(serializers.ModelSerializer[WorkTask]):
    class Meta:
        model = WorkTask
        fields = (
            "id",
            "kind",
            "position",
            "code",
            "label",
            "quantity",
            "amount_paise",
            "currency",
        )
        read_only_fields = fields


class WorkOutcomeSerializer(serializers.ModelSerializer[WorkOutcome]):
    work_task_id = serializers.UUIDField(read_only=True)

    class Meta:
        model = WorkOutcome
        fields = ("id", "work_task_id", "outcome", "quantity", "reason")
        read_only_fields = fields


class WorkEvidenceSerializer(serializers.ModelSerializer[WorkEvidence]):
    """Evidence metadata only.

    The object key is a private-bucket path and the bytes are KYC-adjacent: neither belongs in
    a list projection. A reader who needs the file asks for a fresh, audited, expiring grant,
    the same way Partner documents work.
    """

    work_task_id = serializers.UUIDField(read_only=True, allow_null=True)

    class Meta:
        model = WorkEvidence
        fields = (
            "id",
            "kind",
            "work_task_id",
            "content_type",
            "size_bytes",
            "processing_status",
            "created_at",
        )
        read_only_fields = fields


class BookingStatusHistorySerializer(serializers.ModelSerializer[BookingStatusHistory]):
    class Meta:
        model = BookingStatusHistory
        fields = ("id", "command", "from_status", "to_status", "reason", "created_at")
        read_only_fields = fields


class ScopeAmendmentLineSerializer(serializers.ModelSerializer[ScopeAmendmentLine]):
    class Meta:
        model = ScopeAmendmentLine
        fields = (
            "id",
            "position",
            "kind",
            "code",
            "label",
            "quantity",
            "amount_paise",
            "currency",
        )
        read_only_fields = fields


class ScopeAmendmentSerializer(serializers.ModelSerializer[ScopeAmendment]):
    booking_id = serializers.UUIDField(read_only=True)
    lines = ScopeAmendmentLineSerializer(many=True, read_only=True)
    server_now = serializers.SerializerMethodField()

    class Meta:
        model = ScopeAmendment
        fields = (
            "id",
            "booking_id",
            "status",
            "version",
            "reason",
            "evidence_required",
            "total_paise",
            "currency",
            "expires_at",
            "responded_at",
            "lines",
            "server_now",
        )
        read_only_fields = fields

    @extend_schema_field(serializers.DateTimeField())
    def get_server_now(self, _instance: ScopeAmendment) -> str:
        """`expires_at` is a deadline the UI counts down to.

        Published beside it for the same reason the Partner offer publishes it: a device clock
        an hour out would otherwise show an amendment as expired, or as having half an hour
        left, with no error and no visual difference. Proposal 0010.

        Rendered as a string rather than handed back as a `datetime`: every command
        response is persisted verbatim into `IdempotencyRecord.response_body`, which is a
        `JSONField`. A raw `datetime` makes the whole command uncommittable.
        """

        return timezone.now().isoformat()


class CompletionResponseSerializer(serializers.ModelSerializer[CompletionResponse]):
    class Meta:
        model = CompletionResponse
        fields = ("id", "decision", "dispute_reason", "responded_at")
        read_only_fields = fields


class CompletionSubmissionSerializer(serializers.ModelSerializer[CompletionSubmission]):
    outcomes = serializers.SerializerMethodField()
    response = serializers.SerializerMethodField()
    responds_by = serializers.SerializerMethodField()

    class Meta:
        model = CompletionSubmission
        fields = (
            "id",
            "notes",
            "safety_damage_declared",
            "submitted_at",
            "responds_by",
            "outcomes",
            "response",
        )
        read_only_fields = fields

    @extend_schema_field(WorkOutcomeSerializer(many=True))
    def get_outcomes(self, instance: CompletionSubmission) -> Any:
        return WorkOutcomeSerializer(instance.outcomes.all(), many=True).data

    @extend_schema_field(CompletionResponseSerializer(allow_null=True))
    def get_response(self, instance: CompletionSubmission) -> Any:
        response = getattr(instance, "response", None)
        return None if response is None else CompletionResponseSerializer(response).data

    @extend_schema_field(serializers.DateTimeField())
    def get_responds_by(self, instance: CompletionSubmission) -> str:
        """The deadline after which an evidence-backed report finalizes itself.

        Derived rather than stored, from the same setting `auto_finalize_completion` sweeps on,
        so the number a Customer counts down to and the number the watchdog acts on cannot
        drift apart.
        """

        deadline = instance.submitted_at + timedelta(hours=settings.M1_COMPLETION_RESPONSE_HOURS)
        return deadline.isoformat()


# --------------------------------------------------------------------------------------------
# Customer projection
# --------------------------------------------------------------------------------------------


class CancellationPreviewSerializer(serializers.Serializer[Any]):
    """What cancelling this visit would cost and return, as of now.

    Every figure is the server's. A browser cannot read the frozen band ladder or the live
    payment allocations, so a client that computed either would be inventing the number it then
    asked the Customer to accept.
    """

    band_code = serializers.CharField()
    fee_paise = serializers.IntegerField()
    fee_waiver = serializers.CharField(allow_blank=True)
    refund_paise = serializers.IntegerField(help_text="Money returned: online and wallet.")
    refund_online_paise = serializers.IntegerField()
    refund_wallet_paise = serializers.IntegerField()
    coins_returned = serializers.IntegerField()
    coupon_share_paise = serializers.IntegerField(
        help_text="The part of the bill a coupon paid. It is not returned as money."
    )
    currency = serializers.CharField()


class ReschedulePreviewSerializer(serializers.Serializer[Any]):
    """Whether a visit may be moved right now, and why not when it may not.

    Published rather than derived client-side because the rule reads the frozen quote-time
    cancellation ladder: a visit is movable only while its *free* band still applies. That
    snapshot never leaves the server, so a client can only guess — and guessing here means
    offering a picker that refuses every slot in it.
    """

    is_available = serializers.BooleanField()
    unavailable_reason = serializers.CharField(allow_blank=True)
    earliest_start = serializers.DateTimeField()


class MoreTimeRequestSerializer(serializers.ModelSerializer[MoreTimeRequest]):
    """One "running late" ask (`apps.fulfilment.more_time`): who, until when, what came of it."""

    class Meta:
        model = MoreTimeRequest
        fields = (
            "id",
            "asked_by",
            "minutes",
            "arrive_by",
            "status",
            "expires_at",
            "answered_at",
            "answered_via",
            "created_at",
        )
        read_only_fields = fields


class MoreTimeOptionSerializer(serializers.Serializer[Any]):
    minutes = serializers.IntegerField()
    arrive_by = serializers.DateTimeField()
    #: The new time is past what the visit allows, so the Customer will be asked to wait.
    needs_customer_ok = serializers.BooleanField()


class CustomerMoreTimeSerializer(serializers.Serializer[Any]):
    """Running late, as the Customer sees it.

    `pending` is a question for them — "they can reach by 11:15, will you wait?" — answered with
    `booking_more_time_allow`. `arriving_by` is the latest time the professional said, or that the
    Customer agreed to, while they have not arrived; `null` otherwise.
    """

    pending = MoreTimeRequestSerializer(allow_null=True)
    arriving_by = serializers.DateTimeField(allow_null=True)


def _arriving_by(booking: Booking, requests: list[MoreTimeRequest]) -> Any:
    if booking.status not in (Booking.Status.CONFIRMED, Booking.Status.EN_ROUTE):
        return None
    said = [
        row
        for row in requests
        if row.status in (MoreTimeRequest.Status.TOLD, MoreTimeRequest.Status.ALLOWED)
    ]
    return max(row.arrive_by for row in said) if said else None


def _requests_of(booking: Booking) -> list[MoreTimeRequest]:
    return sorted(booking.more_time_requests.all(), key=lambda row: row.created_at, reverse=True)


class CoinsRewardSerializer(serializers.Serializer[object]):
    """The V Coins this visit earned: waiting, ready to use, since spent, or cancelled (refund)."""

    coins = serializers.IntegerField(min_value=0)
    status = serializers.ChoiceField(choices=("WAITING", "READY", "EARNED", "CANCELLED"))
    usable_from = serializers.DateTimeField(allow_null=True)
    worth_paise = serializers.IntegerField(
        allow_null=True,
        help_text=(
            "What `coins` are worth at checkout under the active coin value, in paise: the most"
            " they can take off a booking. Null when cancelled or no coin value is set."
        ),
    )


class CustomerBookingSerializer(serializers.ModelSerializer[Booking]):
    """One visit, as the Customer who paid for it sees it.

    Carries the Partner's display name and nothing else about them — not their earnings, not their
    other jobs. `G7` in the frontend task file is the same rule from the other side: Customer
    projections contain no Partner identity beyond what is needed to recognise the person at the
    door. The one addition is `partner_phone`, and only inside the same window the Partner gets the
    Customer's number (`gates.discloses_site_details`): the two sides can reach each other while
    the visit is happening, and neither holds the other's number before or after it.
    """

    fulfilment_unit_id = serializers.UUIDField(read_only=True, allow_null=True)
    partner_display_name = serializers.SerializerMethodField()
    partner_phone = serializers.SerializerMethodField()
    work_tasks = serializers.SerializerMethodField()
    active_amendment = serializers.SerializerMethodField()
    completion = serializers.SerializerMethodField()
    cancellation_preview = serializers.SerializerMethodField()
    reschedule_preview = serializers.SerializerMethodField()
    more_time = serializers.SerializerMethodField()
    coins_reward = serializers.SerializerMethodField()
    server_now = serializers.SerializerMethodField()

    class Meta:
        model = Booking
        fields = (
            "id",
            "fulfilment_unit_id",
            "status",
            "version",
            "scheduled_start",
            "estimated_duration_minutes",
            "partner_display_name",
            "partner_phone",
            "en_route_at",
            "arrived_at",
            "late_declared_at",
            "customer_choice_until",
            "more_time",
            "cancelled_at",
            "cancellation_reason",
            "work_tasks",
            "active_amendment",
            "completion",
            "cancellation_preview",
            "reschedule_preview",
            "coins_reward",
            "server_now",
        )
        read_only_fields = fields

    @extend_schema_field(CoinsRewardSerializer(allow_null=True))
    def get_coins_reward(self, instance: Booking) -> Any:
        """The Customer's own coins for this visit; null when it earned none (or none yet)."""

        reward = coins_reward_for_booking(customer_id=instance.customer_id, booking_id=instance.id)
        return None if reward is None else CoinsRewardSerializer(reward).data

    @extend_schema_field(serializers.CharField(allow_null=True))
    def get_partner_phone(self, instance: Booking) -> str | None:
        """The assigned Partner's number, only while the Partner can see the Customer's.

        `RECOVERY_REQUIRED` is outside the disclosure statuses, so the Partner who released is never
        offered as someone to call.
        """

        gates = booking_gates(instance, instance.fulfilment_unit, timezone.now())
        if not discloses_site_details(instance, gates):
            return None
        return instance.partner.user.phone_number

    @extend_schema_field(serializers.CharField(allow_null=True))
    def get_partner_display_name(self, instance: Booking) -> str | None:
        """`null` while a replacement is being found, because nobody is coming yet.

        `Booking.partner` still holds the Partner who released — that column is rewritten only
        when `adopt_replacement_reservation` lands a replacement — so reading it during recovery
        names the one person who is definitely not turning up, directly under a status that says
        somebody else is being assigned.

        Operations' projection deliberately keeps naming them: who dropped the job is the whole
        point of the case they are working.
        """

        if instance.status == Booking.Status.RECOVERY_REQUIRED:
            return None
        return instance.partner.display_name

    @extend_schema_field(WorkTaskSerializer(many=True))
    def get_work_tasks(self, instance: Booking) -> Any:
        return WorkTaskSerializer(instance.work_tasks.all(), many=True).data

    @extend_schema_field(ScopeAmendmentSerializer(allow_null=True))
    def get_active_amendment(self, instance: Booking) -> Any:
        amendment = (
            ScopeAmendment.objects.filter(
                booking=instance,
                # Approved but unpaid stays here, so the Customer can finish or retry its payment.
                status__in=(
                    ScopeAmendment.Status.PROPOSED,
                    ScopeAmendment.Status.PAYMENT_PENDING,
                ),
            )
            .prefetch_related("lines")
            .order_by("-created_at")
            .first()
        )
        return None if amendment is None else ScopeAmendmentSerializer(amendment).data

    @extend_schema_field(CompletionSubmissionSerializer(allow_null=True))
    def get_completion(self, instance: Booking) -> Any:
        submission = (
            CompletionSubmission.objects.filter(booking=instance)
            .prefetch_related("outcomes")
            .order_by("-submitted_at")
            .first()
        )
        return None if submission is None else CompletionSubmissionSerializer(submission).data

    @extend_schema_field(CancellationPreviewSerializer(allow_null=True))
    def get_cancellation_preview(self, instance: Booking) -> Any:
        """Priced here rather than in the browser, and `null` when cancelling is not on offer.

        Imported inside the method: `fulfilment.cancellation` imports this module's siblings and
        a module-scope import closes the loop.
        """

        from apps.fulfilment.cancellation import preview_cancellation  # noqa: PLC0415

        unit = instance.fulfilment_unit
        if unit is None:
            return None
        preview = preview_cancellation(unit=unit, booking=instance)
        return None if preview is None else CancellationPreviewSerializer(preview).data

    @extend_schema_field(ReschedulePreviewSerializer(allow_null=True))
    def get_reschedule_preview(self, instance: Booking) -> Any:
        """Whether this visit can be moved, and the sentence to show when it cannot.

        Two things the client cannot work out for itself, and got wrong when it tried. The
        notice rule is keyed on the *frozen quote-time* fee ladder — a visit is movable only
        while its free cancellation band still applies — and no browser holds that snapshot.
        A client guessing from `status` alone offers Reschedule on a visit fourteen hours out
        and lands the Customer on a grid where every slot is refused.
        """

        from apps.fulfilment.cancellation import preview_reschedule  # noqa: PLC0415

        unit = instance.fulfilment_unit
        if unit is None:
            return None
        return ReschedulePreviewSerializer(preview_reschedule(unit=unit, booking=instance)).data

    @extend_schema_field(CustomerMoreTimeSerializer)
    def get_more_time(self, instance: Booking) -> Any:
        requests = _requests_of(instance)
        pending = next(
            (row for row in requests if row.status == MoreTimeRequest.Status.PENDING), None
        )
        return CustomerMoreTimeSerializer(
            {"pending": pending, "arriving_by": _arriving_by(instance, requests)}
        ).data

    @extend_schema_field(serializers.DateTimeField())
    def get_server_now(self, _instance: Booking) -> str:
        return timezone.now().isoformat()


class StartOtpSerializer(serializers.Serializer[dict[str, Any]]):
    """The code the Customer reads out to let work begin.

    `code` is published, and only here: this endpoint is the Booking's own Customer's, behind
    `_customer_booking` and the service's customer check, so nobody else can reach it — not the
    Partner, whose half is typing the code in. Showing it on screen means a job never waits on an
    SMS arriving; the SMS is a courtesy copy. `development_code` is the legacy field, still the
    same digits but only where `OTP_DEVELOPMENT_CODE_ENABLED`.
    """

    booking_id = serializers.UUIDField()
    expires_at = serializers.DateTimeField()
    code_length = serializers.IntegerField()
    code = serializers.CharField()
    development_code = serializers.CharField(allow_null=True, required=False)
    server_now = serializers.DateTimeField()


# --------------------------------------------------------------------------------------------
# Partner projection
# --------------------------------------------------------------------------------------------


class PartnerBookingEarningSerializer(serializers.Serializer[dict[str, object]]):
    """One Partner's own money for one job — never the Customer's invoice."""

    gross_paise = serializers.IntegerField()
    commission_paise = serializers.IntegerField()
    net_paise = serializers.IntegerField()
    currency = serializers.CharField()
    status = serializers.CharField()
    calculation_snapshot = serializers.JSONField()


class PartnerBookingEstimatedEarningSerializer(serializers.Serializer[dict[str, object]]):
    """The booked-scope estimate, before completion determines the final ledger earning."""

    gross_paise = serializers.IntegerField(min_value=0)
    commission_paise = serializers.IntegerField(min_value=0)
    net_paise = serializers.IntegerField(min_value=0)
    currency = serializers.CharField(max_length=3)


class PartnerBookingServiceLineSerializer(serializers.Serializer[dict[str, object]]):
    """One immutable service line carried from the offer into the accepted job."""

    line_id = serializers.UUIDField()
    service_label = serializers.CharField()
    quantity = serializers.IntegerField(min_value=1)
    scope = serializers.DictField(child=serializers.JSONField())


class PartnerBookingListQuerySerializer(serializers.Serializer[dict[str, object]]):
    """Which shelf of the Partner's work to read.

    Buckets rather than raw statuses, because a Partner is answering "what do I
    have to do now?", not "which of eleven states is this row in". The mapping
    lives on the server so the app cannot invent a bucket the queue does not
    honour.
    """

    bucket = serializers.ChoiceField(
        choices=("active", "completed", "cancelled"),
        required=False,
    )


class PartnerBookingGatesSerializer(serializers.Serializer[dict[str, object]]):
    """The visit's server-clock windows (`apps.fulfilment.gates`), so the app can count down to
    them instead of guessing. `allowed_actions` is the authority on what is open right now."""

    address_unlocks_at = serializers.DateTimeField()
    en_route_opens_at = serializers.DateTimeField()
    en_route_closes_at = serializers.DateTimeField()
    arrival_opens_at = serializers.DateTimeField()
    arrival_closes_at = serializers.DateTimeField()


class PartnerMoreTimeSerializer(serializers.Serializer[Any]):
    """Running late, as the partner's job screen needs it (`apps.fulfilment.more_time`).

    `blocked_reason` is `null` when `options` can be asked for now; otherwise why not, for the app
    to word. `pending` is the question the Customer has not answered yet; `latest` the last one
    that settled; `extended_until` the later arrival the Customer agreed to, if any.
    """

    can_ask = serializers.BooleanField()
    blocked_reason = serializers.ChoiceField(
        choices=MoreTimeBlock.choices,
        allow_null=True,
    )
    options = MoreTimeOptionSerializer(many=True)
    asks_left = serializers.IntegerField()
    pending = MoreTimeRequestSerializer(allow_null=True)
    latest = MoreTimeRequestSerializer(allow_null=True)
    extended_until = serializers.DateTimeField(allow_null=True)


#: Every Partner command on a booked visit, named as the `BookingCommand` it records.
PARTNER_BOOKING_ACTIONS = (
    "MARK_EN_ROUTE",
    "MARK_ARRIVED",
    "CUSTOMER_UNAVAILABLE_WAIT_STARTED",
    "START_WORK",
    "ABORT_WORK",
    "SUBMIT_COMPLETION",
    "PARTNER_RELEASE",
    "REQUEST_MORE_TIME",
)


def _more_time_state(booking: Booking, unit: Any) -> Any:
    from apps.fulfilment.more_time import more_time_state  # noqa: PLC0415 - imports services

    return more_time_state(booking=booking, unit=unit)


def _partner_allowed_actions(booking: Booking, gates: BookingGates) -> list[str]:
    """What this Partner's commands would accept right now — status, then clock.

    Mirrors the command guards rather than replacing them: every command still checks its own
    status and gate, so a stale list costs the Partner a 409, never a wrong transition. Imported
    inside the function for the same cycle reason as `get_cancellation_preview`.
    """

    from apps.fulfilment.completion import COMPLETION_SUBMITTABLE_STATUSES  # noqa: PLC0415
    from apps.fulfilment.recovery_services import RELEASABLE_BOOKING_STATUSES  # noqa: PLC0415

    status = booking.status
    actions: list[str] = []
    if status == Booking.Status.CONFIRMED and gates.is_open(GatedAction.MARK_EN_ROUTE):
        actions.append("MARK_EN_ROUTE")
    if status == Booking.Status.EN_ROUTE and gates.is_open(GatedAction.MARK_ARRIVED):
        actions.append("MARK_ARRIVED")
    if status == Booking.Status.ARRIVED:
        if booking.customer_unavailable_wait_started_at is None:
            actions.append("CUSTOMER_UNAVAILABLE_WAIT_STARTED")
        actions.append("START_WORK")
    if status == Booking.Status.IN_PROGRESS:
        actions.append("ABORT_WORK")
    if status in COMPLETION_SUBMITTABLE_STATUSES:
        actions.append("SUBMIT_COMPLETION")
    if status in RELEASABLE_BOOKING_STATUSES:
        actions.append("PARTNER_RELEASE")
    unit = booking.fulfilment_unit
    if unit is not None and _more_time_state(booking, unit).can_ask:
        actions.append("REQUEST_MORE_TIME")
    return actions


def _visit_address(booking: Booking) -> Address | None:
    unit = booking.fulfilment_unit
    return None if unit is None else unit.booking_group.address


class PartnerBookingSerializer(serializers.ModelSerializer[Booking]):
    """The same visit, as the Partner assigned to it sees it.

    Deliberately does not carry `order_id`, any sibling unit or the Customer's invoice. Its
    estimate and settled earning are this Partner's own money for this one unit. The Booking Group
    is not addressable from here at all: `G7` requires that a Partner cannot reach a sibling unit's
    scope or earnings, and the cheapest way to guarantee that is to never publish the identifier
    that would let them try.

    ## The door and the number, on a clock

    `site_address`, `directions_url`, `customer_first_name` and `customer_phone` are `null` until
    `M1_ADDRESS_UNLOCK_MINUTES` before the start, and `null` again once the visit stops being live
    (`gates.discloses_site_details`). Before that the Partner sees `approximate_area` — the
    locality, never the line. This projection is only ever served to the Booking's own Partner
    (`views.base._partner_booking`), so the gate here is *when*, not *who*. The pin is never
    published as coordinates; it travels only inside the directions link.
    """

    fulfilment_unit_id = serializers.UUIDField(read_only=True, allow_null=True)
    display_title = serializers.SerializerMethodField()
    approximate_area = serializers.SerializerMethodField()
    service_lines = serializers.SerializerMethodField()
    requirements = serializers.SerializerMethodField()
    work_tasks = serializers.SerializerMethodField()
    evidence = serializers.SerializerMethodField()
    active_amendment = serializers.SerializerMethodField()
    estimated_earning = serializers.SerializerMethodField()
    earning = serializers.SerializerMethodField()
    gates = serializers.SerializerMethodField()
    allowed_actions = serializers.SerializerMethodField()
    more_time = serializers.SerializerMethodField()
    site_address = serializers.SerializerMethodField()
    directions_url = serializers.SerializerMethodField()
    customer_first_name = serializers.SerializerMethodField()
    customer_phone = serializers.SerializerMethodField()
    #: How many digits the Customer's start code has (`JOB_CODE_LENGTH`), so the Partner's
    #: entry draws exactly that many boxes and never guesses.
    start_code_length = serializers.SerializerMethodField()
    server_now = serializers.SerializerMethodField()

    class Meta:
        model = Booking
        fields = (
            "id",
            "fulfilment_unit_id",
            "display_title",
            "approximate_area",
            "service_lines",
            "requirements",
            "status",
            "version",
            "scheduled_start",
            "estimated_duration_minutes",
            "en_route_at",
            "arrived_at",
            "customer_unavailable_wait_started_at",
            "late_declared_at",
            "assignment_acknowledged_at",
            "work_tasks",
            "evidence",
            "active_amendment",
            "estimated_earning",
            "earning",
            "gates",
            "allowed_actions",
            "more_time",
            "site_address",
            "directions_url",
            "customer_first_name",
            "customer_phone",
            "start_code_length",
            "server_now",
        )
        read_only_fields = fields

    def get_start_code_length(self, _booking: Booking) -> int:
        return int(settings.JOB_CODE_LENGTH)

    def _gates(self, booking: Booking) -> BookingGates:
        """One gate evaluation per Booking per response, so every field agrees on the instant."""

        cache: dict[object, BookingGates] = self.context.setdefault("_booking_gates", {})
        if booking.id not in cache:
            cache[booking.id] = booking_gates(booking, booking.fulfilment_unit, timezone.now())
        return cache[booking.id]

    def _discloses(self, booking: Booking) -> bool:
        return discloses_site_details(booking, self._gates(booking))

    @extend_schema_field(PartnerBookingGatesSerializer)
    def get_gates(self, booking: Booking) -> dict[str, object]:
        gates = self._gates(booking)
        return {
            "address_unlocks_at": gates.address_unlocks_at.isoformat(),
            "en_route_opens_at": gates.en_route_opens_at.isoformat(),
            "en_route_closes_at": gates.en_route_closes_at.isoformat(),
            "arrival_opens_at": gates.arrival_opens_at.isoformat(),
            "arrival_closes_at": gates.arrival_closes_at.isoformat(),
        }

    @extend_schema_field(
        serializers.ListField(child=serializers.ChoiceField(choices=PARTNER_BOOKING_ACTIONS))
    )
    def get_allowed_actions(self, booking: Booking) -> list[str]:
        return _partner_allowed_actions(booking, self._gates(booking))

    @extend_schema_field(PartnerMoreTimeSerializer(allow_null=True))
    def get_more_time(self, booking: Booking) -> Any:
        unit = booking.fulfilment_unit
        if unit is None:
            return None
        state = _more_time_state(booking, unit)
        return PartnerMoreTimeSerializer(
            {
                "can_ask": state.can_ask,
                "blocked_reason": state.blocked,
                "options": [
                    {
                        "minutes": option.minutes,
                        "arrive_by": option.arrive_by,
                        "needs_customer_ok": option.needs_customer_ok,
                    }
                    for option in state.options
                ],
                "asks_left": state.asks_left,
                "pending": state.pending,
                "latest": state.latest,
                "extended_until": booking.arrival_extended_until,
            }
        ).data

    @extend_schema_field(PartnerSiteAddressSerializer(allow_null=True))
    def get_site_address(self, booking: Booking) -> dict[str, str] | None:
        address = _visit_address(booking)
        if address is None or not self._discloses(booking):
            return None
        return site_address_payload(address)

    @extend_schema_field(serializers.CharField(allow_null=True))
    def get_directions_url(self, booking: Booking) -> str | None:
        """The Google Maps route to the Customer's pin, under the address gate; `null` while
        locked. The same link as `site_address.directions_url`, published flat for a nav button."""

        address = _visit_address(booking)
        if address is None or not self._discloses(booking):
            return None
        return directions_url(address.latitude, address.longitude)

    @extend_schema_field(serializers.CharField(allow_null=True))
    def get_customer_first_name(self, booking: Booking) -> str | None:
        """First name only — what a greeting or a gate register needs — under the address gate.

        The generic fallback is deliberate, as on the M2 visit: a Customer whose profile has no
        name still needs a word to use at the door.
        """

        if not self._discloses(booking):
            return None
        full_name = (booking.customer.full_name or "").strip()
        return full_name.split()[0] if full_name else "Customer"

    @extend_schema_field(serializers.CharField(allow_null=True))
    def get_customer_phone(self, booking: Booking) -> str | None:
        """The Customer's number while the visit is live and inside the unlock window."""

        if not self._discloses(booking):
            return None
        return booking.customer.phone_number

    @extend_schema_field(serializers.CharField(allow_null=True))
    def get_display_title(self, booking: Booking) -> str | None:
        """Name the immutable booked service even before operational tasks are materialized."""

        unit = booking.fulfilment_unit
        if unit is None:
            return None
        labels = [line.label for line in unit.lines.all() if line.kind == QuoteLine.Kind.SERVICE]
        if not labels:
            return None
        return labels[0] if len(labels) == 1 else f"{labels[0]} +{len(labels) - 1} more"

    @extend_schema_field(serializers.CharField(allow_null=True))
    def get_approximate_area(self, booking: Booking) -> str | None:
        """The Customer's locality — where to plan the day around — never the street line.

        It used to be the service area's name, which can span a whole city and told a Partner
        nothing about whether a 9:00 job and an 11:00 job were ten minutes or ninety apart.
        """

        address = _visit_address(booking)
        return None if address is None else address.locality

    @extend_schema_field(PartnerBookingServiceLineSerializer(many=True))
    def get_service_lines(self, booking: Booking) -> list[dict[str, object]]:
        """Publish the accepted service scope before start-OTP materializes work tasks."""

        unit = booking.fulfilment_unit
        if unit is None:
            return []
        result: list[dict[str, object]] = []
        for line in unit.lines.all():
            if line.kind != QuoteLine.Kind.SERVICE:
                continue
            snapshot = line.snapshot if isinstance(line.snapshot, dict) else {}
            raw_scope = snapshot.get("scope", {})
            scope = raw_scope if isinstance(raw_scope, dict) else {}
            result.append(
                {
                    "line_id": str(line.id),
                    "service_label": line.label,
                    "quantity": line.quantity,
                    "scope": scope,
                }
            )
        return result

    @extend_schema_field(serializers.ListField(child=serializers.CharField()))
    def get_requirements(self, booking: Booking) -> list[str]:
        """Tools frozen with the booked configuration, matching the accepted offer."""

        unit = booking.fulfilment_unit
        if unit is None:
            return []
        requirements: set[str] = set()
        for line in unit.lines.all():
            if line.kind != QuoteLine.Kind.SERVICE:
                continue
            snapshot = line.snapshot if isinstance(line.snapshot, dict) else {}
            raw_configuration = snapshot.get("configuration", {})
            if not isinstance(raw_configuration, dict):
                continue
            raw_requirements = raw_configuration.get("required_equipment", [])
            if not isinstance(raw_requirements, list):
                continue
            requirements.update(
                item.strip() for item in raw_requirements if isinstance(item, str) and item.strip()
            )
        return sorted(requirements)

    @extend_schema_field(WorkTaskSerializer(many=True))
    def get_work_tasks(self, instance: Booking) -> Any:
        return WorkTaskSerializer(instance.work_tasks.all(), many=True).data

    @extend_schema_field(WorkEvidenceSerializer(many=True))
    def get_evidence(self, instance: Booking) -> Any:
        return WorkEvidenceSerializer(instance.evidence.all(), many=True).data

    @extend_schema_field(ScopeAmendmentSerializer(allow_null=True))
    def get_active_amendment(self, instance: Booking) -> Any:
        amendment = (
            ScopeAmendment.objects.filter(booking=instance, status=ScopeAmendment.Status.PROPOSED)
            .prefetch_related("lines")
            .order_by("-created_at")
            .first()
        )
        return None if amendment is None else ScopeAmendmentSerializer(amendment).data

    @extend_schema_field(PartnerBookingEstimatedEarningSerializer(allow_null=True))
    def get_estimated_earning(self, booking: Booking) -> dict[str, object] | None:
        """The offer-equivalent estimate; final settlement remains `earning`."""

        estimate = estimated_booking_earning(booking)
        if estimate is None:
            return None
        return {
            "gross_paise": estimate.gross_paise,
            "commission_paise": estimate.commission_paise,
            "net_paise": estimate.net_paise,
            "currency": estimate.currency,
        }

    @extend_schema_field(PartnerBookingEarningSerializer(allow_null=True))
    def get_earning(self, booking: Booking) -> dict[str, object] | None:
        """What **this Partner** earns from this job, once it has settled.

        Their own ledger line, not the Customer's invoice. The two are different
        numbers and only one of them is the Partner's business: the Customer's
        total carries a platform fee and tax that are not the Partner's to
        receive, and showing it here would tell them they earned a figure they
        will never be paid.

        `null` until settlement writes the entry — an unfinished job has no
        earning yet, and a projected one would be a promise made by a serializer.
        `calculation_snapshot` is published because a Partner is entitled to see
        why they were paid what they were paid; hiding it turns every payment
        question into a support ticket.
        """
        entry = (
            PartnerLedgerEntry.objects.filter(
                booking=booking,
                kind=PartnerLedgerEntry.Kind.EARNING,
            )
            .order_by("-created_at")
            .first()
        )
        if entry is None:
            return None
        return {
            "gross_paise": entry.gross_paise,
            "commission_paise": entry.commission_paise,
            "net_paise": entry.net_paise,
            "currency": entry.currency,
            "status": entry.status,
            "calculation_snapshot": entry.calculation_snapshot,
        }

    @extend_schema_field(serializers.DateTimeField())
    def get_server_now(self, _instance: Booking) -> str:
        return timezone.now().isoformat()


# --------------------------------------------------------------------------------------------
# Operations projection
# --------------------------------------------------------------------------------------------


class PartnerBookingPageSerializer(serializers.Serializer[dict[str, object]]):
    next = serializers.URLField(allow_null=True)
    previous = serializers.URLField(allow_null=True)
    results = PartnerBookingSerializer(many=True)
    # An empty shelf carries no row to calibrate a countdown from, so the page
    # publishes the server instant too — the same reason the offer inbox does.
    server_now = serializers.DateTimeField()


class OperationsCancellationPreviewSerializer(serializers.Serializer[Any]):
    refundable_paise = serializers.IntegerField(help_text="The money a full refund returns.")
    refund_after_fee_paise = serializers.IntegerField(
        help_text="The money that comes back when the cancellation fee is kept."
    )
    policy_fee_paise = serializers.IntegerField(
        help_text="The customer's cancellation fee if it is not waived."
    )
    policy_fee_waiver = serializers.CharField(
        allow_blank=True, help_text="Set when the fee is already waived (partner released or late)."
    )
    currency = serializers.CharField()


class OperationsBookingSerializer(serializers.ModelSerializer[Booking]):
    """Cross-unit recovery context, with the audit trail that justifies it.

    Operations is the one actor that legitimately sees both sides, so this is the one
    projection that names the Partner and the Booking Group. Every read of it is audited by
    `IsOperationsUser`.

    The visit address and both phone numbers are not on the Partner's clock here: an operator
    working a case the day before — a Customer asking where their professional is, a Partner who
    cannot find the building — needs them whenever the case is open.
    """

    fulfilment_unit_id = serializers.UUIDField(read_only=True, allow_null=True)
    booking_group_id = serializers.SerializerMethodField()
    partner_id = serializers.UUIDField(read_only=True)
    partner_display_name = serializers.SerializerMethodField()
    partner_phone = serializers.SerializerMethodField()
    customer_name = serializers.SerializerMethodField()
    customer_phone = serializers.SerializerMethodField()
    site_address = serializers.SerializerMethodField()
    work_tasks = serializers.SerializerMethodField()
    evidence = serializers.SerializerMethodField()
    status_history = serializers.SerializerMethodField()
    operations_cancellation = serializers.SerializerMethodField()
    replacement_offer_id = serializers.SerializerMethodField()
    more_time_requests = serializers.SerializerMethodField()
    more_time_options = serializers.SerializerMethodField()
    server_now = serializers.SerializerMethodField()

    class Meta:
        model = Booking
        fields = (
            "id",
            "fulfilment_unit_id",
            "booking_group_id",
            "order_id",
            "status",
            "version",
            "scheduled_start",
            "estimated_duration_minutes",
            "partner_id",
            "partner_display_name",
            "partner_phone",
            "customer_name",
            "customer_phone",
            "site_address",
            "en_route_at",
            "arrived_at",
            "customer_unavailable_wait_started_at",
            "late_declared_at",
            "arrival_extended_until",
            "customer_choice_until",
            "more_time_requests",
            "more_time_options",
            "cancelled_at",
            "cancellation_reason",
            "payout_hold",
            "work_tasks",
            "evidence",
            "status_history",
            "replacement_offer_id",
            "operations_cancellation",
            "server_now",
        )
        read_only_fields = fields

    @extend_schema_field(serializers.CharField())
    def get_partner_phone(self, instance: Booking) -> str:
        return instance.partner.user.phone_number

    @extend_schema_field(serializers.CharField())
    def get_customer_name(self, instance: Booking) -> str:
        return instance.customer.full_name

    @extend_schema_field(serializers.CharField())
    def get_customer_phone(self, instance: Booking) -> str:
        return instance.customer.phone_number

    @extend_schema_field(PartnerSiteAddressSerializer(allow_null=True))
    def get_site_address(self, instance: Booking) -> dict[str, str] | None:
        address = _visit_address(instance)
        return None if address is None else site_address_payload(address)

    @extend_schema_field(MoreTimeRequestSerializer(many=True))
    def get_more_time_requests(self, instance: Booking) -> Any:
        return MoreTimeRequestSerializer(_requests_of(instance), many=True).data

    @extend_schema_field(MoreTimeOptionSerializer(many=True))
    def get_more_time_options(self, instance: Booking) -> Any:
        """The later times Operations can agree for the Customer now; empty when none can be."""

        from apps.fulfilment.more_time import operations_more_time_options  # noqa: PLC0415

        unit = instance.fulfilment_unit
        if unit is None:
            return []
        return MoreTimeOptionSerializer(
            [
                {
                    "minutes": option.minutes,
                    "arrive_by": option.arrive_by,
                    "needs_customer_ok": option.needs_customer_ok,
                }
                for option in operations_more_time_options(booking=instance, unit=unit)
            ],
            many=True,
        ).data

    @extend_schema_field(OperationsCancellationPreviewSerializer(allow_null=True))
    def get_operations_cancellation(self, instance: Booking) -> Any:
        """What Operations would refund on cancelling; `null` when the visit cannot be cancelled.

        Imported inside the method for the same reason as `cancellation_preview`.
        """
        from apps.fulfilment.cancellation import preview_operations_cancellation  # noqa: PLC0415

        unit = instance.fulfilment_unit
        if unit is None:
            return None
        preview = preview_operations_cancellation(unit=unit, booking=instance)
        return None if preview is None else OperationsCancellationPreviewSerializer(preview).data

    @extend_schema_field(serializers.UUIDField(allow_null=True))
    def get_replacement_offer_id(self, instance: Booking) -> Any:
        """The committed replacement offer `recover/` adopts, while the Booking awaits one.

        `null` unless the Booking is `RECOVERY_REQUIRED` and a replacement Partner has accepted
        and committed — so the console offers "Confirm replacement" only when the server will
        take it, instead of asking an operator to paste an offer id.
        """
        awaiting = instance.status == Booking.Status.RECOVERY_REQUIRED
        if not awaiting or instance.fulfilment_unit_id is None:
            return None
        offer = (
            PartnerOffer.objects.filter(
                fulfilment_unit_id=instance.fulfilment_unit_id,
                status=PartnerOffer.Status.COMMITTED,
                reservation__isnull=False,
            )
            .exclude(reservation_id=instance.reservation_id)
            .order_by("-created_at")
            .first()
        )
        return None if offer is None else offer.id

    @extend_schema_field(serializers.UUIDField(allow_null=True))
    def get_booking_group_id(self, instance: Booking) -> Any:
        unit = instance.fulfilment_unit
        return None if unit is None else unit.booking_group_id

    @extend_schema_field(serializers.CharField())
    def get_partner_display_name(self, instance: Booking) -> str:
        return instance.partner.display_name

    @extend_schema_field(WorkTaskSerializer(many=True))
    def get_work_tasks(self, instance: Booking) -> Any:
        return WorkTaskSerializer(instance.work_tasks.all(), many=True).data

    @extend_schema_field(WorkEvidenceSerializer(many=True))
    def get_evidence(self, instance: Booking) -> Any:
        return WorkEvidenceSerializer(instance.evidence.all(), many=True).data

    @extend_schema_field(BookingStatusHistorySerializer(many=True))
    def get_status_history(self, instance: Booking) -> Any:
        return BookingStatusHistorySerializer(instance.status_history.all(), many=True).data

    @extend_schema_field(serializers.DateTimeField())
    def get_server_now(self, _instance: Booking) -> str:
        return timezone.now().isoformat()


# --------------------------------------------------------------------------------------------
# Command request bodies
# --------------------------------------------------------------------------------------------


class CustomerContactAttemptRequestSerializer(serializers.Serializer[dict[str, Any]]):
    outcome = serializers.CharField(max_length=32)


class StartOtpVerifyRequestSerializer(VersionedCommandSerializer):
    code = serializers.CharField(max_length=12, trim_whitespace=True)


class PartnerRouteOriginSerializer(serializers.Serializer[dict[str, Any]]):
    """Where the Partner is now. Used for this one route and not stored."""

    latitude = serializers.DecimalField(
        max_digits=9, decimal_places=6, min_value=Decimal("-90"), max_value=Decimal("90")
    )
    longitude = serializers.DecimalField(
        max_digits=9, decimal_places=6, min_value=Decimal("-180"), max_value=Decimal("180")
    )


class PartnerVisitRouteSerializer(serializers.Serializer[dict[str, Any]]):
    """The road route to the visit, for the Partner's map.

    There is no separate destination point: the line ends at the Customer's pin, which is all a
    map needs, and the pin still never travels as bare coordinates (see
    `PartnerSiteAddressSerializer`).
    """

    encoded_polyline = serializers.CharField(
        help_text="Google encoded polyline from the Partner to the Customer's pin."
    )
    distance_meters = serializers.IntegerField(min_value=0)
    duration_seconds = serializers.IntegerField(
        min_value=0, help_text="Two-wheeler travel time with live traffic."
    )
    server_now = serializers.DateTimeField()


class AssistedStartRequestSerializer(VersionedCommandSerializer):
    outage_reason = serializers.CharField(max_length=240, allow_blank=False, trim_whitespace=True)


class OperationsCancelRequestSerializer(VersionedCommandSerializer):
    reason = serializers.CharField(max_length=240, allow_blank=False, trim_whitespace=True)
    full_refund = serializers.BooleanField(
        help_text="`true` waives the cancellation fee; `false` applies the customer's fee ladder."
    )


class EvidenceUploadRequestSerializer(serializers.Serializer[dict[str, Any]]):
    kind = serializers.ChoiceField(choices=WorkEvidence.Kind.choices)
    content_type = serializers.CharField(max_length=120)
    size_bytes = serializers.IntegerField(min_value=1)


class EvidenceUploadGrantSerializer(serializers.Serializer[dict[str, Any]]):
    """A short-lived, single-attempt grant to put bytes in a private bucket.

    The token is published because the browser must send it, and for no longer than one attempt:
    FE-07 established that a signed grant lives in component state and is dropped afterwards,
    never persisted. `expires_at` is what makes that enforceable.
    """

    object_key = serializers.CharField()
    upload_url = serializers.CharField()
    upload_token = serializers.CharField()
    resumable_url = serializers.CharField()
    method = serializers.CharField()
    expires_at = serializers.DateTimeField()


class EvidenceFinalizeRequestSerializer(serializers.Serializer[dict[str, Any]]):
    """The client's claim about what it uploaded; Django streams the object and checks it.

    `sha256` is not trusted — it is *compared*. The same three-step shape FE-07 established for
    KYC: the client computes the digest locally, Django recomputes it from the bytes actually in
    the bucket, and a mismatch fails closed. Sending it is what makes the comparison possible.
    """

    kind = serializers.ChoiceField(choices=WorkEvidence.Kind.choices)
    object_key = serializers.CharField(max_length=512)
    content_type = serializers.CharField(max_length=120)
    size_bytes = serializers.IntegerField(min_value=1)
    sha256 = serializers.RegexField(r"^[0-9a-f]{64}$")
    work_task_id = serializers.UUIDField(required=False, allow_null=True)


class ProposeAmendmentRequestSerializer(VersionedCommandSerializer):
    reason = serializers.CharField(max_length=240, allow_blank=False, trim_whitespace=True)
    task_quantity = serializers.IntegerField(min_value=1)


class OutcomeInputSerializer(serializers.Serializer[dict[str, Any]]):
    work_task_id = serializers.UUIDField()
    outcome = serializers.ChoiceField(choices=WorkOutcome.Outcome.choices)
    quantity = serializers.IntegerField(min_value=0, default=0)
    reason = serializers.CharField(max_length=240, allow_blank=True, default="")


class SubmitCompletionRequestSerializer(VersionedCommandSerializer):
    notes = serializers.CharField(max_length=2000, allow_blank=True, default="")
    safety_damage_declared = serializers.BooleanField(default=False)
    outcomes = OutcomeInputSerializer(many=True)

    def validate_outcomes(self, value: list[dict[str, Any]]) -> list[dict[str, Any]]:
        if not value:
            raise serializers.ValidationError(
                "A completion report must state an outcome for every task."
            )
        return value


class DisputeCompletionRequestSerializer(VersionedCommandSerializer):
    dispute_reason = serializers.CharField(max_length=240, allow_blank=False, trim_whitespace=True)
    disputed_outcome_ids = serializers.ListField(
        child=serializers.UUIDField(), required=False, allow_empty=True
    )


class MoreTimeAskRequestSerializer(VersionedCommandSerializer):
    """How many minutes later: one of `more_time.options[].minutes`."""

    minutes = serializers.IntegerField(min_value=1)


class MoreTimeAllowRequestSerializer(serializers.Serializer[dict[str, Any]]):
    request_id = serializers.UUIDField()


class OperationsMoreTimeRequestSerializer(VersionedCommandSerializer):
    """One of `more_time_options[].minutes`, and how the Customer agreed."""

    minutes = serializers.IntegerField(min_value=1)
    reason = serializers.CharField(max_length=240)


class RescheduleBookingRequestSerializer(VersionedCommandSerializer):
    new_requested_start = serializers.DateTimeField()


class GroupCommandSerializer(serializers.Serializer[dict[str, Any]]):
    expected_version = serializers.IntegerField(min_value=1)


class GroupCancelRequestSerializer(GroupCommandSerializer):
    reason = serializers.CharField(max_length=240, allow_blank=False, trim_whitespace=True)


class GroupRescheduleRequestSerializer(GroupCommandSerializer):
    new_group_start = serializers.DateTimeField()


class GroupAddressChangeRequestSerializer(GroupCommandSerializer):
    new_address_id = serializers.UUIDField()


class RecoverBookingRequestSerializer(VersionedCommandSerializer):
    offer_id = serializers.UUIDField()


# --------------------------------------------------------------------------------------------
# Command result bodies
# --------------------------------------------------------------------------------------------


class UnitCancellationOutcomeSerializer(serializers.Serializer[dict[str, Any]]):
    fulfilment_unit_id = serializers.UUIDField()
    booking_id = serializers.UUIDField()
    outcome = serializers.CharField()
    booking_status = serializers.CharField()
    fee_paise = serializers.IntegerField()
    refund_ids = serializers.ListField(child=serializers.UUIDField())


class GroupCancellationResultSerializer(serializers.Serializer[dict[str, Any]]):
    booking_group_id = serializers.UUIDField()
    group_status = serializers.CharField()
    group_version = serializers.IntegerField()
    units = UnitCancellationOutcomeSerializer(many=True)
    server_now = serializers.DateTimeField()


class UnitRescheduleOutcomeSerializer(serializers.Serializer[dict[str, Any]]):
    fulfilment_unit_id = serializers.UUIDField()
    booking_id = serializers.UUIDField()
    old_requested_start = serializers.DateTimeField()
    new_requested_start = serializers.DateTimeField()


class GroupRescheduleResultSerializer(serializers.Serializer[dict[str, Any]]):
    booking_group_id = serializers.UUIDField()
    group_version = serializers.IntegerField()
    shift_seconds = serializers.IntegerField()
    units = UnitRescheduleOutcomeSerializer(many=True)
    server_now = serializers.DateTimeField()


class BookingCancellationResultSerializer(serializers.Serializer[dict[str, Any]]):
    booking = CustomerBookingSerializer()
    refund_ids = serializers.ListField(child=serializers.UUIDField())


class AmendmentApprovalResultSerializer(serializers.Serializer[dict[str, Any]]):
    amendment = ScopeAmendmentSerializer()
    payment_attempt_id = serializers.UUIDField()
    amount_paise = serializers.IntegerField()
    coupon_discount_paise = serializers.IntegerField()
    coin_discount_paise = serializers.IntegerField()
    razorpay_amount_paise = serializers.IntegerField()
    currency = serializers.CharField()


#: A visit is late once its start time has passed and the professional has not started.
LATE_STATUSES = (Booking.Status.CONFIRMED, Booking.Status.EN_ROUTE)


class OperationsBookingRowSerializer(serializers.ModelSerializer[Booking]):
    """One home-service visit in the Operations bookings list: enough to find it and see if it
    needs a hand. The full record, with history and actions, is `OperationsBookingSerializer`."""

    customer_name = serializers.SerializerMethodField()
    customer_phone = serializers.SerializerMethodField()
    partner_display_name = serializers.SerializerMethodField()
    partner_phone = serializers.SerializerMethodField()
    services = serializers.SerializerMethodField()
    area = serializers.SerializerMethodField()
    total_paise = serializers.SerializerMethodField()
    is_late = serializers.SerializerMethodField()

    class Meta:
        model = Booking
        fields = (
            "id",
            "status",
            "scheduled_start",
            "estimated_duration_minutes",
            "created_at",
            "customer_name",
            "customer_phone",
            "partner_display_name",
            "partner_phone",
            "services",
            "area",
            "total_paise",
            "is_late",
            "payout_hold",
            "needs_redispatch",
        )
        read_only_fields = fields

    @extend_schema_field(serializers.CharField())
    def get_customer_name(self, instance: Booking) -> str:
        return instance.customer.full_name

    @extend_schema_field(serializers.CharField())
    def get_customer_phone(self, instance: Booking) -> str:
        return instance.customer.phone_number

    @extend_schema_field(serializers.CharField())
    def get_partner_display_name(self, instance: Booking) -> str:
        return instance.partner.display_name

    @extend_schema_field(serializers.CharField())
    def get_partner_phone(self, instance: Booking) -> str:
        return instance.partner.user.phone_number

    @extend_schema_field(serializers.ListField(child=serializers.CharField()))
    def get_services(self, instance: Booking) -> list[str]:
        """What is being done: the service lines, never the fee or minimum-visit lines."""
        unit = instance.fulfilment_unit
        if unit is None:
            return []
        return [line.label for line in unit.lines.all() if line.kind == QuoteLine.Kind.SERVICE]

    @extend_schema_field(serializers.CharField())
    def get_area(self, instance: Booking) -> str:
        unit = instance.fulfilment_unit
        return "" if unit is None else unit.service_area.name

    @extend_schema_field(serializers.IntegerField())
    def get_total_paise(self, instance: Booking) -> int:
        unit = instance.fulfilment_unit
        return 0 if unit is None else int(unit.total_paise)

    @extend_schema_field(serializers.BooleanField())
    def get_is_late(self, instance: Booking) -> bool:
        return instance.status in LATE_STATUSES and instance.scheduled_start < timezone.now()
