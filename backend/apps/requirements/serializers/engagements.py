"""Wave C2: the two access front doors, selection, and the engagement that follows.

The A3 unlock and the A5 visit plan, the Customer's paid read of a quote, the selection that is
not yet a booking, and the engagement with its stages, evidence, events and amendments. The
boundary is the money: this is the first module in the package whose payloads cross a paywall, and
the banner below states the rule they all obey.

`partner` holds the vendor-side slot grid that fills a visit plan; `shifts` and `projects` hold
what an engagement becomes once work starts.
"""

import uuid
from collections.abc import Sequence
from datetime import date, timedelta
from typing import Any, cast

from django.conf import settings
from django.utils import timezone
from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from apps.commerce.services.payment_summary import (
    PaymentSummary,
    payment_summaries,
    payment_summary,
)
from apps.commerce.summary_serializers import (
    PaymentSummaryField,
    PaymentSummarySerializer,
    summaries_of,
)
from apps.locations.pins import directions_url
from apps.requirements import proposals, vendor_trust
from apps.requirements.models import (
    DaySettlement,
    Engagement,
    EngagementAmendment,
    EngagementEvent,
    EngagementStage,
    Proposal,
    ProposalSelection,
    QuoteUnlock,
    ShiftAttendance,
    StageCrewAssignment,
    StageEvidence,
    VisitPlan,
    VisitPlanShare,
)
from apps.requirements.payments import requirement_payment_ids
from apps.requirements.selectors import access_receipt_for, receipt_payment_shown_to
from apps.requirements.workforce.base import shift_day_state

from .enquiries import (
    ProposalIncludedSupplyLineSerializer,
    ProposalItemLineSerializer,
    ProposalLabourLineSerializer,
    ProposalMaterialLineSerializer,
    ProposalMaterialListLineSerializer,
    ProposalOtherChargeSerializer,
    ProposalStageSerializer,
    RequirementQuestionSerializer,
    RevisionRequestSerializer,
    SiteVisitSerializer,
)

# ---------------------------------------------------------------------------
# Wave C2: the two front doors, selection and the engagement
#
# Every serializer below obeys the same rule the teaser obeys in the other direction: a payload
# that crosses a paywall carries what the payer bought and nothing else. A visit-plan read goes to
# a Customer who may not have paid yet, so it carries slot times and vendor *presence* — never a
# vendor's contact details, and never another vendor's price.
# ---------------------------------------------------------------------------


class AccessCheckoutSerializer(serializers.Serializer[dict[str, Any]]):
    """What a client needs to hand a charge to the payment provider, and nothing more.

    No provider payload, no key, no signature — `M2-BE-415` asks for payment status without
    leaking provider internals, and the order id plus the amount is the whole of what a checkout
    sheet needs. **The status here is never the grant.** `PROVIDER_PENDING` and `CAPTURED` describe
    the *attempt*; whether the Customer actually has an unlock or a charged plan is the `unlock` or
    `visit_plan` object beside it, and only a verified callback moves that.
    """

    payment_attempt_id = serializers.UUIDField(read_only=True)
    #: The full price of the charge. `razorpay_amount_paise` is what the provider collects.
    amount_paise = serializers.IntegerField(read_only=True)
    coupon_discount_paise = serializers.IntegerField(read_only=True)
    coin_discount_paise = serializers.IntegerField(read_only=True)
    razorpay_amount_paise = serializers.IntegerField(read_only=True)
    currency = serializers.CharField(read_only=True)
    provider = serializers.CharField(read_only=True)
    provider_order_id = serializers.CharField(read_only=True, allow_blank=True)
    status = serializers.CharField(read_only=True)
    #: When the held visit slot — and therefore this charge — lapses. Null for the A3 unlock, which
    #: holds nothing and expires with nothing.
    expires_at = serializers.DateTimeField(read_only=True, allow_null=True)
    server_now = serializers.DateTimeField(read_only=True)


class QuoteUnlockSerializer(serializers.ModelSerializer[QuoteUnlock]):
    """The A3 purchase. `ACTIVE` is only ever reached from a verified provider callback."""

    class Meta:
        model = QuoteUnlock
        fields = (
            "id",
            "status",
            "price_paise",
            "non_responsive_rejection_count",
            "receipt_series",
            "receipt_sequence",
            "activated_at",
            "consumed_at",
            "refunded_at",
        )
        read_only_fields = fields


class UnlockStateSerializer(serializers.Serializer[dict[str, Any]]):
    """The A3 paywall as one read: what it costs, whether it can be bought, and whether it was."""

    #: How the unlock was paid and what came back. Null until there is one.
    payment_summary = PaymentSummarySerializer(read_only=True, allow_null=True)

    #: Null while nothing has been started. A `null` unlock with `is_available: true` is the state
    #: the buy button exists for.
    unlock = QuoteUnlockSerializer(read_only=True, allow_null=True)
    #: Mirrors the command's own guard so the control can be disabled — never so the client can
    #: decide. `create_unlock_checkout` re-checks under the requirement's row lock.
    is_available = serializers.BooleanField(read_only=True)
    #: Null when Operations has loaded no effective price. The screen says we cannot offer this
    #: yet; it does not invent INR 149.
    price_paise = serializers.IntegerField(read_only=True, allow_null=True)
    usable_quote_count = serializers.IntegerField(read_only=True)
    can_read_full_quotes = serializers.BooleanField(read_only=True)
    server_now = serializers.DateTimeField(read_only=True)


class VisitPlanShareSerializer(serializers.ModelSerializer[VisitPlanShare]):
    """One slot of the plan and the money that follows it.

    The split is published because the Customer is entitled to know what their money bought: a
    vendor visit payout and a Vsolve platform share, in paise, per slot. `REFUNDED` returns both.
    """

    class Meta:
        model = VisitPlanShare
        fields = (
            "id",
            "position",
            "status",
            "matching_status",
            "requested_start",
            "duration_minutes",
            "amount_paise",
            "vendor_payout_paise",
            "platform_share_paise",
            "settlement_reason_code",
            "committed_at",
            "earned_at",
            "refunded_at",
        )
        read_only_fields = fields


class VisitPlanTierSerializer(serializers.Serializer[dict[str, Any]]):
    """One row of the review screen's chooser. An empty list is the honest unpriced state."""

    plan_size = serializers.IntegerField(read_only=True)
    price_paise = serializers.IntegerField(read_only=True)


class VisitPlanSerializer(serializers.ModelSerializer[VisitPlan]):
    shares = VisitPlanShareSerializer(many=True, read_only=True)
    payment_attempt_id = serializers.UUIDField(read_only=True, allow_null=True)

    class Meta:
        model = VisitPlan
        fields = (
            "id",
            "status",
            "plan_size",
            "price_paise",
            #: What the Customer still owes: the tier price less any credit carried over from an
            #: A3 unlock when Operations reclassified the request. `M2-BE-427` — never charge twice.
            "credit_paise",
            "chargeable_paise",
            #: The pending checkout-free charge backing this plan, so a screen reopened mid-payment
            #: can hand it to the provider again. It is null before checkout, after a fully
            #: credited plan, and after a never-charged void.
            "payment_attempt_id",
            "shares",
            "receipt_series",
            "receipt_sequence",
            #: When every slot should be filled. Unfilled shares auto-refund past it.
            "fill_due_at",
            "chosen_at",
            "charged_at",
            "settled_at",
        )
        read_only_fields = fields


class VisitPlanStateSerializer(serializers.Serializer[dict[str, Any]]):
    """The A5 front door as one read: the chooser before, the tracker after.

    Deliberately one endpoint for both. Before a plan exists it carries the priced tiers the review
    screen offers; after one exists it carries the plan, its shares and the confirmed visits with
    their times. Two endpoints would have meant the tracker and the chooser could disagree about
    which plan the Customer has.
    """

    plan = VisitPlanSerializer(read_only=True, allow_null=True)
    #: What was really paid for the plan, including a quote unlock credited to it. Null until a
    #: plan exists.
    payment_summary = PaymentSummarySerializer(read_only=True, allow_null=True)
    available_tiers = VisitPlanTierSerializer(many=True, read_only=True)
    #: The confirmed visits, in slot order. This is what `M2-FE-421`'s tracker renders: when each
    #: professional is coming. Vendor identity is disclosed here **only** for a confirmed visit —
    #: somebody entering a home must be nameable — and never for an open slot.
    visits = SiteVisitSerializer(many=True, read_only=True)
    #: Mirrors `create_visit_plan_checkout`'s guard: true once a vendor holds a slot and the plan
    #: has not been paid for. The command re-checks.
    checkout_available = serializers.BooleanField(read_only=True)
    #: When the professional's hold on the held slot lapses (1.119.0), or null when nothing is
    #: held. The slot is handed back at this time if the plan is still unpaid, so the screen counts
    #: down to it and stops offering the payment once it passes.
    hold_expires_at = serializers.DateTimeField(read_only=True, allow_null=True)
    can_read_full_estimates = serializers.BooleanField(read_only=True)
    server_now = serializers.DateTimeField(read_only=True)


class VisitPlanChooseSerializer(serializers.Serializer[dict[str, Any]]):
    #: 1, 2 or 3 professionals. No default: how many people come to a Customer's home is their
    #: decision, and a default would be the platform quietly making it.
    plan_size = serializers.IntegerField(min_value=1, max_value=3)


class VendorCardSerializer(serializers.Serializer[dict[str, Any]]):
    """A responding vendor, as much of one as the Customer has paid to see.

    An explicit field list for the same reason `QuoteTeaserSerializer` is one. Before a visit is
    confirmed this is a badge, a rating and a type — no name, no photo, no contact. After
    confirmation the name is disclosed, because a person is entering the Customer's home and must
    be nameable; contact stays masked until the engagement.
    """

    partner_id = serializers.UUIDField(read_only=True)
    vendor_type = serializers.CharField(read_only=True)
    #: The real badge since 1.26.0: an Operations-approved `PartnerApplication`. It was hardcoded
    #: `True`, which made one of the four signals a Customer weighs meaningless.
    is_verified = serializers.BooleanField(read_only=True)
    #: Present only once this vendor has confirmed a visit slot. Null otherwise, always.
    display_name = serializers.CharField(read_only=True, allow_null=True)
    #: The 5 km band the matcher ranked on, from this invitation's own `ranking_provenance`. Null
    #: when we hold no fresh position for the vendor — published as null rather than filled with
    #: the pool median, because the median is a ranking device and printing it here would tell the
    #: Customer a distance nobody measured.
    distance_band_km = serializers.IntegerField(read_only=True, allow_null=True)


class VendorCardListSerializer(serializers.Serializer[dict[str, Any]]):
    """The A5 responding pool.

    **No rating field, and that is a decision rather than an omission.** `README.md` lists a rating
    among the four pre-confirmation signals and this platform has no review model — `carts`'
    professional card already refuses to publish one for the same reason. A star count invented
    here would be this serializer deciding what a vendor's reputation is. The field arrives when a
    review aggregate does.
    """

    vendor_cards = VendorCardSerializer(many=True, read_only=True)
    server_now = serializers.DateTimeField(read_only=True)


class CustomerProposalSerializer(serializers.ModelSerializer[Proposal]):
    """A full quote or estimate, for a Customer who has paid to read it.

    The entitlement is checked in the view before this serializer is ever constructed. Vendor
    identity is present because it is exactly what the unlock or the visit plan bought; contact
    details are not, because they are released by the engagement and not by the fee.
    """

    vendor = serializers.SerializerMethodField()
    stages = ProposalStageSerializer(many=True, read_only=True)
    material_lines = ProposalMaterialLineSerializer(many=True, read_only=True)
    material_list = ProposalMaterialListLineSerializer(many=True, read_only=True)
    included_supply_list = ProposalIncludedSupplyLineSerializer(many=True, read_only=True)
    item_lines = ProposalItemLineSerializer(many=True, read_only=True)
    labour_lines = ProposalLabourLineSerializer(many=True, read_only=True)
    other_charges = ProposalOtherChargeSerializer(many=True, read_only=True)
    site_visit = SiteVisitSerializer(read_only=True, allow_null=True)
    #: The clarification thread between this Customer and this vendor, both directions, oldest
    #: first. Hung off the proposal because a question is addressed to the professional who wrote
    #: it, and the invitation is what links the two.
    questions = RequirementQuestionSerializer(
        many=True, read_only=True, source="invitation.questions"
    )
    #: The Customer's most recent ask for a change, or null.
    revision_request = serializers.SerializerMethodField()

    class Meta:
        model = Proposal
        fields = (
            "id",
            "status",
            "usability",
            "rejection_reason",
            "revision",
            "revalidation_requested_at",
            "revision_request",
            "questions",
            "vendor",
            "site_visit",
            "rate_paise_per_worker_day",
            "minimum_days",
            "worker_count",
            "estimate_type",
            "item_lines",
            "labour_lines",
            "other_charges",
            "discount_kind",
            "discount_bps",
            "discount_base_paise",
            "discount_paise",
            "discount_source",
            "total_paise",
            "tax_paise",
            "tax_basis",
            "calculation_snapshot",
            "line_subtotal_paise",
            "authorized_charges_paise",
            "taxable_value_paise",
            "partner_quote_total_paise",
            "platform_fee_paise",
            "platform_fee_tax_paise",
            "customer_total_paise",
            "inclusions",
            "exclusions",
            "scope_summary",
            "stages",
            "material_lines",
            "material_list",
            "material_brand_tier",
            "material_fulfilment_mode",
            "included_supply_list",
            "warranty_terms",
            "completion_days",
            "valid_until",
            "submitted_at",
        )
        read_only_fields = fields

    @extend_schema_field(RevisionRequestSerializer(allow_null=True))
    def get_revision_request(self, obj: Proposal) -> dict[str, Any] | None:
        latest = proposals.latest_revision_request_for(obj)
        return None if latest is None else dict(RevisionRequestSerializer(latest).data)

    def get_vendor(self, obj: Proposal) -> dict[str, Any]:
        """Who wrote this, and what a Customer may weigh before choosing them.

        The trust figures are read off completed engagements and Customer ratings at read time —
        never stored, never an input to matching. A vendor with no rated work publishes `null`
        rather than a number nobody gave.
        """
        business = getattr(obj.partner, "business_profile", None)
        trust = vendor_trust.trust_for(obj.partner)
        return {
            "partner_id": obj.partner_id,
            "vendor_type": business.business_type if business is not None else "INDIVIDUAL",
            "is_verified": True,
            "display_name": (
                business.legal_name if business is not None else obj.partner.display_name
            ),
            "rating_average": trust.rating_average,
            "rating_count": trust.rating_count,
            "jobs_completed": trust.jobs_completed,
            "experience_years": trust.experience_years,
            "experience_band": trust.experience_band,
            "active_since": trust.active_since.isoformat(),
        }


class CustomerQuoteListSerializer(serializers.Serializer[dict[str, Any]]):
    quotes = CustomerProposalSerializer(many=True, read_only=True)
    #: How many free non-responsive replacements are left. Read from configuration and **null when
    #: the owner has not set the cap** — the screen must not offer a replacement on a policy that
    #: does not exist yet.
    non_responsive_rejections_remaining = serializers.IntegerField(read_only=True, allow_null=True)
    server_now = serializers.DateTimeField(read_only=True)


class ProposalRejectSerializer(serializers.Serializer[dict[str, Any]]):
    reason = serializers.ChoiceField(choices=Proposal.RejectionReason.choices)
    note = serializers.CharField(required=False, allow_blank=True, max_length=2000, default="")


class ProposalSelectionSerializer(serializers.ModelSerializer[ProposalSelection]):
    """The Customer's persisted choice and the engagement it opened.

    Legacy pending rows may still carry a reconfirmation deadline. New selections are confirmed
    and carry `engagement_id` in the create response.
    """

    engagement_id = serializers.SerializerMethodField()

    class Meta:
        model = ProposalSelection
        fields = (
            "id",
            "requirement",
            "proposal",
            "partner",
            "status",
            "reconfirm_by",
            "decided_at",
            "decline_reason_code",
            "engagement_id",
            "created_at",
        )
        read_only_fields = fields

    def get_engagement_id(self, obj: ProposalSelection) -> str | None:
        engagement = getattr(obj, "engagement", None)
        return str(engagement.id) if engagement is not None else None


class SelectionCreateSerializer(serializers.Serializer[dict[str, Any]]):
    proposal_id = serializers.UUIDField()


class SelectionDeclineSerializer(serializers.Serializer[dict[str, Any]]):
    reason_code = serializers.SlugField(max_length=80)


class StageEvidenceSerializer(serializers.ModelSerializer[StageEvidence]):
    """What the vendor showed, as both parties read it.

    `object_key` is **not** published. It is a storage path, and publishing one turns every
    evidence read into an enumeration surface; a short-lived signed link is issued by the download
    endpoint instead, the same way `vendor_attachments` issues them for a Customer's site photos.
    """

    class Meta:
        model = StageEvidence
        fields = (
            "id",
            "kind",
            "note",
            "content_type",
            "size_bytes",
            "processing_status",
            "failure_reason",
            "created_at",
        )
        read_only_fields = fields


class StageEvidenceUploadRequestSerializer(serializers.Serializer[dict[str, Any]]):
    kind = serializers.ChoiceField(choices=StageEvidence.Kind.choices)
    content_type = serializers.CharField(max_length=120)
    size_bytes = serializers.IntegerField(min_value=1)
    sha256 = serializers.RegexField(r"^[0-9a-f]{64}$")

    def validate_kind(self, value: str) -> str:
        if value == StageEvidence.Kind.NOTE:
            raise serializers.ValidationError("A note carries no file; submit it with the stage.")
        return value


class StageEvidenceUploadGrantSerializer(serializers.Serializer[dict[str, Any]]):
    upload_id = serializers.UUIDField(read_only=True)
    upload_url = serializers.URLField(read_only=True)
    upload_token = serializers.CharField(read_only=True, allow_blank=True)
    expires_at = serializers.DateTimeField(read_only=True)


class StageEvidenceFinalizeSerializer(serializers.Serializer[dict[str, Any]]):
    upload_id = serializers.UUIDField()


class StageEvidenceSubmitSerializer(serializers.Serializer[dict[str, Any]]):
    #: Required. A stage handed over with no account of what was done is a stage nobody can review
    #: and nobody can defend in a dispute.
    note = serializers.CharField(max_length=4000)


class StageCorrectionSerializer(serializers.Serializer[dict[str, Any]]):
    note = serializers.CharField(max_length=2000)


#: Why a Customer disputed a stage. Published on the serializer rather than the column for the
#: reason the decline vocabulary is: the same column is written by system paths too.
STAGE_DISPUTE_REASONS = (
    ("NOT_DONE", "The work was not done"),
    ("PARTIALLY_DONE", "Only part of the work was done"),
    ("POOR_QUALITY", "The work was done badly"),
    ("WRONG_SCOPE", "This is not what was agreed"),
    ("OTHER", "Another reason"),
)

#: What Operations may decide about a disputed stage.
STAGE_DISPUTE_OUTCOMES = (
    ("APPROVE", "Approve the stage as submitted"),
    ("REQUEST_CORRECTION", "Send it back for correction"),
)


class StageDisputeSerializer(serializers.Serializer[dict[str, Any]]):
    reason_code = serializers.ChoiceField(choices=STAGE_DISPUTE_REASONS)
    note = serializers.CharField(max_length=2000, required=False, allow_blank=True, default="")


class StageDisputeDecisionSerializer(serializers.Serializer[dict[str, Any]]):
    outcome = serializers.ChoiceField(choices=STAGE_DISPUTE_OUTCOMES)
    note = serializers.CharField(max_length=2000)


class ProjectCompletionCodeSerializer(serializers.Serializer[dict[str, Any]]):
    """The Customer-only display copy of a project completion challenge."""

    code = serializers.CharField(allow_null=True)
    expires_at = serializers.DateTimeField(allow_null=True)
    can_issue = serializers.BooleanField()
    code_length = serializers.IntegerField()
    server_now = serializers.DateTimeField()


class ProjectCompletionCodeEntrySerializer(serializers.Serializer[dict[str, Any]]):
    code = serializers.CharField(min_length=4, max_length=12, trim_whitespace=True)


def _as_date(value: object) -> date | None:
    if isinstance(value, date):
        return value
    if isinstance(value, str):
        try:
            return date.fromisoformat(value)
        except ValueError:
            return None
    return None


def _stage_schedule(stage: EngagementStage) -> tuple[date | None, int | None]:
    """Read the frozen schedule, with a legacy fallback for pre-contract projects."""

    requested = stage.engagement.requirement.requested_start
    cursor = requested.date() if requested is not None else None
    rows = sorted(stage.engagement.stages.all(), key=lambda row: row.position)

    for row in rows:
        terms = row.original_terms if isinstance(row.original_terms, dict) else {}
        starts_on = _as_date(terms.get("starts_on")) or cursor
        duration_value = terms.get("duration_days")
        duration_days = (
            int(duration_value)
            if isinstance(duration_value, int) and not isinstance(duration_value, bool)
            else None
        )
        deadline = row.scheduled_on

        if starts_on is None and deadline is not None and duration_days is not None:
            starts_on = deadline - timedelta(days=duration_days - 1)
        if duration_days is None and starts_on is not None and deadline is not None:
            derived = (deadline - starts_on).days + 1
            duration_days = derived if derived > 0 else None

        if row.id == stage.id:
            return (
                starts_on if deadline is not None or duration_days is not None else None,
                duration_days,
            )
        if deadline is not None:
            cursor = deadline + timedelta(days=1)
        elif starts_on is not None and duration_days is not None:
            cursor = starts_on + timedelta(days=duration_days)

    return None, None


class ShiftDaySummarySerializer(serializers.Serializer[dict[str, Any]]):
    """One crew day at a glance, for the day chips on both job pages.

    The full shift-day read (`/engagement-stages/{id}/shift-day/`) is still where the day is
    worked; this is the state of every day in one engagement read so a hub can draw "Name crew ·
    Reached · 4 of 5 · Paid" without one request per day. Null on anything that is not a crew day.
    """

    #: How many people are named on the day so far, against the booked headcount.
    crew_named = serializers.IntegerField(read_only=True)
    expected_count = serializers.IntegerField(read_only=True)
    arrived_at = serializers.DateTimeField(read_only=True, allow_null=True)
    #: The supervisor's count. Null until they record the day.
    present_count = serializers.IntegerField(read_only=True, allow_null=True)
    #: `PENDING` | `SUPERVISOR_CONFIRMED` | `CUSTOMER_CONFIRMED` | `DISPUTED`.
    attendance_status = serializers.CharField(read_only=True)
    #: Blank until the day has an amount; then `AWAITING_BOTH` | `SUPERVISOR_CLAIMED` |
    #: `CUSTOMER_CLAIMED` | `SETTLED`.
    settlement_status = serializers.CharField(read_only=True, allow_blank=True)
    settlement_amount_paise = serializers.IntegerField(read_only=True, allow_null=True)
    shortfall_choice = serializers.CharField(read_only=True, allow_blank=True)
    #: Where this day sits against the **server's** calendar day (Asia/Kolkata): `upcoming`,
    #: `today` or `past`. Null on a day with no date. Clients label "Today" from this and never
    #: from the device clock, and show no arrival or head-count buttons on an `upcoming` day.
    day_state = serializers.ChoiceField(
        choices=("upcoming", "today", "past"), read_only=True, allow_null=True
    )


@extend_schema_field(PaymentSummarySerializer(allow_null=True))
class PrivatePaymentSummaryField(PaymentSummaryField):
    """A payment summary on a record both parties read: null unless the reader may see it.

    A view names its reader in `payment_viewer`. Forgetting to hides the summary, so no new
    response can show a Partner the Customer's coupon, V Coins or wallet by accident.
    """

    def _engagement(self, record: Any) -> Engagement:
        return cast(Engagement, record)

    def to_representation(self, record: Any) -> Any:
        viewer = self.context.get("payment_viewer")
        if viewer is None or not (
            viewer.id == self._engagement(record).customer_id
            or self.context.get("viewer_is_operations")
        ):
            return None
        return super().to_representation(record)


class StagePaymentSummaryField(PrivatePaymentSummaryField):
    def __init__(self) -> None:
        super().__init__(load=summaries_of("payment_attempt_id"))

    def _engagement(self, record: Any) -> Engagement:
        return cast(Engagement, record.engagement)

    def _records(self, record: Any) -> Sequence[Any]:
        """Every stage in the response, so a list of agreements reads their payments once."""
        shown = self.root.instance
        rows = shown if isinstance(shown, list | tuple) else [shown]
        return [
            stage
            for row in rows
            for stage in (row.stages.all() if isinstance(row, Engagement) else [record])
        ]


class EngagementStageSerializer(serializers.ModelSerializer[EngagementStage]):
    """One shift-day or one milestone, with its money and its clocks.

    The four money fields are published because they are what the Customer's and the vendor's
    screens are both asking about, and because a client that only ever sees `amount_paise` cannot
    tell a funded stage from an approved one from a paid one.

    Both `*_due_at` fields are nullable and their nulls mean something specific: no review window
    is configured, so this stage will never auto-approve; no payout hold is configured, so its
    payout does not release on a clock. A screen must render nothing there rather than a countdown
    to a deadline nobody set.
    """

    evidence = StageEvidenceSerializer(many=True, read_only=True)
    starts_on = serializers.SerializerMethodField()
    duration_days = serializers.SerializerMethodField()
    funding_breakdown = serializers.SerializerMethodField()
    shift_summary = serializers.SerializerMethodField()
    #: How this stage was paid and what came back. Only the Customer and Operations see it; the
    #: Partner's amounts are the fields above, which no coupon changes.
    payment_summary = StagePaymentSummaryField()

    class Meta:
        model = EngagementStage
        fields = (
            "id",
            "position",
            "label",
            "amount_paise",
            "funding_breakdown",
            "shift_summary",
            #: `WORK` or `MATERIAL_ADVANCE`. Read it before rendering a stage: a material advance
            #: is money spent on goods, not a milestone somebody performs, and it does not refund
            #: like unearned work.
            "kind",
            "starts_on",
            "duration_days",
            "scheduled_on",
            "status",
            "funding_state",
            "funded_paise",
            "approved_amount_paise",
            "released_amount_paise",
            "refunded_amount_paise",
            "correction_note",
            "dispute_reason_code",
            "review_due_at",
            "payout_release_due_at",
            "evidence",
            "funded_at",
            "started_at",
            "evidence_submitted_at",
            "approved_at",
            "released_at",
            "disputed_at",
            "payment_summary",
        )
        read_only_fields = fields

    @extend_schema_field(serializers.DateField(allow_null=True))
    def get_starts_on(self, obj: EngagementStage) -> date | None:
        return _stage_schedule(obj)[0]

    @extend_schema_field(serializers.IntegerField(allow_null=True))
    def get_duration_days(self, obj: EngagementStage) -> int | None:
        return _stage_schedule(obj)[1]

    @extend_schema_field(ShiftDaySummarySerializer(allow_null=True))
    def get_shift_summary(self, obj: EngagementStage) -> dict[str, Any] | None:
        engagement = obj.engagement
        if (
            engagement.commercial_mode != Engagement.CommercialMode.LEAD_ONLY
            or obj.kind != EngagementStage.Kind.WORK
        ):
            return None
        attendance = ShiftAttendance.objects.filter(stage=obj).first()
        settlement = DaySettlement.objects.filter(stage=obj).first()
        terms = engagement.terms_snapshot if isinstance(engagement.terms_snapshot, dict) else {}
        expected = (
            attendance.expected_count
            if attendance is not None
            else int(terms.get("headcount") or 0)
        )
        return {
            "crew_named": StageCrewAssignment.objects.filter(
                stage=obj, status=StageCrewAssignment.Status.ASSIGNED
            ).count(),
            "expected_count": expected,
            "arrived_at": attendance.arrival_confirmed_at if attendance is not None else None,
            "present_count": attendance.present_count if attendance is not None else None,
            "attendance_status": (
                attendance.status if attendance is not None else ShiftAttendance.Status.PENDING
            ),
            "settlement_status": settlement.status if settlement is not None else "",
            "settlement_amount_paise": (
                settlement.amount_paise if settlement is not None else None
            ),
            "shortfall_choice": settlement.shortfall_choice if settlement is not None else "",
            "day_state": shift_day_state(obj),
        }

    @extend_schema_field(serializers.JSONField())
    def get_funding_breakdown(self, obj: EngagementStage) -> dict[str, int]:
        terms = obj.original_terms if isinstance(obj.original_terms, dict) else {}
        return {
            "partner_service_amount_paise": int(
                terms.get("partner_service_amount_paise") or obj.amount_paise
            ),
            "tax_paise": int(terms.get("tax_paise") or 0),
            "platform_fee_paise": int(terms.get("platform_fee_paise") or 0),
            "platform_fee_tax_paise": int(terms.get("platform_fee_tax_paise") or 0),
            "total_due_paise": obj.amount_paise,
        }


class AccessReceiptSerializer(serializers.Serializer[dict[str, Any]]):
    """The durable reference for the access fee Vsolve actually collected (`M2-BE-415`).

    Not an invoice. `TaxDocument.order` is not nullable and an access fee has no `Order`, so making
    it nullable to fit one would weaken the invariant every M1 invoice depends on; the number comes
    from the same `commerce.DocumentSequence` under an `M2A-` series, which is gapless and is the
    one numbering authority. GST treatment of the unlock and the visit-plan fee is blocking owner
    decision 5, so this is a receipt reference and says so.

    `number` is formatted server-side in the `series-sequence` shape
    `commerce.TaxDocumentSerializer.get_number` already publishes, because the string a Customer
    quotes to support should not be assembled differently by each app that renders it.
    """

    kind = serializers.CharField(read_only=True)
    number = serializers.CharField(read_only=True)
    series = serializers.CharField(read_only=True)
    sequence = serializers.IntegerField(read_only=True)
    amount_paise = serializers.IntegerField(read_only=True)
    #: How `amount_paise`, the price before any coupon, was paid and what came back. Only the
    #: Customer sees it, on the single booking read; null everywhere else, the Partner included.
    payment_summary = PaymentSummarySerializer(read_only=True, allow_null=True)
    #: When the money was **verified**, not when the Customer pressed pay — the two differ by
    #: however long the provider callback took, and a receipt dated before the payment cleared is
    #: a receipt for something that had not happened yet. Null on a row that predates the stamp.
    paid_at = serializers.DateTimeField(read_only=True, allow_null=True)


class CrewTermsSerializer(serializers.Serializer[dict[str, Any]]):
    """The frozen rate-card terms behind a crew booking, as both sides need to read them.

    Every figure is the one snapshotted at booking (`terms_snapshot`), never the live card. The
    Customer's all-in total and the lead's receipt are both here because the two apps show
    different halves: the Customer sees what they pay the crew and the fee they paid Vsolve; the
    lead sees what they receive per day and never the fee.
    """

    headcount = serializers.IntegerField(read_only=True)
    days = serializers.IntegerField(read_only=True)
    #: Wage plus supervision margin for one worker for one day — what one head costs at day end.
    per_worker_day_paise = serializers.IntegerField(read_only=True)
    #: The whole crew's receipt for one day (`per_worker_day x headcount`).
    lead_day_receipt_paise = serializers.IntegerField(read_only=True)
    #: The whole job's receipt to the lead, paid directly and daily.
    lead_receipt_paise = serializers.IntegerField(read_only=True)
    #: What Vsolve charged the Customer online. Owed to nobody at day end.
    booking_fee_paise = serializers.IntegerField(read_only=True)
    total_customer_paise = serializers.IntegerField(read_only=True)
    standard_day_hours = serializers.IntegerField(read_only=True, allow_null=True)
    overtime_hourly_paise = serializers.IntegerField(read_only=True, allow_null=True)
    add_on_rates = serializers.DictField(child=serializers.IntegerField(), read_only=True)
    inclusions = serializers.ListField(child=serializers.CharField(), read_only=True)


class EngagementContactSerializer(serializers.Serializer[dict[str, Any]]):
    """A name and a phone number, disclosed only once `contact_released_at` is stamped."""

    name = serializers.CharField(read_only=True)
    phone = serializers.CharField(read_only=True)


class EngagementSiteAddressSerializer(serializers.Serializer[dict[str, Any]]):
    """Where the work is. Same shape as the visit-side disclosure: the pin only inside a route."""

    line1 = serializers.CharField(read_only=True)
    line2 = serializers.CharField(read_only=True, allow_blank=True)
    landmark = serializers.CharField(read_only=True, allow_blank=True)
    locality = serializers.CharField(read_only=True)
    city = serializers.CharField(read_only=True)
    state = serializers.CharField(read_only=True)
    postal_code = serializers.CharField(read_only=True)
    directions_url = serializers.CharField(
        read_only=True,
        help_text="Google Maps route to the Customer's pin. Empty if the address has none.",
    )


def _by_engagement(rows: Sequence[Engagement]) -> dict[uuid.UUID, PaymentSummary]:
    paid = payment_summaries(requirement_payment_ids([row.requirement_id for row in rows]))
    return {row.id: paid[row.requirement_id] for row in rows}


class EngagementSerializer(serializers.ModelSerializer[Engagement]):
    """The agreement, frozen at reconfirmation.

    `commercial_mode` is the field the UI must read before it promises anything. `LEAD_ONLY` means
    the Customer pays the vendor directly and Vsolve's protection is matching and replacement;
    calling that a protected booking is the promise this platform cannot keep.

    The six money columns are the running total `M2-BE-504` reconciles: `staged_total_paise` always
    equals `total_paise + amendment_delta_paise`, by database constraint, so a client can show
    "agreed, then changed by, now" without doing arithmetic the server has not already checked.
    """

    stages = EngagementStageSerializer(many=True, read_only=True)
    #: The access fee this agreement came out of — the A3 unlock or the A5 visit plan — with its
    #: durable receipt number. `M2-FE-418` asks the agreement screen for a receipt and there was
    #: nothing to link to: `Engagement` published no order id and no document id, so the screen
    #: could only say where the record lives. Null when the fee was never charged, which is real:
    #: a plan whose whole price was covered by a reclassification credit takes no payment.
    access_receipt = serializers.SerializerMethodField()
    server_now = serializers.SerializerMethodField()
    #: The catalogue's own name for what was agreed — "Full home rewiring" — so neither app has
    #: to title the agreement "Project". Read through the requirement, which is the one record
    #: an engagement always has behind it.
    service_name = serializers.CharField(source="requirement.variant.service.name", read_only=True)
    service_slug = serializers.SlugField(source="requirement.variant.service.slug", read_only=True)
    #: Null unless the agreement came out of a rate-card booking.
    crew_terms = serializers.SerializerMethodField()
    #: All three are null until `contact_released_at` is stamped. On A3 that is the moment the
    #: booking fee verifies — "A3 is a connection" — and before this field existed a confirmed
    #: lead had no endpoint that told them where to go.
    site_address = serializers.SerializerMethodField()
    customer_contact = serializers.SerializerMethodField()
    partner_contact = serializers.SerializerMethodField()
    #: How many digits the project completion code has (`JOB_CODE_LENGTH`), so the vendor's
    #: entry draws exactly that many boxes and never guesses.
    completion_code_length = serializers.SerializerMethodField()
    #: Everything the Customer paid for this request: the access fee, stages and additional work.
    #: Null for the Partner.
    payment_summary = PrivatePaymentSummaryField(load=_by_engagement)

    class Meta:
        model = Engagement
        fields = (
            "id",
            "requirement",
            "service_name",
            "service_slug",
            "crew_terms",
            "site_address",
            "customer_contact",
            "partner_contact",
            "proposal",
            "partner",
            "archetype",
            "commercial_mode",
            "status",
            "total_paise",
            "tax_paise",
            "tax_basis",
            "commission_paise",
            "commission_treatment",
            "staged_total_paise",
            "amendment_delta_paise",
            "funded_total_paise",
            "approved_total_paise",
            "released_total_paise",
            "refunded_total_paise",
            "contact_released_at",
            "work_may_start_at",
            "disputed_at",
            "completed_at",
            "access_receipt",
            "completion_code_length",
            "server_now",
            "stages",
            "payment_summary",
            "created_at",
        )
        read_only_fields = fields

    def get_completion_code_length(self, _obj: Engagement) -> int:
        return int(settings.JOB_CODE_LENGTH)

    @extend_schema_field(AccessReceiptSerializer(allow_null=True))
    def get_access_receipt(self, obj: Engagement) -> dict[str, Any] | None:
        receipt = access_receipt_for(obj)
        if receipt is None:
            return None
        # Hidden unless the view names who is reading, so no new caller can show it by accident.
        viewer = self.context.get("payment_viewer")
        attempt_id = (
            receipt_payment_shown_to(viewer, obj.requirement_id, receipt) if viewer else None
        )
        return {
            **receipt,
            "payment_summary": (
                PaymentSummarySerializer(payment_summary(attempt_id)).data
                if attempt_id is not None
                else None
            ),
        }

    @extend_schema_field(CrewTermsSerializer(allow_null=True))
    def get_crew_terms(self, obj: Engagement) -> dict[str, Any] | None:
        terms = obj.terms_snapshot if isinstance(obj.terms_snapshot, dict) else {}
        if terms.get("source") != "rate_card":
            return None
        per_worker = int(terms.get("worker_day_wage_paise") or 0) + int(
            terms.get("supervision_margin_paise") or 0
        )
        add_ons = terms.get("add_on_rates")
        inclusions = terms.get("inclusions")
        return {
            "headcount": int(terms.get("headcount") or 0),
            "days": int(terms.get("days") or 0),
            "per_worker_day_paise": per_worker,
            "lead_day_receipt_paise": int(terms.get("lead_day_receipt_paise") or 0),
            "lead_receipt_paise": int(terms.get("lead_receipt_paise") or 0),
            "booking_fee_paise": int(terms.get("booking_fee_paise") or 0),
            "total_customer_paise": int(terms.get("total_customer_paise") or 0),
            "standard_day_hours": terms.get("standard_day_hours"),
            "overtime_hourly_paise": terms.get("overtime_hourly_paise"),
            "add_on_rates": add_ons if isinstance(add_ons, dict) else {},
            "inclusions": [str(line) for line in inclusions]
            if isinstance(inclusions, list)
            else [],
        }

    @extend_schema_field(EngagementSiteAddressSerializer(allow_null=True))
    def get_site_address(self, obj: Engagement) -> dict[str, str] | None:
        if obj.contact_released_at is None:
            return None
        address = obj.requirement.address
        if address is None:
            return None
        return {
            "line1": address.line1,
            "line2": address.line2,
            "landmark": address.landmark,
            "locality": address.locality,
            "city": address.city,
            "state": address.state,
            "postal_code": address.postal_code,
            "directions_url": directions_url(address.latitude, address.longitude),
        }

    @extend_schema_field(EngagementContactSerializer(allow_null=True))
    def get_customer_contact(self, obj: Engagement) -> dict[str, str] | None:
        if obj.contact_released_at is None:
            return None
        return {
            "name": obj.customer.full_name or "Customer",
            "phone": obj.customer.phone_number,
        }

    @extend_schema_field(EngagementContactSerializer(allow_null=True))
    def get_partner_contact(self, obj: Engagement) -> dict[str, str] | None:
        if obj.contact_released_at is None:
            return None
        return {
            "name": obj.partner.display_name or "Your professional",
            "phone": obj.partner.user.phone_number,
        }

    @extend_schema_field(serializers.DateTimeField())
    def get_server_now(self, _obj: Engagement) -> Any:
        return timezone.now()


class EngagementPageSerializer(serializers.Serializer[dict[str, Any]]):
    next = serializers.CharField(read_only=True, allow_null=True)
    previous = serializers.CharField(read_only=True, allow_null=True)
    results = EngagementSerializer(many=True, read_only=True)


class EngagementEventSerializer(serializers.ModelSerializer[EngagementEvent]):
    """One line of the agreement's history.

    `actor_is_system` rather than an actor id: who a Customer or a vendor was is not the other
    party's business, but *whether a person or a clock* moved something is exactly what a timeline
    has to say — "approved by you" and "approved because the review window closed" are different
    sentences.
    """

    actor_is_system = serializers.SerializerMethodField()

    class Meta:
        model = EngagementEvent
        fields = (
            "id",
            "stage",
            "from_status",
            "to_status",
            "reason_code",
            "reason",
            "actor_is_system",
            "occurred_at",
        )
        read_only_fields = fields

    def get_actor_is_system(self, obj: EngagementEvent) -> bool:
        return obj.actor_id is None


class EngagementEventListSerializer(serializers.Serializer[dict[str, Any]]):
    events = EngagementEventSerializer(many=True, read_only=True)
    server_now = serializers.DateTimeField(read_only=True)


class AmendmentLineSerializer(serializers.Serializer[dict[str, Any]]):
    """One line of a change request, priced.

    `amount_paise` is signed on the wire even though the stored column is not: the M1
    `ScopeAmendmentLine` was built for additions only, so it holds an absolute value and the sign
    lives in the line's snapshot. Publishing the signed number is what lets one screen render both
    an addition and a reduction without knowing which table the sign came from.
    """

    position = serializers.IntegerField(read_only=True)
    kind = serializers.CharField(read_only=True)
    #: The line's own description. Named `title` rather than `label` for the reason
    #: `ProposalStageSerializer.title` is: `label` is an attribute of every DRF `Field`, and a
    #: serializer field of that name shadows it.
    title = serializers.CharField(read_only=True)
    quantity = serializers.IntegerField(read_only=True)
    amount_paise = serializers.IntegerField(read_only=True)


class EngagementAmendmentSerializer(serializers.Serializer[dict[str, Any]]):
    """A change request, as both parties read it.

    Flattened across `EngagementAmendment` and the M1 `ScopeAmendment` deliberately. The split is
    a storage fact — one amendment engine, two aggregates — and pushing it onto the wire would ask
    every client to know which half of the row holds the status.
    """

    id = serializers.UUIDField(read_only=True)
    engagement_id = serializers.UUIDField(read_only=True)
    stage_id = serializers.UUIDField(read_only=True, allow_null=True)
    kind = serializers.CharField(read_only=True)
    status = serializers.CharField(read_only=True)
    reason = serializers.CharField(read_only=True)
    #: Signed. Positive is extra work the Customer pays for; negative is scope taken out.
    delta_paise = serializers.IntegerField(read_only=True)
    #: The agreed total with this change in it: as it became, or as it would become if accepted.
    total_after_paise = serializers.IntegerField(read_only=True)
    lines = AmendmentLineSerializer(many=True, read_only=True)
    expires_at = serializers.DateTimeField(read_only=True)
    responded_at = serializers.DateTimeField(read_only=True, allow_null=True)
    applied_at = serializers.DateTimeField(read_only=True, allow_null=True)
    created_at = serializers.DateTimeField(read_only=True)
    server_now = serializers.DateTimeField(read_only=True)


class EngagementAmendmentListSerializer(serializers.Serializer[dict[str, Any]]):
    amendments = EngagementAmendmentSerializer(many=True, read_only=True)
    server_now = serializers.DateTimeField(read_only=True)


class AmendmentLineInputSerializer(serializers.Serializer[dict[str, Any]]):
    title = serializers.CharField(max_length=240)
    quantity = serializers.IntegerField(min_value=1, max_value=999)
    #: A5 change orders only, and signed. Ignored on an A3 time extension, where the server prices
    #: from the rate frozen on the engagement — a vendor who could restate that rate could
    #: re-price a job the Customer has already committed to.
    amount_paise = serializers.IntegerField(required=False, allow_null=True, default=None)


class EngagementAmendmentCreateSerializer(serializers.Serializer[dict[str, Any]]):
    kind = serializers.ChoiceField(choices=EngagementAmendment.Kind.choices)
    reason = serializers.CharField(max_length=240)
    stage_id = serializers.UUIDField(required=False, allow_null=True, default=None)
    lines = AmendmentLineInputSerializer(many=True)

    def validate_lines(self, value: list[dict[str, Any]]) -> list[dict[str, Any]]:
        if not value:
            raise serializers.ValidationError("A change request needs at least one line.")
        return value


class EngagementAmendmentDecisionSerializer(serializers.Serializer[dict[str, Any]]):
    """What an acceptance returned.

    `checkout` is present only when the amendment needs a verified payment before it changes
    anything — a managed (A5) engagement taking on extra work. `null` means it is already
    authorized and applied: an A3 extension, or a reduction that refunded rather than charged.
    """

    amendment = EngagementAmendmentSerializer(read_only=True)
    checkout = AccessCheckoutSerializer(read_only=True, allow_null=True)
