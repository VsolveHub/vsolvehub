"use client";

import { experienceLabel } from "@vsolve/query/partner-preferences";
import { useQueryClient } from "@tanstack/react-query";
import { describeError, queryKeys, useCurrentSession } from "@vsolve/query";
import {
  Badge,
  Button,
  Card,
  ErrorState,
  Field,
  Spinner,
  Textarea,
  useToast,
} from "@vsolve/ui";
import { ArrowLeft, UserCheck } from "lucide-react";
import { useMemo, useState } from "react";

import {
  availableActions,
  canSubmitDecision,
  type ReviewAction,
} from "@/features/partner-review/model/decisions";
import {
  isClaimedElsewhere,
  isSelfReview,
  isVersionConflict,
  useApplicationDetail,
  useClaimApplication,
  useReleaseApplication,
  useTransitionApplication,
} from "@/features/partner-review/queries";
import { usePartnerRecord } from "@/features/partners/queries";
import { getApiClient } from "@/lib/api/browser";

import {
  IN_REVIEW_STATUS_SET,
  STATUS_LABELS,
  STATUS_TONES,
  computeApplicationReadiness,
  formatIstShort,
  getInitials,
} from "../model/unified-meta";
import { AuditTrailTab } from "./inspector/audit-trail-tab";
import { KycVerificationTab } from "./inspector/kyc-verification-tab";
import { OverviewTradeTab } from "./inspector/overview-trade-tab";
import { WorkMoneyTab } from "./inspector/work-money-tab";

export type InspectorTab = "overview" | "kyc" | "work" | "audit";

const TRACK_LABELS: Record<string, string> = {
  SERVICES: "Home services",
  STAY_HOST: "Stays host",
  RENTAL_OWNER: "Rental equipment",
  EMPLOYER: "Employer",
};

export interface PartnerUnifiedInspectorProps {
  partnerId: string | null;
  applicationId: string | null;
  activeTab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
  sourceMode: "review" | "directory";
  onMobileBack?: () => void;
  onDecisionCommitted?: (targetStatus: string, displayName: string) => void;
}

export function PartnerUnifiedInspector({
  partnerId,
  applicationId,
  activeTab,
  onTabChange,
  sourceMode,
  onMobileBack,
  onDecisionCommitted,
}: PartnerUnifiedInspectorProps) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const session = useCurrentSession(getApiClient());
  const myId = session.data?.user?.id ?? null;

  const partnerQuery = usePartnerRecord(partnerId);
  const resolvedApplicationId = applicationId ?? partnerQuery.data?.application_id ?? null;
  const applicationQuery = useApplicationDetail(resolvedApplicationId);
  const resolvedPartnerId = partnerId ?? applicationQuery.data?.partner_id ?? null;

  // Fetch full partner record lazily when opened from review queue once partner_id resolves,
  // unless application detail hit a self-review guard.
  const secondaryPartnerQuery = usePartnerRecord(
    partnerId === null && !isSelfReview(applicationQuery.error) ? resolvedPartnerId : null,
  );

  const partner = partnerQuery.data ?? secondaryPartnerQuery.data;
  const application = applicationQuery.data;

  const claim = useClaimApplication();
  const release = useReleaseApplication();
  const transition = useTransitionApplication();

  const [action, setAction] = useState<ReviewAction | null>(null);
  const [reason, setReason] = useState("");

  const activeSelectionKey = `${partnerId ?? ""}:${applicationId ?? ""}`;
  const [lastSelectionKey, setLastSelectionKey] = useState(activeSelectionKey);
  if (lastSelectionKey !== activeSelectionKey) {
    setLastSelectionKey(activeSelectionKey);
    if (action !== null) setAction(null);
    if (reason !== "") setReason("");
  }

  const readiness = useMemo(
    () => (application ? computeApplicationReadiness(application) : null),
    [application],
  );

  if (partnerId === null && applicationId === null) {
    return (
      <Card className="flex min-h-[420px] flex-col items-center justify-center p-8 text-center">
        <UserCheck className="h-9 w-9 text-text-muted" aria-hidden />
        <h3 className="mt-3 text-base font-bold text-text">
          Select a partner or application
        </h3>
        <p className="mt-1 max-w-sm text-xs text-text-secondary">
          All review controls, audited KYC reveals, balances, working hours, and audit history
          live together here.
        </p>
      </Card>
    );
  }

  const primaryError = applicationId ? applicationQuery.error : partnerQuery.error;
  const primaryPending = applicationId
    ? applicationQuery.isPending
    : partnerQuery.isPending;

  if (primaryPending) {
    return (
      <Card className="flex min-h-[360px] items-center justify-center gap-2 p-8 text-sm text-text-secondary">
        <Spinner size="sm" />
        <span>Loading partner record…</span>
      </Card>
    );
  }

  if (primaryError || (!application && !partner)) {
    const selfReview = isSelfReview(primaryError);
    return (
      <Card className="p-6">
        <ErrorState
          title={
            selfReview
              ? "You cannot open your own record"
              : "We could not load this record"
          }
          message={
            selfReview
              ? "This is your own Partner record. Someone else on the team has to review it."
              : "Nothing has changed. Check your connection and try again."
          }
          actionLabel={selfReview ? undefined : "Try again"}
          onAction={
            selfReview
              ? undefined
              : () => {
                  if (applicationId) void applicationQuery.refetch();
                  if (partnerId) void partnerQuery.refetch();
                }
          }
        />
      </Card>
    );
  }

  const displayName = application?.display_name ?? partner?.display_name ?? "Partner";
  const status = application?.status ?? partner?.application_status ?? "DRAFT";
  const version = application?.version ?? partner?.application_version ?? 1;
  const experienceYears = application ? experienceLabel(application) : partner ? experienceLabel(partner) : "";
  const submittedAt = application?.submitted_at ?? partner?.submitted_at ?? null;
  const phone = partner?.phone_number ?? "";
  const track = application?.track;

  const inReview = status === "SUBMITTED" || status === "UNDER_REVIEW";
  const assignedTo = inReview ? (application?.review_assigned_to_id ?? null) : null;
  const isMine = assignedTo !== null && assignedTo === myId;
  const heldByOther = assignedTo !== null && !isMine;
  const canRelease = assignedTo !== null;

  const actions = application
    ? availableActions(application.status)
    : !inReview && (status === "APPROVED" || status === "SUSPENDED")
      ? availableActions(status)
      : [];

  const trackLabel = track ? TRACK_LABELS[track] : undefined;

  const openAskedPins = (application?.area_requests ?? []).filter(
    (req) => req.status === "WAITING" || req.status === "AREA_FULL" || req.status === "READY",
  ).length;

  const approveContextNote =
    application && application.track === "SERVICES" && application.service_area_ids.length > 0
      ? `${application.service_area_ids.length} active ${application.service_area_ids.length === 1 ? "area" : "areas"}${
          openAskedPins > 0
            ? ` · ${openAskedPins} asked ${openAskedPins === 1 ? "PIN stays" : "PINs stay"} open`
            : ""
        }`
      : null;

  const approveBlockerText =
    readiness && status === "UNDER_REVIEW" && isMine && !readiness.readyToApprove
      ? readiness.isZeroAreaServices
        ? "Needs at least 1 active service area"
        : !readiness.hasGovIdApproved
          ? "Government photo ID must be approved"
          : !readiness.allRequiredApproved
            ? readiness.pendingDocsCount > 0
              ? `Approve ${readiness.pendingDocsCount} pending KYC ${readiness.pendingDocsCount === 1 ? "document" : "documents"} first`
              : "All required KYC documents must be approved"
            : "Complete employer checklist first"
      : null;

  const hasOverviewAlert =
    Boolean(application?.services_not_offered?.length) ||
    Boolean((application?.area_requests ?? []).some((req) => req.status === "READY"));
  const transitions = application?.transitions ?? partner?.transitions ?? [];

  const tabs: { id: InspectorTab; label: string; badge?: string }[] = [
    { id: "overview", label: "Overview & Trade", badge: hasOverviewAlert ? "!" : undefined },
    {
      id: "kyc",
      label: "KYC & Verification",
      badge:
        readiness && readiness.pendingDocsCount > 0
          ? String(readiness.pendingDocsCount)
          : undefined,
    },
    { id: "work", label: "Work & Money" },
    {
      id: "audit",
      label: "Audit Trail",
      badge: transitions.length > 0 ? String(transitions.length) : undefined,
    },
  ];

  async function copyPhone() {
    if (!phone) return;
    try {
      await navigator.clipboard.writeText(phone);
      toast.notify(`Copied ${phone}`);
    } catch {
      toast.notify("Could not copy number");
    }
  }

  function invalidatePartnerQueries() {
    if (resolvedApplicationId) {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.operations.partnerApplication(resolvedApplicationId),
      });
    }
    void queryClient.invalidateQueries({
      queryKey: [...queryKeys.operations.all, "partner-application-queue"],
    });
    if (resolvedPartnerId) {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.operations.partnerRecord(resolvedPartnerId),
      });
    }
    void queryClient.invalidateQueries({
      queryKey: [...queryKeys.operations.all, "partner-directory"],
    });
  }

  function openPrefilledChanges(message: string) {
    const changesAction =
      actions.find((entry) => entry.target === "CHANGES_REQUIRED") ?? {
        target: "CHANGES_REQUIRED" as const,
        label: "Request changes",
        consequence: "Application reopens for editing.",
        requiresReason: true,
        tone: "neutral" as const,
      };
    setAction(changesAction);
    setReason(message);
  }

  return (
    <Card className="flex flex-col overflow-hidden">
      {/* Mobile Back Bar */}
      {onMobileBack ? (
        <div className="flex items-center justify-between border-b border-line bg-canvas px-4 py-2.5 xl:hidden">
          <button
            type="button"
            onClick={onMobileBack}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-text-link hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
            <span>Back to {sourceMode === "review" ? "queue" : "partners"}</span>
          </button>
          <span className="text-xs text-text-muted">Unified record</span>
        </div>
      ) : null}

      {/* Persistent Unified Identity Header */}
      <div className="space-y-3.5 border-b border-line p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <span
              aria-hidden
              className="grid h-[42px] w-[42px] shrink-0 place-items-center rounded-[10px] border border-info-line bg-info-surface text-sm font-extrabold tracking-wide text-info-text"
            >
              {getInitials(displayName)}
            </span>

            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-bold text-text sm:text-xl">{displayName}</h2>
                {trackLabel ? (
                  <span className="rounded-full border border-line bg-surface-sunken px-2.5 py-0.5 text-xs font-semibold text-text-secondary">
                    {trackLabel}
                  </span>
                ) : null}
                <Badge tone={STATUS_TONES[status] ?? "neutral"}>
                  {STATUS_LABELS[status] ?? status}
                </Badge>
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-secondary">
                {phone ? (
                  <>
                    <span className="font-semibold tabular-nums text-text">{phone}</span>
                    <button
                      type="button"
                      onClick={() => void copyPhone()}
                      className="font-semibold text-text-link hover:underline"
                    >
                      Copy
                    </button>
                    <a
                      href={`tel:${phone}`}
                      className="font-semibold text-text-link hover:underline"
                    >
                      Call
                    </a>
                    <span aria-hidden>·</span>
                  </>
                ) : null}
                <span className="tabular-nums">v{version}</span>
                {track !== "EMPLOYER" ? (
                  experienceYears && <span>· {experienceYears} exp</span>
                ) : null}
                <span>· Submitted {formatIstShort(submittedAt)}</span>
              </div>
            </div>
          </div>

          {/* Context-Aware Ownership + Primary Actions */}
          <div className="flex flex-wrap items-center gap-2">
            {inReview && !assignedTo && application ? (
              <Button
                size="sm"
                loading={claim.isPending}
                loadingLabel="Claiming…"
                onClick={() =>
                  claim.mutate({
                    applicationId: application.id,
                    expectedVersion: application.version,
                  })
                }
              >
                Claim to review
              </Button>
            ) : null}

            {inReview && assignedTo ? (
              <Badge tone={isMine ? "success" : "warning"}>
                {isMine ? "Held by you" : "Claimed by another"}
              </Badge>
            ) : null}

            {canRelease && application ? (
              <Button
                variant="outline"
                size="sm"
                loading={release.isPending}
                loadingLabel="Releasing…"
                onClick={() =>
                  release.mutate({
                    applicationId: application.id,
                    expectedVersion: application.version,
                  })
                }
              >
                Release
              </Button>
            ) : null}

            {actions.map((entry) => {
              const isApprove = entry.target === "APPROVED" && status === "UNDER_REVIEW";
              const isApproveDisabled =
                isApprove && readiness ? !readiness.readyToApprove : false;
              const isDisabled = (inReview && !isMine) || isApproveDisabled;
              const isDanger = entry.tone === "danger";

              return (
                <Button
                  key={entry.target}
                  size="sm"
                  variant={entry.tone === "primary" ? "primary" : "outline"}
                  className={
                    isDanger
                      ? "text-danger-text hover:border-danger-line hover:bg-danger-surface"
                      : undefined
                  }
                  disabled={isDisabled}
                  title={
                    inReview && !isMine
                      ? "Claim this application before deciding"
                      : isApprove && approveBlockerText
                        ? approveBlockerText
                        : isApprove && approveContextNote
                          ? `${entry.label} (${approveContextNote})`
                          : entry.label
                  }
                  onClick={() => {
                    transition.reset();
                    setAction(entry);
                    if (entry.target === "CHANGES_REQUIRED" && application) {
                      const rejected = application.documents.filter(
                        (doc) => doc.status !== "SUPERSEDED" && doc.status === "REJECTED",
                      );
                      setReason(
                        rejected.length > 0
                          ? rejected
                              .map(
                                (doc) =>
                                  `${doc.kind.replace(/_/g, " ")}: ${doc.review_reason || "Needs clearer replacement"}`,
                              )
                              .join("\n")
                          : "",
                      );
                    } else {
                      setReason("");
                    }
                  }}
                >
                  {entry.label}
                </Button>
              );
            })}
          </div>
        </div>

        {/* Ownership / Mutation Errors */}
        {heldByOther ? (
          <div className="rounded-control border border-warning-line bg-warning-surface p-2.5 text-xs text-warning-text">
            <strong>Claimed by another reviewer:</strong> Decision buttons stay locked to avoid
            double-review. Use <strong>Release</strong> only if they stepped away.
          </div>
        ) : null}

        {claim.isError ? (
          <ErrorState
            inline
            severity="warning"
            title={
              isSelfReview(claim.error)
                ? "You cannot claim your own record"
                : isClaimedElsewhere(claim.error)
                  ? "Someone else claimed it first"
                  : "We could not claim it"
            }
            message={
              isSelfReview(claim.error)
                ? "Someone else has to review this one."
                : "The queue has been refreshed so you can see who holds it."
            }
          />
        ) : null}

        {release.isError ? (
          <p role="alert" className="text-xs font-semibold text-danger-text">
            {describeError(release.error, "mutation").message}
          </p>
        ) : null}

        {isVersionConflict(transition.error) ? (
          <ErrorState
            inline
            severity="warning"
            title="Someone else acted first"
            message="We reloaded the record. Check what changed before deciding again."
          />
        ) : transition.isError ? (
          <ErrorState
            inline
            title={
              isSelfReview(transition.error)
                ? "You cannot decide your own record"
                : "We could not record that decision"
            }
            message={
              isSelfReview(transition.error)
                ? "Someone else has to review this one."
                : describeError(transition.error, "mutation").message
            }
          />
        ) : null}

        {/* Readiness Gate Strip (In-review records) */}
        {readiness && IN_REVIEW_STATUS_SET.has(status) ? (
          <details className="rounded-card border border-line bg-canvas p-3">
            <summary className="cursor-pointer text-sm font-semibold text-text">Review readiness{approveBlockerText ? " ? action needed" : " ? view checks"}</summary>
            <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="sr-only">Readiness gates:</span>
            <button
              type="button"
              onClick={() => onTabChange("kyc")}
              className={[
                "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset transition-opacity hover:opacity-85",
                readiness.hasGovIdApproved
                  ? "bg-success-surface text-success-text ring-success-line"
                  : "bg-warning-surface text-warning-text ring-warning-line",
              ].join(" ")}
            >
              {readiness.hasGovIdApproved ? "✓" : "○"} Gov ID
            </button>
            <button
              type="button"
              onClick={() => onTabChange("kyc")}
              className={[
                "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums ring-1 ring-inset transition-opacity hover:opacity-85",
                readiness.allRequiredApproved
                  ? "bg-success-surface text-success-text ring-success-line"
                  : readiness.rejectedDocsCount > 0
                    ? "bg-danger-surface text-danger-text ring-danger-line"
                    : "bg-warning-surface text-warning-text ring-warning-line",
              ].join(" ")}
            >
              {readiness.allRequiredApproved ? "✓" : "○"} Documents: {readiness.approvedDocsCount} approved of {readiness.totalDocsCount} uploaded
            </button>
            {track === "SERVICES" ? (
              <button
                type="button"
                onClick={() => onTabChange("overview")}
                className={[
                  "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums ring-1 ring-inset transition-opacity hover:opacity-85",
                  readiness.isZeroAreaServices
                    ? "bg-warning-surface text-warning-text ring-warning-line"
                    : "bg-success-surface text-success-text ring-success-line",
                ].join(" ")}
              >
                {readiness.isZeroAreaServices ? "○" : "✓"} Service areas ({readiness.areasCount})
              </button>
            ) : null}
            {track === "EMPLOYER" && readiness.employerTotalCount > 0 ? (
              <button
                type="button"
                onClick={() => onTabChange("kyc")}
                className={[
                  "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums ring-1 ring-inset transition-opacity hover:opacity-85",
                  readiness.checklistDone
                    ? "bg-success-surface text-success-text ring-success-line"
                    : "bg-warning-surface text-warning-text ring-warning-line",
                ].join(" ")}
              >
                {readiness.checklistDone ? "✓" : "○"} Employer checks{" "}
                {readiness.employerPassedCount}/{readiness.employerTotalCount}
              </button>
            ) : null}
            <span
              className={[
                "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums ring-1 ring-inset",
                readiness.consentsCount > 0
                  ? "bg-success-surface text-success-text ring-success-line"
                  : "bg-warning-surface text-warning-text ring-warning-line",
              ].join(" ")}
            >
              {readiness.consentsCount > 0 ? "✓" : "○"} Consents recorded: {readiness.consentsCount}
            </span>
            {approveBlockerText ? (
              <span className="ml-auto text-xs font-medium text-text-secondary">
                {approveBlockerText}
              </span>
            ) : null}
          </div></details>
        ) : null}

        {/* Inline Decision Composer */}
        {action && resolvedApplicationId ? (
          <div className="space-y-3 rounded-card border border-line bg-surface-sunken p-3.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-text">
                Confirm: {action.label}
                {action.target === "APPROVED" && approveContextNote ? (
                  <span className="ml-2 font-normal text-text-secondary">
                    ({approveContextNote})
                  </span>
                ) : null}
              </p>
              <button
                type="button"
                onClick={() => setAction(null)}
                className="text-xs font-semibold text-text-secondary hover:text-text"
              >
                Cancel
              </button>
            </div>
            <Field
              label={`Reason for ${action.label.toLowerCase()}`}
              description={
                action.target === "CHANGES_REQUIRED"
                  ? "Sent verbatim to the partner so they know what to fix or re-upload."
                  : "Recorded in the partner's audit history."
              }
              required={action.requiresReason}
            >
              <Textarea
                rows={3}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder={
                  action.target === "CHANGES_REQUIRED"
                    ? "Specify what the applicant needs to correct or re-upload…"
                    : "Reason for this decision…"
                }
              />
            </Field>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                disabled={!canSubmitDecision(action, reason)}
                loading={transition.isPending}
                loadingLabel="Recording…"
                variant={action.tone === "danger" ? "danger" : "primary"}
                onClick={() =>
                  transition.mutate(
                    {
                      applicationId: resolvedApplicationId,
                      targetStatus: action.target,
                      expectedVersion: version,
                      ...(reason.trim() ? { reason: reason.trim() } : {}),
                    },
                    {
                      onSuccess: () => {
                        setAction(null);
                        setReason("");
                        invalidatePartnerQueries();
                        toast.notify(
                          `${displayName} → ${STATUS_LABELS[action.target] ?? action.target}`,
                        );
                        onDecisionCommitted?.(action.target, displayName);
                      },
                    },
                  )
                }
              >
                Confirm {action.label.toLowerCase()}
              </Button>
            </div>
          </div>
        ) : null}

        {/* 4 Unified Inspector Tabs */}
        <div
          role="tablist"
          aria-label="Partner record sections"
          className="-mb-4 flex gap-1 overflow-x-auto pt-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:-mb-5"
        >
          {tabs.map((tab) => {
            const isSelected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => onTabChange(tab.id)}
                className={[
                  "inline-flex min-h-10 shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-3 text-xs font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus-ring",
                  isSelected
                    ? "border-action text-navy-900"
                    : "border-transparent text-text-secondary hover:border-line-strong hover:text-text",
                ].join(" ")}
              >
                <span>{tab.label}</span>
                {tab.badge ? (
                  <span className="rounded-full bg-info-surface px-1.5 py-0.5 text-xs font-bold tabular-nums text-info-text">
                    {tab.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>

      {/* Inspector Body */}
      <div className="space-y-5 p-4 sm:p-5">
        {activeTab === "overview" ? (
          <OverviewTradeTab
            application={application}
            partner={partner}
            isMine={isMine}
            onPrefillRequestChanges={openPrefilledChanges}
          />
        ) : activeTab === "kyc" ? (
          <KycVerificationTab
            application={application}
            isLoading={applicationQuery.isPending}
            isMine={isMine}
            inReview={inReview}
          />
        ) : activeTab === "work" ? (
          <WorkMoneyTab
            partnerId={resolvedPartnerId}
            partner={partner}
            partnerLoading={partnerQuery.isPending || secondaryPartnerQuery.isPending}
          />
        ) : (
          <AuditTrailTab transitions={transitions} />
        )}
      </div>
    </Card>
  );
}
