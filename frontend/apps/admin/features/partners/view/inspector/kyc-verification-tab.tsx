"use client";

import type { Schemas } from "@vsolve/api-client";
import { Spinner } from "@vsolve/ui";

import { EmployerChecklistSection } from "./employer-sections";
import { KycDocumentCard } from "./kyc-document-card";

type ApplicationDetail = Schemas["OperationsPartnerApplicationDetail"];

export interface KycVerificationTabProps {
  application: ApplicationDetail | undefined;
  isLoading: boolean;
  isMine: boolean;
  inReview: boolean;
}

export function KycVerificationTab({
  application,
  isLoading,
  isMine,
  inReview,
}: KycVerificationTabProps) {
  if (isLoading || !application) {
    return (
      <div className="flex items-center gap-2 py-8 text-sm text-text-secondary">
        <Spinner size="sm" />
        Loading KYC documents…
      </div>
    );
  }

  const nonSupersededDocs = application.documents.filter((doc) => doc.status !== "SUPERSEDED");
  const approvedDocs = nonSupersededDocs.filter((doc) => doc.status === "APPROVED");
  const pendingDocs = nonSupersededDocs.filter((doc) => doc.status === "PENDING");
  const rejectedDocs = nonSupersededDocs.filter((doc) => doc.status === "REJECTED");

  const canReviewDocs = inReview && isMine;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-text">Audited KYC documents</h3>
          <p className="text-xs text-text-secondary">
            Every document reveal logs an audit entry and mints a short-lived link.
          </p>
        </div>
        <span className="rounded-full border border-line bg-surface-sunken px-2.5 py-1 text-xs font-semibold tabular-nums text-text-secondary">
          {approvedDocs.length} approved · {pendingDocs.length} pending
          {rejectedDocs.length > 0 ? ` · ${rejectedDocs.length} rejected` : ""}
        </span>
      </div>

      {!canReviewDocs && inReview ? (
        <div className="rounded-control border border-info-line bg-info-surface p-3 text-xs text-info-text">
          Claim this application in the header above to approve or reject individual documents.
        </div>
      ) : null}

      <div className="space-y-3">
        {nonSupersededDocs.length === 0 ? (
          <div className="rounded-card border border-line bg-canvas p-4 text-center text-xs text-text-secondary">
            No documents uploaded. Check the required verification steps before approving this application.
          </div>
        ) : (
          nonSupersededDocs.map((document) => (
            <KycDocumentCard
              key={document.id}
              document={document}
              applicationId={application.id}
              canReview={canReviewDocs}
            />
          ))
        )}
      </div>

      <EmployerChecklistSection
        application={application}
        canRecord={isMine && application.status === "UNDER_REVIEW"}
      />
    </div>
  );
}
