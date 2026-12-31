"use client";

import { useQueryClient } from "@tanstack/react-query";
import { ApiRequestError, type Schemas } from "@vsolve/api-client";
import { describeError, queryKeys } from "@vsolve/query";
import { Button, ErrorState } from "@vsolve/ui";
import { Eye } from "lucide-react";
import { useState } from "react";

import {
  isClaimedElsewhere,
  isSelfReview,
  useRevealDocument,
  useReviewDocument,
} from "@/features/partner-review/queries";

import { formatIstShort } from "../../model/unified-meta";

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
  OTHER: "Document",
  DRIVING_LICENCE: "Driving licence",
  VEHICLE_RC: "Vehicle registration (RC)",
  VEHICLE_INSURANCE: "Vehicle insurance",
  COMMERCIAL_PERMIT: "Commercial permit",
  CAR_PHOTO: "Car photo",
};

const REJECT_REASONS = [
  "Document is blurry or illegible",
  "Expired document",
  "Name does not match application",
  "Incorrect document type",
  "Address does not match application",
];

const STATUS_PILL: Record<string, { label: string; className: string }> = {
  APPROVED: {
    label: "Approved",
    className: "border-success-line bg-success-surface text-success-text",
  },
  REJECTED: {
    label: "Changes requested",
    className: "border-danger-line bg-danger-surface text-danger-text",
  },
  PENDING: {
    label: "Waiting for review",
    className: "border-info-line bg-info-surface text-info-text",
  },
};

export interface KycDocumentCardProps {
  document: Document;
  applicationId: string;
  canReview: boolean;
}

/**
 * One audited KYC document in the unified inspector. Revealing mints a short-lived review link and
 * is only allowed to the reviewer holding a pending document (the server enforces the same rule).
 */
export function KycDocumentCard({ document, applicationId, canReview }: KycDocumentCardProps) {
  const queryClient = useQueryClient();
  const reveal = useRevealDocument();
  const review = useReviewDocument();

  const [reviewUrl, setReviewUrl] = useState<string | null>(null);
  const [isRejecting, setIsRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [reviewError, setReviewError] = useState<string | null>(null);

  const label = KIND_LABELS[document.kind] ?? document.kind;
  const isPdf = document.content_type === "application/pdf";
  const isPending = document.status === "PENDING";
  const canReveal = canReview && isPending;
  const pill = STATUS_PILL[document.status] ?? STATUS_PILL.PENDING!;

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

  function closePreview() {
    setReviewUrl(null);
    reveal.reset();
  }

  async function handleApprove() {
    setReviewError(null);
    try {
      await review.mutateAsync({ applicationId, documentId: document.id, decision: "APPROVED" });
      setIsRejecting(false);
      closePreview();
    } catch {
      setReviewError("Could not approve this document. Please try again.");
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
      closePreview();
    } catch {
      setReviewError("Could not record rejection. Please try again.");
    }
  }

  return (
    <div className="space-y-3 rounded-card border border-line bg-canvas p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-sm font-bold text-text">{label}</span>
          <span className="rounded border border-line bg-surface-sunken px-1.5 py-0.5 text-xs font-semibold tabular-nums text-text-secondary">
            v{document.version}
          </span>
        </div>
        <span
          className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${pill.className}`}
        >
          {pill.label}
        </span>
      </div>

      <p className="text-xs text-text-secondary">
        {document.content_type} · Uploaded{" "}
        <time dateTime={document.uploaded_at}>{formatIstShort(document.uploaded_at)}</time>
      </p>

      {document.status === "REJECTED" && document.review_reason ? (
        <div className="rounded-control border border-danger-line bg-danger-surface p-2.5 text-xs text-danger-text">
          <strong>Rejection reason sent:</strong> {document.review_reason}
        </div>
      ) : null}

      {reviewUrl === null ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={!canReveal}
            loading={reveal.isPending}
            loadingLabel="Opening…"
            title={
              canReveal
                ? "Open short-lived document preview"
                : isPending
                  ? "Claim this application before revealing its documents"
                  : "Only documents waiting for review can be revealed"
            }
            onClick={() => void handleReveal()}
          >
            <Eye className="h-3.5 w-3.5" aria-hidden />
            <span>Reveal document</span>
          </Button>
          <span className="text-xs text-text-secondary">Audited access · Never cached</span>
        </div>
      ) : (
        <div className="space-y-2.5 rounded-control border border-line bg-surface p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="rounded-full border border-info-line bg-info-surface px-2 py-0.5 text-xs font-semibold text-info-text">
              Revealed · Access logged
            </span>
            <button
              type="button"
              onClick={closePreview}
              className="text-xs font-semibold text-text-link hover:underline"
            >
              Hide document
            </button>
          </div>
          {isPdf ? (
            <iframe
              src={reviewUrl}
              title={`${label} for review`}
              className="h-96 w-full rounded border border-line bg-surface"
            />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={reviewUrl}
              alt={`${label} submitted for review`}
              className="mx-auto max-h-96 w-auto max-w-full rounded border border-line"
            />
          )}
          <span className="inline-block rounded border border-line bg-surface-sunken px-2.5 py-1 text-xs font-medium text-text-secondary">
            Short-lived signed preview
          </span>
        </div>
      )}

      {reveal.isError ? (
        <ErrorState
          inline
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

      {canReview && isPending ? (
        isRejecting ? (
          <div className="space-y-2.5 rounded-control border border-line bg-surface p-3">
            <p className="text-xs font-bold text-text">Select or enter rejection reason:</p>
            <div className="flex flex-wrap gap-1.5">
              {REJECT_REASONS.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => setReason(suggestion)}
                  className={[
                    "rounded-full px-2.5 py-1 text-xs font-medium transition-colors",
                    reason === suggestion
                      ? "bg-navy-900 text-text-inverse"
                      : "border border-line bg-surface text-text hover:bg-surface-sunken",
                  ].join(" ")}
                >
                  {suggestion}
                </button>
              ))}
            </div>
            <textarea
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Specific reason sent to partner…"
              rows={2}
              aria-label={`Reason for rejecting ${label.toLowerCase()}`}
              className="w-full rounded-control border border-line bg-canvas p-2 text-xs text-text focus:border-navy-700 focus:outline-none"
            />
            <div className="flex items-center gap-2">
              <Button
                variant="danger"
                size="sm"
                loading={review.isPending}
                loadingLabel="Rejecting…"
                disabled={!reason.trim()}
                onClick={() => void handleConfirmReject()}
              >
                Reject document
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={review.isPending}
                onClick={() => {
                  setIsRejecting(false);
                  setReason("");
                  setReviewError(null);
                }}
              >
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2 border-t border-line pt-2.5">
            <Button
              size="sm"
              loading={review.isPending}
              loadingLabel="Approving…"
              onClick={() => void handleApprove()}
            >
              ✓ Approve document
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={review.isPending}
              className="text-danger-text"
              onClick={() => {
                setIsRejecting(true);
                setReason("");
              }}
            >
              ✕ Reject
            </Button>
          </div>
        )
      ) : null}

      {reviewError ? (
        <div className="flex items-center justify-between rounded-control border border-danger-line bg-danger-surface p-2 text-xs font-semibold text-danger-text">
          <span role="alert">{reviewError}</span>
          <button type="button" onClick={() => setReviewError(null)} className="ml-2 underline">
            Dismiss
          </button>
        </div>
      ) : null}
    </div>
  );
}
