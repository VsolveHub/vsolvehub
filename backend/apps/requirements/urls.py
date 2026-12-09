"""M2 routes: Customer requirements, Partner enquiries and proposals.

Mounted under `/api/v1/` by `config.urls`. Customer paths sit at `requirements/**` and Partner paths
under `partner/**`, matching the split `apps.partners.urls` already established — the prefix is what
tells a reader which role a route belongs to before they open the view.
"""

from django.urls import path

from apps.requirements import ops_money
from apps.requirements.views import (
    CancellationDecisionView,
    CaseAppealView,
    CaseEvidenceView,
    CustomerRequirementVisitSlotDropView,
    CustomerRequirementVisitSlotReplaceView,
    CustomerRequirementVisitSlotView,
    EngagementAmendmentCollectionView,
    EngagementAmendmentDecisionView,
    EngagementAmendmentDeclineView,
    EngagementCaseListView,
    EngagementCashDemandView,
    EngagementCollectionView,
    EngagementCompletionView,
    EngagementDetailView,
    EngagementEventListView,
    EngagementHandoverAcceptanceView,
    EngagementHandoverView,
    EngagementProjectTransferView,
    EngagementProjectView,
    EngagementReceiptDownloadView,
    EngagementSafetyIncidentView,
    EngagementStageApprovalView,
    EngagementStageArrivalView,
    EngagementStageAttendanceResponseView,
    EngagementStageAttendanceView,
    EngagementStageCorrectionView,
    EngagementStageCrewView,
    EngagementStageDelayClaimView,
    EngagementStageDetailView,
    EngagementStageDisputeDecisionView,
    EngagementStageDisputeView,
    EngagementStageEvidenceUploadView,
    EngagementStageEvidenceView,
    EngagementStageExtraView,
    EngagementStageFundingView,
    EngagementStageSettlementView,
    EngagementStageShiftView,
    EngagementStageStartView,
    EngagementStageSubmitView,
    EngagementTerminationView,
    EngagementWarrantyClaimView,
    OperationsAssistedClarificationView,
    OperationsAssistedProposalView,
    OperationsChargebackView,
    OperationsCommercialPolicyActivateView,
    OperationsCommercialPolicyListView,
    OperationsCrewDocumentDecisionView,
    OperationsCrewDocumentListView,
    OperationsCrewGenderCorrectionView,
    OperationsCrewVerificationQueueView,
    OperationsCrewVerificationView,
    OperationsCustomWorkItemReviewQueueView,
    OperationsCustomWorkItemReviewResolveView,
    OperationsDeadlineView,
    OperationsDeclineAlarmView,
    OperationsEngagementProjectView,
    OperationsQueueView,
    OperationsQuoteGuardrailPolicyActivateView,
    OperationsQuoteGuardrailPolicyView,
    OperationsRateCardView,
    OperationsReclassificationView,
    OperationsReconciliationView,
    OperationsRefundReviewView,
    OperationsRematchView,
    OperationsRequestTimelineView,
    OperationsSafetyIncidentDecisionView,
    OperationsTaxCategoryListView,
    OperationsTouchMetricView,
    OperationsTouchRollupView,
    OperationsWorkItemCollectionView,
    OperationsWorkItemDetailView,
    OperationsWorkItemRateView,
    PartnerCrewOfferAcceptView,
    PartnerCrewOfferDeclineView,
    PartnerCrewOfferListView,
    PartnerDayRateListView,
    PartnerDemandPreviewView,
    PartnerEnquiryAcceptView,
    PartnerEnquiryCollectionView,
    PartnerEnquiryDeclineView,
    PartnerEnquiryDetailView,
    PartnerEnquiryQuestionView,
    PartnerEnquirySiteVisitView,
    PartnerPriceBookItemView,
    PartnerPriceBookView,
    PartnerProjectCompletionView,
    PartnerProposalCollectionView,
    PartnerProposalDetailView,
    PartnerProposalDiscountApplyView,
    PartnerProposalDiscountPreviewView,
    PartnerProposalPreviewView,
    PartnerProposalRevisionDeclineView,
    PartnerProposalWithdrawView,
    PartnerQuestionAnswerView,
    PartnerWorkspaceListView,
    ProjectCompletionCodeView,
    ProjectDelayClaimDecisionView,
    ProjectTransferDecisionView,
    RequirementBookingFeeCancelView,
    RequirementBookingFeeCheckoutView,
    RequirementCancellationView,
    RequirementCollectionView,
    RequirementCrewArrivalView,
    RequirementCrewNoShowView,
    RequirementDetailView,
    RequirementDuplicateCheckView,
    RequirementQuestionAnswerView,
    RequirementQuestionListView,
    RequirementQuoteListView,
    RequirementQuoteQuestionView,
    RequirementQuoteRejectView,
    RequirementQuoteRevalidateView,
    RequirementQuoteRevisionRequestView,
    RequirementQuoteShoppingListPdfView,
    RequirementRateCardBookView,
    RequirementRateCardCancelView,
    RequirementRateCardQuotesView,
    RequirementRateCardRetryView,
    RequirementRateCardView,
    RequirementSelectionView,
    RequirementSubmitView,
    RequirementTeaserListView,
    RequirementTimelineView,
    RequirementUnlockView,
    RequirementVendorCardListView,
    RequirementVisitPlanCheckoutView,
    RequirementVisitPlanView,
    SelectionDeclineView,
    SelectionReconfirmView,
    SiteVisitArrivalCodeView,
    SiteVisitArrivalWithCodeView,
    SiteVisitCompleteView,
    SiteVisitNoShowView,
    SiteVisitScheduleView,
)
from apps.requirements.views.operations_overview import OperationsRequestCollectionView

urlpatterns = [
    # Customer
    path("requirements/", RequirementCollectionView.as_view(), name="m2-requirement-list"),
    path(
        "requirements/duplicate-check/",
        RequirementDuplicateCheckView.as_view(),
        name="m2-requirement-duplicate-check",
    ),
    path(
        "requirements/<uuid:requirement_id>/",
        RequirementDetailView.as_view(),
        name="m2-requirement-detail",
    ),
    path(
        "requirements/<uuid:requirement_id>/submit/",
        RequirementSubmitView.as_view(),
        name="m2-requirement-submit",
    ),
    path(
        "requirements/<uuid:requirement_id>/timeline/",
        RequirementTimelineView.as_view(),
        name="m2-requirement-timeline",
    ),
    path(
        "requirements/<uuid:requirement_id>/quotes/teasers/",
        RequirementTeaserListView.as_view(),
        name="m2-requirement-quote-teasers",
    ),
    path(
        "requirements/questions/<uuid:question_id>/answer/",
        RequirementQuestionAnswerView.as_view(),
        name="m2-requirement-question-answer",
    ),
    # The A5 responding pool, on the disclosure ladder. Sits beside `visit-plan/` rather than under
    # it because a card exists from the first vendor response, which is before any plan is charged.
    path(
        "requirements/<uuid:requirement_id>/vendor-cards/",
        RequirementVendorCardListView.as_view(),
        name="m2-requirement-vendor-cards",
    ),
    # Wave C2 — the two front doors. `unlock/` is A3-only and `visit-plan/` is A5-only; each
    # refuses on the other archetype rather than quietly doing nothing, so a client that mounted
    # the wrong one finds out immediately.
    path(
        "requirements/<uuid:requirement_id>/unlock/",
        RequirementUnlockView.as_view(),
        name="m2-requirement-unlock",
    ),
    path(
        "requirements/<uuid:requirement_id>/visit-plan/",
        RequirementVisitPlanView.as_view(),
        name="m2-requirement-visit-plan",
    ),
    path(
        "requirements/<uuid:requirement_id>/visit-plan/checkout/",
        RequirementVisitPlanCheckoutView.as_view(),
        name="m2-requirement-visit-plan-checkout",
    ),
    path(
        "requirements/<uuid:requirement_id>/visit-slots/",
        CustomerRequirementVisitSlotView.as_view(),
        name="m2-customer-visit-slots",
    ),
    path(
        "requirements/<uuid:requirement_id>/visit-slots/<uuid:share_id>/replace/",
        CustomerRequirementVisitSlotReplaceView.as_view(),
        name="m2-customer-visit-slot-replace",
    ),
    path(
        "requirements/<uuid:requirement_id>/visit-slots/<uuid:share_id>/drop/",
        CustomerRequirementVisitSlotDropView.as_view(),
        name="m2-customer-visit-slot-drop",
    ),
    path(
        "requirements/<uuid:requirement_id>/quotes/",
        RequirementQuoteListView.as_view(),
        name="m2-requirement-quotes",
    ),
    # The Customer's half of clarification. Nested under the quote because a question is addressed
    # to the vendor who wrote that quote — a question aimed at the pool is a broadcast nobody owns.
    path(
        "requirements/<uuid:requirement_id>/quotes/<uuid:proposal_id>/questions/",
        RequirementQuoteQuestionView.as_view(),
        name="m2-requirement-quote-question",
    ),
    path(
        "requirements/<uuid:requirement_id>/quotes/<uuid:proposal_id>/reject/",
        RequirementQuoteRejectView.as_view(),
        name="m2-requirement-quote-reject",
    ),
    path(
        "requirements/<uuid:requirement_id>/quotes/<uuid:proposal_id>/revalidate/",
        RequirementQuoteRevalidateView.as_view(),
        name="m2-requirement-quote-revalidate",
    ),
    path(
        "requirements/<uuid:requirement_id>/quotes/<uuid:proposal_id>/shopping-list/download/",
        RequirementQuoteShoppingListPdfView.as_view(),
        name="m2-quote-shopping-list-pdf",
    ),
    path(
        "requirements/<uuid:requirement_id>/quotes/<uuid:proposal_id>/revision-request/",
        RequirementQuoteRevisionRequestView.as_view(),
        name="m2-requirement-quote-revision-request",
    ),
    path(
        "requirements/<uuid:requirement_id>/questions/",
        RequirementQuestionListView.as_view(),
        name="m2-requirement-questions",
    ),
    path(
        "requirements/<uuid:requirement_id>/selection/",
        RequirementSelectionView.as_view(),
        name="m2-requirement-selection",
    ),
    # Selection and engagement: the vendor's half, and a read either party may make.
    path(
        "selections/<uuid:selection_id>/reconfirm/",
        SelectionReconfirmView.as_view(),
        name="m2-selection-reconfirm",
    ),
    path(
        "selections/<uuid:selection_id>/decline/",
        SelectionDeclineView.as_view(),
        name="m2-selection-decline",
    ),
    path("engagements/", EngagementCollectionView.as_view(), name="m2-engagement-list"),
    path(
        "engagements/<uuid:engagement_id>/receipt/download/",
        EngagementReceiptDownloadView.as_view(),
        name="m2-engagement-receipt-download",
    ),
    path(
        "engagements/<uuid:engagement_id>/",
        EngagementDetailView.as_view(),
        name="m2-engagement-detail",
    ),
    path(
        "engagements/<uuid:engagement_id>/events/",
        EngagementEventListView.as_view(),
        name="m2-engagement-events",
    ),
    path(
        "engagements/<uuid:engagement_id>/completion/",
        EngagementCompletionView.as_view(),
        name="m2-engagement-completion",
    ),
    path(
        "engagements/<uuid:engagement_id>/completion-code/",
        ProjectCompletionCodeView.as_view(),
        name="m2-project-completion-code",
    ),
    path(
        "partner/engagements/<uuid:engagement_id>/completion/",
        PartnerProjectCompletionView.as_view(),
        name="m2-partner-project-completion",
    ),
    # Wave C3 — scope amendments. `POST` on the collection proposes (vendor); the decision routes
    # belong to the Customer. Both go through the M1 amendment engine.
    path(
        "engagements/<uuid:engagement_id>/amendments/",
        EngagementAmendmentCollectionView.as_view(),
        name="m2-engagement-amendments",
    ),
    path(
        "engagement-amendments/<uuid:engagement_amendment_id>/accept/",
        EngagementAmendmentDecisionView.as_view(),
        name="m2-engagement-amendment-accept",
    ),
    path(
        "engagement-amendments/<uuid:engagement_amendment_id>/decline/",
        EngagementAmendmentDeclineView.as_view(),
        name="m2-engagement-amendment-decline",
    ),
    # Wave C3 — the stage spine. One set of routes for both archetypes: a shift-day and a
    # milestone take the same commands, and the archetype only changes what they refuse.
    path(
        "engagement-stages/<uuid:stage_id>/",
        EngagementStageDetailView.as_view(),
        name="m2-engagement-stage-detail",
    ),
    path(
        "engagement-stages/<uuid:stage_id>/funding/",
        EngagementStageFundingView.as_view(),
        name="m2-engagement-stage-funding",
    ),
    path(
        "engagement-stages/<uuid:stage_id>/start/",
        EngagementStageStartView.as_view(),
        name="m2-engagement-stage-start",
    ),
    path(
        "engagement-stages/<uuid:stage_id>/evidence/uploads/",
        EngagementStageEvidenceUploadView.as_view(),
        name="m2-engagement-stage-evidence-upload",
    ),
    path(
        "engagement-stages/<uuid:stage_id>/evidence/",
        EngagementStageEvidenceView.as_view(),
        name="m2-engagement-stage-evidence",
    ),
    path(
        "engagement-stages/<uuid:stage_id>/submit/",
        EngagementStageSubmitView.as_view(),
        name="m2-engagement-stage-submit",
    ),
    path(
        "engagement-stages/<uuid:stage_id>/approve/",
        EngagementStageApprovalView.as_view(),
        name="m2-engagement-stage-approve",
    ),
    path(
        "engagement-stages/<uuid:stage_id>/correction/",
        EngagementStageCorrectionView.as_view(),
        name="m2-engagement-stage-correction",
    ),
    path(
        "engagement-stages/<uuid:stage_id>/dispute/",
        EngagementStageDisputeView.as_view(),
        name="m2-engagement-stage-dispute",
    ),
    path(
        "engagement-stages/<uuid:stage_id>/dispute/decision/",
        EngagementStageDisputeDecisionView.as_view(),
        name="m2-engagement-stage-dispute-decision",
    ),
    # Site visits: both parties, so neither prefix fits.
    path(
        "site-visits/<uuid:site_visit_id>/schedule/",
        SiteVisitScheduleView.as_view(),
        name="m2-site-visit-schedule",
    ),
    path(
        "site-visits/<uuid:site_visit_id>/complete/",
        SiteVisitCompleteView.as_view(),
        name="m2-site-visit-complete",
    ),
    path(
        "site-visits/<uuid:site_visit_id>/arrival-code/",
        SiteVisitArrivalCodeView.as_view(),
        name="site-visit-arrival-code",
    ),
    path(
        "partner/site-visits/<uuid:site_visit_id>/arrival/",
        SiteVisitArrivalWithCodeView.as_view(),
        name="site-visit-arrival-with-code",
    ),
    path(
        "site-visits/<uuid:site_visit_id>/no-show/",
        SiteVisitNoShowView.as_view(),
        name="m2-site-visit-no-show",
    ),
    # Partner
    path(
        "partner/workspaces/",
        PartnerWorkspaceListView.as_view(),
        name="m2-partner-workspaces",
    ),
    path(
        "partner/demand-preview/",
        PartnerDemandPreviewView.as_view(),
        name="m2-partner-demand-preview",
    ),
    path(
        "partner/enquiries/",
        PartnerEnquiryCollectionView.as_view(),
        name="m2-partner-enquiry-list",
    ),
    path(
        "partner/enquiries/<uuid:invitation_id>/",
        PartnerEnquiryDetailView.as_view(),
        name="m2-partner-enquiry-detail",
    ),
    path(
        "partner/enquiries/<uuid:invitation_id>/accept/",
        PartnerEnquiryAcceptView.as_view(),
        name="m2-partner-enquiry-accept",
    ),
    path(
        "partner/enquiries/<uuid:invitation_id>/decline/",
        PartnerEnquiryDeclineView.as_view(),
        name="m2-partner-enquiry-decline",
    ),
    path(
        "partner/enquiries/<uuid:invitation_id>/questions/",
        PartnerEnquiryQuestionView.as_view(),
        name="m2-partner-enquiry-question",
    ),
    path(
        "partner/enquiries/<uuid:invitation_id>/site-visits/",
        PartnerEnquirySiteVisitView.as_view(),
        name="m2-partner-enquiry-site-visit",
    ),
    # The A5 slot picker, read and write on one path. `GET` draws the grid the browser renders;
    # `POST` redeems a signed slot id from it. Publishing the write alone would have left the
    # picker with nothing to draw — the browser must never compute availability.
    path(
        "partner/questions/<uuid:question_id>/answer/",
        PartnerQuestionAnswerView.as_view(),
        name="m2-partner-question-answer",
    ),
    path("proposals/", PartnerProposalCollectionView.as_view(), name="m2-proposal-create"),
    path(
        "proposals/preview/",
        PartnerProposalPreviewView.as_view(),
        name="m2-proposal-preview",
    ),
    path(
        "proposals/<uuid:proposal_id>/",
        PartnerProposalDetailView.as_view(),
        name="m2-proposal-detail",
    ),
    path(
        "proposals/<uuid:proposal_id>/revision-requests/<uuid:request_id>/decline/",
        PartnerProposalRevisionDeclineView.as_view(),
        name="m2-proposal-revision-decline",
    ),
    path(
        "proposals/<uuid:proposal_id>/revision-requests/<uuid:request_id>/discount/preview/",
        PartnerProposalDiscountPreviewView.as_view(),
        name="m2-proposal-overall-discount-preview",
    ),
    path(
        "proposals/<uuid:proposal_id>/revision-requests/<uuid:request_id>/discount/apply/",
        PartnerProposalDiscountApplyView.as_view(),
        name="m2-proposal-overall-discount-apply",
    ),
    path(
        "proposals/<uuid:proposal_id>/withdraw/",
        PartnerProposalWithdrawView.as_view(),
        name="m2-proposal-withdraw",
    ),
    # Wave C2R — the A3 rate-card front door (revision 4, ADR-0009). `rate-card/` is the read the
    # booking screen draws *and* the tracker afterwards; the C2 `unlock/` path above is untouched
    # and is now the thin-supply fallback rather than the product.
    path(
        "requirements/<uuid:requirement_id>/rate-card/",
        RequirementRateCardView.as_view(),
        name="m2-requirement-rate-card",
    ),
    path(
        "requirements/<uuid:requirement_id>/rate-card/book/",
        RequirementRateCardBookView.as_view(),
        name="m2-requirement-rate-card-book",
    ),
    # The three ways out of `EXHAUSTED`. Separate paths rather than one action parameter, because
    # "cancel my request" and "keep looking" must not be one typo apart.
    path(
        "requirements/<uuid:requirement_id>/rate-card/retry/",
        RequirementRateCardRetryView.as_view(),
        name="m2-requirement-rate-card-retry",
    ),
    path(
        "requirements/<uuid:requirement_id>/rate-card/quotes/",
        RequirementRateCardQuotesView.as_view(),
        name="m2-requirement-rate-card-quotes",
    ),
    path(
        "requirements/<uuid:requirement_id>/rate-card/cancel/",
        RequirementRateCardCancelView.as_view(),
        name="m2-requirement-rate-card-cancel",
    ),
    path(
        "requirements/<uuid:requirement_id>/booking-fee/checkout/",
        RequirementBookingFeeCheckoutView.as_view(),
        name="m2-requirement-booking-fee-checkout",
    ),
    path(
        "requirements/<uuid:requirement_id>/booking-fee/cancel/",
        RequirementBookingFeeCancelView.as_view(),
        name="m2-requirement-booking-fee-cancel",
    ),
    # Day one. Both resolve by participation — either party was at the site and either can say
    # what happened — and both are money-moving, which is why `party` on the no-show is a required
    # choice rather than a default.
    path(
        "requirements/<uuid:requirement_id>/crew/arrival/",
        RequirementCrewArrivalView.as_view(),
        name="m2-requirement-crew-arrival",
    ),
    path(
        "requirements/<uuid:requirement_id>/crew/no-show/",
        RequirementCrewNoShowView.as_view(),
        name="m2-requirement-crew-no-show",
    ),
    # The lead's side. Deliberately its own collection rather than a filter on `partner/enquiries/`:
    # a crew offer runs on a wall-clock deadline and is answered with one tap, and mixing it into
    # the quote inbox would put two different clocks in one list.
    path(
        "partner/day-rates/",
        PartnerDayRateListView.as_view(),
        name="m2-partner-day-rates",
    ),
    path(
        "partner/crew-offers/",
        PartnerCrewOfferListView.as_view(),
        name="m2-partner-crew-offers",
    ),
    path(
        "partner/crew-offers/<uuid:invitation_id>/accept/",
        PartnerCrewOfferAcceptView.as_view(),
        name="m2-partner-crew-offer-accept",
    ),
    path(
        "partner/crew-offers/<uuid:invitation_id>/decline/",
        PartnerCrewOfferDeclineView.as_view(),
        name="m2-partner-crew-offer-decline",
    ),
    # Wave C4 - the A3 shift-day (`M2-BE-521..539`). Every one of these hangs off a *stage*
    # rather than off the engagement, because an A3 stage **is** a shift-day: the crew that comes
    # on Thursday is legitimately not Monday's crew, and a per-engagement route could not say so.
    #
    # Nothing here moves wage money. The settlement route records two taps against a published
    # figure and hands back a UPI deep link into the Customer's own app; there is no checkout on
    # this path and none may be added.
    path(
        "engagement-stages/<uuid:stage_id>/shift/",
        EngagementStageShiftView.as_view(),
        name="m2-engagement-stage-shift",
    ),
    path(
        "engagement-stages/<uuid:stage_id>/crew/",
        EngagementStageCrewView.as_view(),
        name="m2-engagement-stage-crew",
    ),
    # Deliberately its own route rather than a flag on the stage `start/`: arrival is the
    # non-OTP fact that a crew is standing at a site, either party may record it, and on day one
    # it is what earns the booking fee.
    path(
        "engagement-stages/<uuid:stage_id>/arrival/",
        EngagementStageArrivalView.as_view(),
        name="m2-engagement-stage-arrival",
    ),
    path(
        "engagement-stages/<uuid:stage_id>/attendance/",
        EngagementStageAttendanceView.as_view(),
        name="m2-engagement-stage-attendance",
    ),
    path(
        "engagement-stages/<uuid:stage_id>/attendance/response/",
        EngagementStageAttendanceResponseView.as_view(),
        name="m2-engagement-stage-attendance-response",
    ),
    path(
        "engagement-stages/<uuid:stage_id>/settlement/",
        EngagementStageSettlementView.as_view(),
        name="m2-engagement-stage-settlement",
    ),
    path(
        "engagement-stages/<uuid:stage_id>/extras/",
        EngagementStageExtraView.as_view(),
        name="m2-engagement-stage-extras",
    ),
    # Safety and cash demands sit on the **engagement**, not the stage: an incident can be about
    # the job as a whole or be reported after the day it belongs to has closed, and a report that
    # needed a live shift-day to attach to would be one nobody could file the next morning.
    path(
        "engagements/<uuid:engagement_id>/safety-incidents/",
        EngagementSafetyIncidentView.as_view(),
        name="m2-engagement-safety-incidents",
    ),
    path(
        "engagements/<uuid:engagement_id>/cash-demand/",
        EngagementCashDemandView.as_view(),
        name="m2-engagement-cash-demand",
    ),
    path(
        "operations/safety-incidents/<uuid:safety_incident_id>/decision/",
        OperationsSafetyIncidentDecisionView.as_view(),
        name="m2-operations-safety-incident-decision",
    ),
    path(
        "operations/rate-cards/",
        OperationsRateCardView.as_view(),
        name="m2-operations-rate-cards",
    ),
    # Wave C7 (`M2-BE-806`). Nested under the cards rather than under `operations/metrics/`,
    # because the reading is *about* a card: the operator's next action after seeing a breached
    # rate is to publish a new one on the surface immediately above.
    path(
        "operations/rate-cards/decline-alarm/",
        OperationsDeclineAlarmView.as_view(),
        name="m2-operations-decline-alarm",
    ),
    # Wave C5 - the A5 project (`M2-BE-541..549`). The mirror of the shift-day block above, and
    # the split is the same: the plan hangs off the **engagement**, because a project is one
    # agreement with a schedule, while a delay claim hangs off the **stage** it is about.
    #
    # Nothing here has a checkout. A transfer settles its delta by refunding what the abandoning
    # vendor never earned and repricing the milestones that are left, so the only money the
    # Customer is asked for afterwards is the ordinary stage funding they were always going to be
    # asked for. Adding a payment route to this block would be adding a second way to charge for
    # the same work.
    path(
        "engagements/<uuid:engagement_id>/project/",
        EngagementProjectView.as_view(),
        name="m2-engagement-project",
    ),
    path(
        "operations/engagements/<uuid:engagement_id>/project/",
        OperationsEngagementProjectView.as_view(),
        name="m2-operations-engagement-project",
    ),
    path(
        "engagement-stages/<uuid:stage_id>/delay-claim/",
        EngagementStageDelayClaimView.as_view(),
        name="m2-engagement-stage-delay-claim",
    ),
    path(
        "project-delay-claims/<uuid:delay_claim_id>/decision/",
        ProjectDelayClaimDecisionView.as_view(),
        name="m2-project-delay-claim-decision",
    ),
    # Two routes rather than one with a role branch: the vendor submits and the Customer accepts,
    # and an endpoint whose meaning depended on who called it would be one both apps had to guess
    # about.
    path(
        "engagements/<uuid:engagement_id>/handover/",
        EngagementHandoverView.as_view(),
        name="m2-engagement-handover",
    ),
    path(
        "engagements/<uuid:engagement_id>/handover/acceptance/",
        EngagementHandoverAcceptanceView.as_view(),
        name="m2-engagement-handover-acceptance",
    ),
    # Operations proposes, the **Customer** decides. Their remaining cost changes, and
    # `07-state-machines-and-permissions.md` §7 does not let Operations change somebody's
    # agreement for them - which is why the decision route is not under `operations/`.
    path(
        "engagements/<uuid:engagement_id>/transfer/",
        EngagementProjectTransferView.as_view(),
        name="m2-engagement-project-transfer",
    ),
    path(
        "project-transfers/<uuid:project_transfer_id>/decision/",
        ProjectTransferDecisionView.as_view(),
        name="m2-project-transfer-decision",
    ),
    path(
        "engagements/<uuid:engagement_id>/termination/",
        EngagementTerminationView.as_view(),
        name="m2-engagement-termination",
    ),
    # Wave C6 — recovery, refunds, disputes and the Operations workspace (`M2-BE-701..719`).
    #
    # The split below is 07 §7's permission table expressed as routes, and the three routes that
    # are **absent** are as deliberate as the ones present: nothing here lets Operations accept an
    # offer for a vendor, publish a vendor's price without them, or move money by hand.
    #
    # A cancellation hangs off the **requirement** rather than the engagement, because it is
    # reachable before one exists — calling off a job nobody has taken yet is the cheapest
    # cancellation there is, and a route that required an engagement would have made the cheap
    # case the unreachable one.
    path(
        "requirements/<uuid:requirement_id>/cancellation/",
        RequirementCancellationView.as_view(),
        name="m2-requirement-cancellation",
    ),
    path(
        "cancellations/<uuid:cancellation_id>/decision/",
        CancellationDecisionView.as_view(),
        name="m2-cancellation-decision",
    ),
    # Cases, as a **party** reads them. The staff surface is `apps.cases.urls`, unchanged, and the
    # two projections stay separate functions rather than one with a role flag — a case can quote
    # a Customer's complaint verbatim and name a Partner in a safety report, and an accidental
    # widening of the staff shape would publish both.
    path(
        "engagements/<uuid:engagement_id>/cases/",
        EngagementCaseListView.as_view(),
        name="m2-engagement-cases",
    ),
    path(
        "engagements/<uuid:engagement_id>/warranty-claim/",
        EngagementWarrantyClaimView.as_view(),
        name="m2-engagement-warranty-claim",
    ),
    path(
        "cases/<uuid:case_id>/evidence/",
        CaseEvidenceView.as_view(),
        name="m2-case-evidence",
    ),
    path(
        "cases/<uuid:case_id>/appeal/",
        CaseAppealView.as_view(),
        name="m2-case-appeal",
    ),
    # The Operations workspace. Everything under `operations/` is staff-only by permission, and
    # every command on it takes a reason and writes an `OperationsTouch` the metric counts.
    path(
        "operations/requests/",
        OperationsRequestCollectionView.as_view(),
        name="m2-operations-requests",
    ),
    path("ops/workforce/money", ops_money.MoneySummaryView.as_view(), name="ops-workforce-money"),
    path(
        "ops/workforce/money/payments",
        ops_money.MoneyPaymentsView.as_view(),
        name="ops-workforce-money-payments",
    ),
    path(
        "operations/requests/<uuid:requirement_id>/timeline/",
        OperationsRequestTimelineView.as_view(),
        name="m2-operations-request-timeline",
    ),
    path(
        "operations/commercial-policies/",
        OperationsCommercialPolicyListView.as_view(),
        name="m2-operations-commercial-policies",
    ),
    path(
        "operations/commercial-policies/tax-categories/",
        OperationsTaxCategoryListView.as_view(),
        name="m2-operations-tax-categories",
    ),
    path(
        "operations/commercial-policies/activate/",
        OperationsCommercialPolicyActivateView.as_view(),
        name="m2-operations-commercial-policy-activate",
    ),
    path(
        "operations/requests/<uuid:requirement_id>/rematch/",
        OperationsRematchView.as_view(),
        name="m2-operations-rematch",
    ),
    path(
        "operations/requests/<uuid:requirement_id>/deadline/",
        OperationsDeadlineView.as_view(),
        name="m2-operations-deadline",
    ),
    path(
        "operations/requests/<uuid:requirement_id>/reclassification/",
        OperationsReclassificationView.as_view(),
        name="m2-operations-reclassification",
    ),
    path(
        "operations/requests/<uuid:requirement_id>/refund-review/",
        OperationsRefundReviewView.as_view(),
        name="m2-operations-refund-review",
    ),
    path(
        "operations/requests/<uuid:requirement_id>/touch-metric/",
        OperationsTouchMetricView.as_view(),
        name="m2-operations-touch-metric",
    ),
    path(
        "operations/enquiries/<uuid:invitation_id>/assisted-clarification/",
        OperationsAssistedClarificationView.as_view(),
        name="m2-operations-assisted-clarification",
    ),
    # No path parameter: `ProposalCreateSerializer` already carries `invitation_id`, and the
    # assisted capture reuses that shape unchanged so a captured quote and a vendor's own quote
    # cannot drift into two request bodies for one command.
    path(
        "operations/assisted-proposals/",
        OperationsAssistedProposalView.as_view(),
        name="m2-operations-assisted-proposal",
    ),
    path(
        "operations/crew-memberships/",
        OperationsCrewVerificationQueueView.as_view(),
        name="m2-operations-crew-verification-queue",
    ),
    path(
        "operations/crew-memberships/<uuid:membership_id>/verification/",
        OperationsCrewVerificationView.as_view(),
        name="m2-operations-crew-verification",
    ),
    path(
        "operations/crew-memberships/<uuid:membership_id>/gender/",
        OperationsCrewGenderCorrectionView.as_view(),
        name="m2-operations-crew-gender-correction",
    ),
    path(
        "operations/crew-memberships/<uuid:membership_id>/documents/",
        OperationsCrewDocumentListView.as_view(),
        name="m2-operations-crew-documents",
    ),
    path(
        "operations/crew-documents/<uuid:document_id>/review/",
        OperationsCrewDocumentDecisionView.as_view(),
        name="m2-operations-crew-document-review",
    ),
    path(
        "operations/queues/",
        OperationsQueueView.as_view(),
        name="m2-operations-queues",
    ),
    path(
        "operations/metrics/touches/",
        OperationsTouchRollupView.as_view(),
        name="m2-operations-touch-rollup",
    ),
    path(
        "operations/payments/<uuid:payment_attempt_id>/chargeback/",
        OperationsChargebackView.as_view(),
        name="m2-operations-chargeback",
    ),
    path(
        "operations/reconciliation/",
        OperationsReconciliationView.as_view(),
        name="m2-operations-reconciliation",
    ),
    # The vendor price book: the Partner's own rate card, and the catalogue and guardrail policy
    # Operations maintains behind it.
    path(
        "partner/price-book/",
        PartnerPriceBookView.as_view(),
        name="m2-partner-price-book",
    ),
    path(
        "partner/price-book/items/<uuid:work_item_id>/",
        PartnerPriceBookItemView.as_view(),
        name="m2-partner-price-book-item",
    ),
    path(
        "operations/work-items/",
        OperationsWorkItemCollectionView.as_view(),
        name="m2-operations-work-items",
    ),
    path(
        "operations/work-items/<uuid:work_item_id>/",
        OperationsWorkItemDetailView.as_view(),
        name="m2-operations-work-item",
    ),
    path(
        "operations/work-items/<uuid:work_item_id>/rates/",
        OperationsWorkItemRateView.as_view(),
        name="m2-operations-work-item-rates",
    ),
    path(
        "operations/quote-guardrails/",
        OperationsQuoteGuardrailPolicyView.as_view(),
        name="m2-operations-quote-guardrails",
    ),
    path(
        "operations/quote-guardrails/activate/",
        OperationsQuoteGuardrailPolicyActivateView.as_view(),
        name="m2-operations-quote-guardrails-activate",
    ),
    path(
        "operations/custom-item-reviews/",
        OperationsCustomWorkItemReviewQueueView.as_view(),
        name="m2-operations-custom-item-reviews",
    ),
    path(
        "operations/custom-item-reviews/<uuid:review_id>/resolve/",
        OperationsCustomWorkItemReviewResolveView.as_view(),
        name="m2-operations-custom-item-review-resolve",
    ),
]
