"use client";

import { experienceLabel } from "@vsolve/query/partner-preferences";
import { friendlyErrorMessage } from "@vsolve/query";
import { useTranslator, Card, ErrorState, formatDate, Skeleton, useT } from "@vsolve/ui";
import {
  AlertTriangle,
  ArrowLeft,
  Building,
  CheckCircle2,
  Clock,
  CreditCard,
  Eye,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  Info,
  Lock,
  MapPin,
  Phone,
  RefreshCw,
  Shield,
  ShieldCheck,
  UserCheck,
} from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";

import { trackLabelKey } from "@/features/application/model/status";
import { formatBytes } from "@/features/application/model/upload";
import { usePartnerApplication } from "@/features/application/queries";
import { usePartnerDocumentAccess } from "@/features/application/upload-queries";
import {
  PARTNER_SUPPORT_HOURS,
  PARTNER_SUPPORT_PHONE,
  PARTNER_SUPPORT_PHONE_DISPLAY,
} from "@/features/support/contact";
import { usePartnerProfile } from "../queries";

function Page({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto w-full max-w-3xl lg:max-w-5xl xl:max-w-6xl px-4 py-5 sm:px-6 lg:px-8 sm:py-8">
      <div className="flex flex-col gap-5 sm:gap-6">{children}</div>
    </main>
  );
}

function documentKindMeta(kind: string): {
  title: string;
  subtitle: string;
  Icon: typeof CreditCard;
  colorClass: string;
  iconBg: string;
} {
  switch (kind) {
    case "GOVERNMENT_ID":
      return {
        title: "Government Photo Identification",
        subtitle: "Aadhaar Card, PAN Card, or Passport",
        Icon: CreditCard,
        colorClass: "text-blue-600",
        iconBg: "bg-blue-50 border-blue-100/80",
      };
    case "ADDRESS_PROOF":
      return {
        title: "Proof of Operating Address",
        subtitle: "Electricity bill, lease agreement, or property document",
        Icon: MapPin,
        colorClass: "text-amber-600",
        iconBg: "bg-amber-50 border-amber-100/80",
      };
    case "BANK":
      return {
        title: "Bank Passbook / Cancelled Cheque",
        subtitle: "Verified account for automated payout disbursement",
        Icon: Building,
        colorClass: "text-emerald-600",
        iconBg: "bg-emerald-50 border-emerald-100/80",
      };
    case "TAX":
      return {
        title: "Tax & GST Registration",
        subtitle: "GSTIN certificate or commercial tax registration",
        Icon: FileSpreadsheet,
        colorClass: "text-purple-600",
        iconBg: "bg-purple-50 border-purple-100/80",
      };
    case "BACKGROUND_CHECK":
      return {
        title: "Police Verification Clearance",
        subtitle: "Jurisdictional police background report",
        Icon: ShieldCheck,
        colorClass: "text-teal-600",
        iconBg: "bg-teal-50 border-teal-100/80",
      };
    default:
      return {
        title: "Trade & Supporting Document",
        subtitle: "Trade license, vocational certification, or credential",
        Icon: FileText,
        colorClass: "text-navy-700",
        iconBg: "bg-navy-50 border-navy-100/80",
      };
  }
}

function purposeLabel(purpose: string): string {
  switch (purpose) {
    case "partner_terms":
      return "V Solve Hub Partner Terms";
    case "privacy_notice":
      return "Partner Privacy Policy & Data Processing Agreement";
    default:
      return purpose.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  }
}

type StatusTone = "good" | "waiting" | "bad" | "neutral";

/** What each application status means to the partner, in their words. Exported for tests. */
export const APPLICATION_STATUS: Record<string, { label: string; tone: StatusTone }> = {
  DRAFT: { label: "Not submitted yet", tone: "neutral" },
  SUBMITTED: { label: "Submitted, waiting for review", tone: "waiting" },
  UNDER_REVIEW: { label: "Being reviewed", tone: "waiting" },
  CHANGES_REQUIRED: { label: "Changes needed", tone: "bad" },
  APPROVED: { label: "Approved", tone: "good" },
  DECLINED: { label: "Not approved", tone: "bad" },
  SUSPENDED: { label: "Suspended", tone: "bad" },
  OFFBOARDED: { label: "Closed", tone: "neutral" },
};

const STATUS_PILL: Record<StatusTone, string> = {
  good: "border-emerald-200 bg-emerald-50 text-emerald-800",
  waiting: "border-amber-200 bg-amber-50 text-amber-800",
  bad: "border-red-200 bg-red-50 text-red-800",
  neutral: "border-line bg-surface-sunken text-text-secondary",
};

const STATUS_TEXT: Record<StatusTone, string> = {
  good: "text-emerald-700",
  waiting: "text-amber-700",
  bad: "text-red-700",
  neutral: "text-text-secondary",
};

export function PartnerDocumentsView() {
  const { locale } = useTranslator();
  const t = useT();
  const applicationQuery = usePartnerApplication();
  const profileQuery = usePartnerProfile();
  const documentAccess = usePartnerDocumentAccess();
  const [viewingDocId, setViewingDocId] = useState<string | null>(null);
  const [docError, setDocError] = useState<{ id: string; message: string } | null>(null);

  async function handleViewDocument(docId: string) {
    setDocError(null);
    setViewingDocId(docId);
    try {
      const response = await documentAccess.mutateAsync(docId);
      if (response.access_url) {
        window.open(response.access_url, "_blank", "noopener,noreferrer");
      } else {
        setDocError({ id: docId, message: "No preview link available for this document." });
      }
    } catch {
      setDocError({ id: docId, message: "Unable to open document. Please try again." });
    } finally {
      setViewingDocId(null);
    }
  }

  if (applicationQuery.isPending || profileQuery.isPending) {
    return (
      <Page>
        <div className="flex items-center gap-2">
          <Skeleton className="h-6 w-28 rounded-lg" />
        </div>
        <Skeleton className="h-36 w-full rounded-2xl" />
        <Skeleton className="h-56 w-full rounded-2xl" />
        <Skeleton className="h-40 w-full rounded-2xl" />
      </Page>
    );
  }

  if (applicationQuery.isError) {
    return (
      <Page>
        <div className="flex items-center">
          <Link
            href="/me"
            className="group inline-flex min-h-11 items-center gap-2 rounded-xl px-2 -ml-2 text-sm font-semibold text-text-secondary hover:text-navy-900 transition-colors"
          >
            <div className="grid h-8 w-8 place-items-center rounded-lg bg-surface border border-line">
              <ArrowLeft className="h-4 w-4" />
            </div>
            <span>Back to Profile</span>
          </Link>
        </div>
        <ErrorState
          title="We could not load your application records"
          message={friendlyErrorMessage(applicationQuery.error)}
          actionLabel={t("common.tryAgain")}
          onAction={() => void applicationQuery.refetch()}
        />
      </Page>
    );
  }

  const app = applicationQuery.data;
  const profile = profileQuery.data;
  const isApproved = app.status === "APPROVED";
  const activeDocuments = app.documents.filter((d) => d.status !== "SUPERSEDED");
  // "Verified" only when there is something verified: an approval with no documents on file
  // must not read as a completed KYC.
  const isVerified = isApproved && activeDocuments.some((d) => d.status === "APPROVED");
  const status = APPLICATION_STATUS[app.status] ?? { label: app.status, tone: "neutral" as const };

  return (
    <Page>
      {/* Top Header & Breadcrumb */}
      <div className="flex items-center justify-between">
        <Link
          href="/me"
          className="group inline-flex min-h-11 items-center gap-2 rounded-xl px-2 -ml-2 text-sm font-semibold text-text-secondary hover:text-navy-900 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-action"
        >
          <div className="grid h-8 w-8 place-items-center rounded-lg bg-surface border border-line group-hover:border-navy-300 transition-colors shadow-2xs">
            <ArrowLeft className="h-4 w-4 text-text-secondary group-hover:text-navy-900" aria-hidden />
          </div>
          <span>Back to Profile</span>
        </Link>

        {isVerified && (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800 shadow-2xs">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" aria-hidden />
            Verified & Compliant
          </span>
        )}
      </div>

      {/* Main Title Banner */}
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold text-navy-900 tracking-tight">
          Application & KYC Documents
        </h1>
        <p className="mt-1 text-sm text-text-secondary">
          Official registration records, identity proofs, and regulatory verification on file.
        </p>
      </div>

      {/* Application Master File Card */}
      <Card className="rounded-2xl border border-line bg-surface p-5 sm:p-6 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-navy-800 to-navy-950 text-white shadow-xs">
              <UserCheck className="h-6 w-6 text-white" aria-hidden />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg font-bold text-navy-900 leading-tight">
                  {app.display_name || profile?.display_name || "Partner Application"}
                </h2>
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${STATUS_PILL[status.tone]}`}
                >
                  {status.tone === "good" ? <CheckCircle2 className="h-3 w-3" /> : null}
                  {status.label}
                </span>
              </div>
              <p className="text-xs text-text-secondary mt-1">
                {t(trackLabelKey(app.track))} • Reference #{app.id.slice(0, 8).toUpperCase()}
              </p>
            </div>
          </div>

          {isApproved ? (
            <div className="flex items-center gap-2 self-start sm:self-center">
              <span className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface-sunken px-3 py-1.5 text-xs font-medium text-navy-900">
                <Lock className="h-3.5 w-3.5 text-text-muted" />
                Locked after approval
              </span>
            </div>
          ) : null}
        </div>

        {/* Timeline Grid */}
        <div className="mt-5 pt-4 border-t border-line/70 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div>
            <p className="font-semibold uppercase tracking-wider text-text-muted text-[10px]">
              Track
            </p>
            <p className="font-bold text-navy-900 mt-0.5">{t(trackLabelKey(app.track))}</p>
          </div>
          <div>
            <p className="font-semibold uppercase tracking-wider text-text-muted text-[10px]">
              Experience
            </p>
            <p className="font-bold text-navy-900 mt-0.5">
              {experienceLabel(app, locale) || "—"}
            </p>
          </div>
          <div>
            <p className="font-semibold uppercase tracking-wider text-text-muted text-[10px]">
              Created
            </p>
            <p className="font-bold text-navy-900 mt-0.5">{formatDate(app.created_at)}</p>
          </div>
          <div>
            <p className="font-semibold uppercase tracking-wider text-text-muted text-[10px]">
              Status
            </p>
            <p className={`font-bold mt-0.5 ${STATUS_TEXT[status.tone]}`}>{status.label}</p>
          </div>
        </div>
      </Card>

      {/* Uploaded Verification Documents Section */}
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="grid h-8 w-8 place-items-center rounded-lg bg-blue-50 text-blue-700 border border-blue-100">
              <FileCheck2 className="h-4 w-4" aria-hidden />
            </div>
            <div>
              <h2 className="text-base font-bold text-navy-900 leading-tight">
                Documents ({activeDocuments.length})
              </h2>
              <p className="text-xs text-text-secondary">
                Stored securely and checked by Operations
              </p>
            </div>
          </div>
        </div>

        {activeDocuments.length === 0 ? (
          <Card className="rounded-2xl border border-dashed border-line bg-surface p-8 text-center">
            <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-surface-sunken text-text-muted">
              <FileText className="h-6 w-6" />
            </div>
            <h3 className="mt-3 text-sm font-bold text-navy-900">No documents on file</h3>
            <p className="mt-1 text-xs text-text-secondary max-w-sm mx-auto">
              No verification documents have been uploaded to this account yet.
            </p>
          </Card>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {activeDocuments.map((doc) => {
              const meta = documentKindMeta(doc.kind);
              const Icon = meta.Icon;
              const isDocApproved = doc.status === "APPROVED";
              const isDocPending = doc.status === "PENDING";
              const isDocRejected = doc.status === "REJECTED";

              return (
                <Card
                  key={doc.id}
                  className="rounded-2xl border border-line bg-surface p-5 shadow-xs transition-shadow hover:shadow-sm"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                    <div className="flex items-start gap-3.5 min-w-0">
                      <div
                        className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl border ${meta.iconBg}`}
                      >
                        <Icon className={`h-5 w-5 ${meta.colorClass}`} aria-hidden />
                      </div>

                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-sm font-bold text-navy-900 leading-tight">
                            {meta.title}
                          </h3>

                          {isDocApproved && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                              <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                              Approved
                            </span>
                          )}

                          {isDocPending && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                              <Clock className="h-3 w-3 text-amber-600" />
                              Under Review
                            </span>
                          )}

                          {isDocRejected && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-800">
                              <AlertTriangle className="h-3 w-3 text-rose-600" />
                              Rejected
                            </span>
                          )}
                        </div>

                        <p className="text-xs text-text-secondary mt-1">{meta.subtitle}</p>

                        {/* File Details Tag Row */}
                        <div className="mt-2.5 flex items-center gap-3 text-[11px] text-text-muted flex-wrap">
                          <span>Uploaded: {formatDate(doc.uploaded_at)}</span>
                          <span>•</span>
                          <span>Format: {doc.content_type.split("/")[1]?.toUpperCase() || "DOC"}</span>
                          <span>•</span>
                          <span>Size: {formatBytes(doc.size_bytes)}</span>
                          {doc.scan_status === "CLEAN" && (
                            <>
                              <span>•</span>
                              <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                                <ShieldCheck className="h-3 w-3 text-emerald-600" />
                                Scanned & Secure
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 self-start sm:self-center flex-wrap">
                      <button
                        type="button"
                        onClick={() => handleViewDocument(doc.id)}
                        disabled={viewingDocId === doc.id}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-bold text-navy-900 hover:bg-surface-sunken hover:border-navy-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-action transition-all shadow-2xs active:scale-95 cursor-pointer disabled:opacity-60"
                        aria-label={`View ${meta.title}`}
                      >
                        {viewingDocId === doc.id ? (
                          <RefreshCw className="h-3.5 w-3.5 animate-spin text-navy-700" aria-hidden />
                        ) : (
                          <Eye className="h-3.5 w-3.5 text-navy-700" aria-hidden />
                        )}
                        <span>{viewingDocId === doc.id ? "Opening..." : "View"}</span>
                      </button>

                      {isDocRejected ? (
                        <Link
                          href="/apply/documents"
                          className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold px-3 py-1.5 text-xs shadow-xs transition active:scale-95"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          <span>Re-upload</span>
                        </Link>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface-sunken px-2.5 py-1 text-[11px] font-semibold text-text-secondary">
                          <Lock className="h-3 w-3 text-text-muted" />
                          Verified on Record
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Document Access Error Note */}
                  {docError?.id === doc.id ? (
                    <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-800 flex items-center gap-2">
                      <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0" aria-hidden />
                      <span>{docError.message}</span>
                    </div>
                  ) : null}

                  {/* Rejection / Review note if needed */}
                  {isDocRejected ? (
                    <div className="mt-3.5 rounded-xl border border-rose-200 bg-rose-50/90 p-3.5 text-xs text-rose-800 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs">
                      <div className="flex items-start gap-2.5">
                        <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" aria-hidden />
                        <div>
                          <strong className="font-bold text-rose-950">Action Required: Document Needs Re-upload</strong>
                          <p className="mt-0.5 text-rose-800 font-medium">
                            {doc.review_reason || "This document could not be verified by Operations. Please re-upload a clear and valid copy."}
                          </p>
                        </div>
                      </div>
                      <Link
                        href="/apply/documents"
                        className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold px-3.5 py-2 text-xs shadow-xs transition active:scale-95"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        <span>Re-upload Document</span>
                      </Link>
                    </div>
                  ) : doc.review_reason ? (
                    <div className="mt-3.5 rounded-xl border border-line/70 bg-surface-sunken p-3 text-xs text-text-secondary flex items-start gap-2">
                      <Info className="h-4 w-4 text-navy-600 shrink-0 mt-0.5" aria-hidden />
                      <div>
                        <strong className="font-semibold text-navy-900">Review Note: </strong>
                        <span>{doc.review_reason}</span>
                      </div>
                    </div>
                  ) : null}
                </Card>
              );
            })}
          </div>
        )}
      </div>

      {/* Platform Legal Consents Card */}
      <Card className="rounded-2xl border border-line bg-surface p-5 shadow-xs">
        <div className="flex items-center gap-3 mb-3.5">
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-purple-50 text-purple-600 border border-purple-100/80">
            <Shield className="h-4 w-4" aria-hidden />
          </div>
          <div>
            <h2 className="text-sm font-bold text-navy-900 leading-tight">
              Signed Agreements & Legal Consents ({app.consents.length})
            </h2>
            <p className="text-xs text-text-secondary mt-0.5">
              Digital contracts and terms acknowledged on this partner profile
            </p>
          </div>
        </div>

        {app.consents.length === 0 ? (
          <p className="text-xs text-text-secondary italic">No legal agreements recorded.</p>
        ) : (
          <div className="overflow-hidden rounded-xl border border-line divide-y divide-line/70">
            {app.consents.map((consent) => (
              <div
                key={consent.id}
                className="flex items-center justify-between p-3.5 bg-surface hover:bg-surface-sunken/50 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" aria-hidden />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-navy-900 truncate">
                      {purposeLabel(consent.purpose)}
                    </p>
                    <p className="text-[11px] text-text-muted mt-0.5">
                      Version {consent.document_version} • Accepted on{" "}
                      {formatDate(consent.accepted_at)}
                    </p>
                  </div>
                </div>

                <span className="shrink-0 text-[10px] font-bold uppercase tracking-wider text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                  Active
                </span>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Document Updates & Partner Helpline Card */}
      <div className="rounded-2xl border border-line bg-surface-sunken/60 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-blue-50 text-blue-700 border border-blue-100">
            <Phone className="h-5 w-5" aria-hidden />
          </div>
          <div>
            <h3 className="text-sm font-bold text-navy-900">Need to update verified documents?</h3>
            <p className="text-xs text-text-secondary mt-0.5 leading-relaxed">
              To renew an expired ID or update bank certificates, contact the Partner Operations
              desk at <strong className="font-semibold">{PARTNER_SUPPORT_PHONE_DISPLAY}</strong> ({PARTNER_SUPPORT_HOURS}).
            </p>
          </div>
        </div>

        <a
          href={`tel:${PARTNER_SUPPORT_PHONE}`}
          className="inline-flex min-h-11 items-center justify-center shrink-0 rounded-xl bg-navy-900 px-5 text-xs font-bold text-white hover:bg-navy-800 transition-colors shadow-xs"
        >
          Call Support Desk
        </a>
      </div>
    </Page>
  );
}
