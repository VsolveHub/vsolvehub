"use client";

import { useQueryClient } from "@tanstack/react-query";
import { ApiRequestError, type Schemas } from "@vsolve/api-client";
import { describeError, queryKeys } from "@vsolve/query";
import { Badge, Button, ErrorState, Field, Input, Textarea } from "@vsolve/ui";
import { AlertCircle, Check, Eye, EyeOff, X } from "lucide-react";
import { useState } from "react";

import { isClaimedElsewhere, isSelfReview, useRevealDocument, useReviewDocument } from "../queries";

type Document = Schemas["PartnerDocument"];

const KIND_LABELS: Record<Schemas["PartnerDocumentKindEnum"], string> = {
  GOVERNMENT_ID: "Government photo ID",
  ADDRESS_PROOF: "Proof of address",
  TAX: "Tax document",
  BANK: "Bank document",
  BACKGROUND_CHECK: "Background check",
  SELFIE: "Selfie",
  BUSINESS_PROOF: "Business proof",
  AUTHORIZATION_LETTER: "Letter from the owner",
  DRIVING_LICENCE: "Driving licence",
  VEHICLE_RC: "Vehicle registration (RC)",
  VEHICLE_INSURANCE: "Vehicle insurance",
  COMMERCIAL_PERMIT: "Commercial permit",
  CAR_PHOTO: "Car photo",
  OTHER: "Document",
};

const COMMON_REJECTION_REASONS = [
  "Document is blurry or illegible",
  "Expired document",
  "Name does not match application",
  "Incorrect document type",
  "Address does not match application",
];

export interface DocumentRevealProps {
  document: Document;
  applicationId: string;
  canReview: boolean;
  /** The server refuses to approve this paper without the last valid day printed on it. */
  needsLastDay?: boolean;
}

export function DocumentReveal({
  document,
  applicationId,
  canReview,
  needsLastDay = false,
}: DocumentRevealProps) {
  const queryClient = useQueryClient();
  const reveal = useRevealDocument();
  const review = useReviewDocument();

  const [reviewUrl, setReviewUrl] = useState<string | null>(null);
  const [isRejecting, setIsRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [lastDay, setLastDay] = useState("");
  // Today in India, as YYYY-MM-DD: a paper that ran out yesterday can't be approved.
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  const missingLastDay = needsLastDay && (!lastDay || lastDay < today);
  const [reviewError, setReviewError] = useState<string | null>(null);

  const isPdf = document.content_type === "application/pdf";
  const isPendingReview = document.status === "PENDING";
  const isApproved = document.status === "APPROVED";
  const isRejected = document.status === "REJECTED";
  const canReveal = canReview && isPendingReview;

  async function handleReveal() {
    if (!canReveal) return;
    try {
      const access = await reveal.mutateAsync(document.id);
      setReviewUrl(access.review_url);
    } catch (error) {
      if (error instanceof ApiRequestError && error.status === 409) {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.operations.partnerApplication(applicationId),
        });
      }
    }
  }

  function handleHide() {
    setReviewUrl(null);
    reveal.reset();
  }

  async function handleApprove() {
    setReviewError(null);
    try {
      await review.mutateAsync({
        applicationId,
        documentId: document.id,
        decision: "APPROVED",
        ...(needsLastDay ? { expiresOn: lastDay } : {}),
      });
      setIsRejecting(false);
      setReviewUrl(null);
      reveal.reset();
    } catch (error) {
      setReviewError(describeError(error, "mutation").message);
    }
  }

  async function handleConfirmReject() {
    if (!reason.trim()) {
      setReviewError("A rejection reason is required.");
      return;
    }
    setReviewError(null);
    try {
      await review.mutateAsync({
        applicationId,
        documentId: document.id,
        decision: "REJECTED",
        reason: reason.trim(),
      });
      setIsRejecting(false);
      setReason("");
      setReviewUrl(null);
      reveal.reset();
    } catch {
      setReviewError("Could not record rejection. Please try again.");
    }
  }

  return (
    <div className="rounded-card border border-line bg-surface p-4 shadow-sm">
      {/* Header with Title, Version and Status */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <p className="font-bold text-navy-900">{KIND_LABELS[document.kind]}</p>
          <span className="rounded bg-navy-50 px-1.5 py-0.5 text-xs font-semibold text-navy-700">
            v{document.version}
          </span>
        </div>

        <Badge
          tone={
            isApproved
              ? "success"
              : isRejected
                ? "danger"
                : "info"
          }
        >
          {isApproved
            ? "Approved"
            : isRejected
              ? "Changes requested"
              : "Waiting for review"}
        </Badge>
      </div>

      {/* Document Metadata */}
      <p className="mt-1 text-xs text-text-muted">
        {document.content_type} • Uploaded{" "}
        <time dateTime={document.uploaded_at}>
          {new Intl.DateTimeFormat("en-IN", {
            dateStyle: "medium",
            timeStyle: "short",
            timeZone: "Asia/Kolkata",
          }).format(new Date(document.uploaded_at))}
        </time>
      </p>

      {/* Rejection Reason if Rejected */}
      {isRejected && document.review_reason ? (
        <div className="mt-2.5 rounded-control bg-danger-surface p-2.5 border border-danger-line text-xs text-danger-text">
          <p className="font-bold flex items-center gap-1.5">
            <AlertCircle className="h-3.5 w-3.5" />
            Rejection reason given:
          </p>
          <p className="mt-1">{document.review_reason}</p>
        </div>
      ) : null}

      {/* Document Reveal / Preview Area */}
      {reviewUrl === null ? (
        isPendingReview ? (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={!canReveal}
              title={
                canReveal
                  ? "Open short-lived document preview"
                  : "Claim this application before revealing its documents"
              }
              onClick={() => void handleReveal()}
              loading={reveal.isPending}
              loadingLabel="Opening…"
              className="flex items-center gap-1.5"
            >
              <Eye className="h-3.5 w-3.5" />
              <span>Reveal document</span>
            </Button>

            <p className="text-xs text-text-muted">
              {canReveal
                ? "Access is recorded for audit."
                : "Claim this application to reveal and review."}
            </p>
          </div>
        ) : (
          <p className="mt-3 text-xs text-text-muted">
            {isApproved
              ? "Verified and approved — review preview closes once decided."
              : "Rejected — awaiting replacement upload from the partner."}
          </p>
        )
      ) : (
        <div className="mt-3 rounded-control border border-line p-2 bg-surface-sunken">
          {isPdf ? (
            <iframe
              src={reviewUrl}
              title={`${KIND_LABELS[document.kind]} for review`}
              className="h-96 w-full rounded border border-line bg-surface"
            />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={reviewUrl}
              alt={`${KIND_LABELS[document.kind]} submitted for review`}
              className="max-h-96 w-auto max-w-full rounded border border-line mx-auto"
            />
          )}
          <div className="mt-2 flex justify-end">
            <Button
              variant="ghost"
              size="sm"
              className="flex items-center gap-1 text-xs text-text-secondary hover:text-text"
              onClick={handleHide}
            >
              <EyeOff className="h-3.5 w-3.5" />
              <span>Hide document</span>
            </Button>
          </div>
        </div>
      )}

      {/* Reveal Error */}
      {reveal.isError ? (
        <ErrorState
          inline
          className="mt-3"
          severity={
            reveal.error instanceof ApiRequestError && reveal.error.status === 409
              ? "warning"
              : "error"
          }
          title={
            isSelfReview(reveal.error)
              ? "You cannot open your own record"
              : isClaimedElsewhere(reveal.error)
                ? "Claim required to open this document"
                : reveal.error instanceof ApiRequestError && reveal.error.status === 409
                  ? "This document is no longer pending review"
                  : "We could not open that document"
          }
          message={
            isSelfReview(reveal.error)
              ? "This is your own Partner application. Someone else has to review it."
              : reveal.error instanceof ApiRequestError && reveal.error.status === 409
                ? describeError(reveal.error, "mutation").message
                : "Nothing was disclosed. Try again or check storage access."
          }
        />
      ) : null}

      {/* Document Review Decisions (Approve / Reject) */}
      <div className="mt-4 pt-3 border-t border-line">
        {canReview ? (
          isRejecting ? (
            <div className="flex flex-col gap-2 rounded-control bg-surface-sunken p-3 border border-line">
              <p className="text-xs font-bold text-navy-900">
                Reason for rejecting {KIND_LABELS[document.kind].toLowerCase()}:
              </p>

              {/* Quick Reason Suggestions */}
              <div className="flex flex-wrap gap-1.5">
                {COMMON_REJECTION_REASONS.map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    onClick={() => setReason(suggestion)}
                    className={[
                      "rounded-full px-2 py-0.5 text-xs font-medium transition-colors border",
                      reason === suggestion
                        ? "bg-navy-900 text-white border-navy-900"
                        : "bg-surface text-navy-800 border-line hover:border-navy-400",
                    ].join(" ")}
                  >
                    {suggestion}
                  </button>
                ))}
              </div>

              <Textarea
                aria-label="Rejection reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Type specific reason for applicant..."
                rows={2}
                className="min-h-16 p-2.5 text-xs focus:outline-none focus:border-signal-500"
              />

              <div className="flex items-center justify-end gap-2 mt-1">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setIsRejecting(false);
                    setReason("");
                    setReviewError(null);
                  }}
                  disabled={review.isPending}
                >
                  Cancel
                </Button>
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => void handleConfirmReject()}
                  loading={review.isPending}
                  loadingLabel="Rejecting…"
                  disabled={!reason.trim()}
                  className="flex items-center gap-1 font-bold"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>Confirm Rejection</span>
                </Button>
              </div>
            </div>
          ) : (
            isPendingReview ? (
              <div className="flex flex-col gap-3">
              {needsLastDay ? (
                <Field
                  label="Valid until"
                  required
                  description="The last valid day printed on the document."
                  error={lastDay && lastDay < today ? "This document has already expired. Reject it and ask for a new one." : undefined}
                >
                  <Input type="date" min={today} value={lastDay} onChange={(e) => setLastDay(e.target.value)} />
                </Field>
              ) : null}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-text-muted">
                  Action required on this document:
                </span>

                <div className="flex items-center gap-2">
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => void handleApprove()}
                    disabled={missingLastDay}
                    loading={review.isPending}
                    loadingLabel="Approving…"
                    className="flex items-center gap-1.5 font-bold"
                  >
                    <Check className="h-3.5 w-3.5" />
                    <span>Approve Document</span>
                  </Button>

                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setIsRejecting(true);
                      setReason("");
                    }}
                    disabled={review.isPending}
                    className="flex items-center gap-1.5 text-danger-text hover:bg-danger-surface hover:border-danger-line"
                  >
                    <X className="h-3.5 w-3.5" />
                    <span>Reject Document</span>
                  </Button>
                </div>
              </div>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="flex items-center gap-1.5 font-medium text-text-secondary">
                  {isApproved ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-success-text" />
                      <span className="text-success-text font-semibold">Verified & approved</span>
                    </>
                  ) : (
                    <>
                      <AlertCircle className="h-3.5 w-3.5 text-danger-text" />
                      <span className="text-danger-text font-semibold">Rejected — replacement required</span>
                    </>
                  )}
                </span>
              </div>
            )
          )
        ) : (
          <p className="text-xs text-text-muted">
            {isPendingReview
              ? "Claim this application to review and approve this document."
              : isApproved
                ? "Document is verified and approved."
                : "Document was rejected."}
          </p>
        )}

        {/* Review Error Display */}
        {reviewError ? (
          <div className="mt-2 text-xs font-semibold text-danger-text bg-danger-surface p-2 rounded border border-danger-line flex items-center justify-between">
            <span>{reviewError}</span>
            <button
              type="button"
              onClick={() => setReviewError(null)}
              className="underline ml-2 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
