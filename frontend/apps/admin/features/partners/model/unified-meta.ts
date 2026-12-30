import type { Schemas } from "@vsolve/api-client";

import type { ApplicantTrack } from "@/features/partner-review/queries";
import { employerChecklistComplete } from "@/features/partner-review/view/employer-review-panel";

export type ApplicationDetail = Schemas["OperationsPartnerApplicationDetail"];

export const IN_REVIEW_STATUS_SET = new Set(["SUBMITTED", "UNDER_REVIEW", "CHANGES_REQUIRED"]);

export const STATUS_LABELS: Record<string, string> = {
  DRAFT: "Draft",
  SUBMITTED: "Submitted",
  UNDER_REVIEW: "Under review",
  CHANGES_REQUIRED: "Changes requested",
  APPROVED: "Approved",
  DECLINED: "Declined",
  SUSPENDED: "Suspended",
  OFFBOARDED: "Offboarded",
};

export const STATUS_TONES: Record<
  string,
  "info" | "warning" | "success" | "danger" | "neutral"
> = {
  DRAFT: "neutral",
  SUBMITTED: "info",
  UNDER_REVIEW: "warning",
  CHANGES_REQUIRED: "warning",
  APPROVED: "success",
  DECLINED: "danger",
  SUSPENDED: "danger",
  OFFBOARDED: "neutral",
};

export const TRACK_BADGE: Record<ApplicantTrack, string> = {
  SERVICES: "Technician",
  STAY_HOST: "Property host",
  RENTAL_OWNER: "Rental owner",
  EMPLOYER: "Employer",
  RIDE_CAPTAIN: "Ride captain",
  SHARED_DRIVER: "Car owner",
};

export const TRACK_OPTIONS: { value: ApplicantTrack; label: string }[] = [
  { value: "SERVICES", label: "Technicians" },
  { value: "STAY_HOST", label: "Property hosts" },
  { value: "RENTAL_OWNER", label: "Rental owners" },
  { value: "EMPLOYER", label: "Employers" },
  { value: "RIDE_CAPTAIN", label: "Ride captains" },
  { value: "SHARED_DRIVER", label: "Car owners" },
];

export const ALL_DIRECTORY_STATUSES = [
  "DRAFT",
  "SUBMITTED",
  "UNDER_REVIEW",
  "CHANGES_REQUIRED",
  "APPROVED",
  "DECLINED",
  "SUSPENDED",
  "OFFBOARDED",
] as const;

export function getInitials(displayName: string): string {
  const words = displayName.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "P";
  return words
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? "")
    .join("");
}

export function formatIstShort(iso: string | null | undefined): string {
  if (!iso) return "Not yet";
  return new Intl.DateTimeFormat("en-IN", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  }).format(new Date(iso));
}

export function formatIstDateTime(iso: string | null | undefined): string {
  if (!iso) return "Not yet";
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  }).format(new Date(iso));
}

export interface ApplicationReadiness {
  hasDocuments: boolean;
  hasGovIdApproved: boolean;
  approvedDocsCount: number;
  pendingDocsCount: number;
  rejectedDocsCount: number;
  totalDocsCount: number;
  allRequiredApproved: boolean;
  checklistDone: boolean;
  employerPassedCount: number;
  employerTotalCount: number;
  isZeroAreaServices: boolean;
  areasCount: number;
  consentsCount: number;
  readyToApprove: boolean;
}

export function computeApplicationReadiness(application: ApplicationDetail): ApplicationReadiness {
  const nonSuperseded = application.documents.filter((doc) => doc.status !== "SUPERSEDED");
  const approvedDocs = nonSuperseded.filter((doc) => doc.status === "APPROVED");
  const pendingDocs = nonSuperseded.filter((doc) => doc.status === "PENDING");
  const rejectedDocs = nonSuperseded.filter((doc) => doc.status === "REJECTED");

  const hasDocuments = nonSuperseded.length > 0;
  const hasGovIdApproved =
    !hasDocuments ||
    nonSuperseded.some((doc) => doc.kind === "GOVERNMENT_ID" && doc.status === "APPROVED");
  const allRequiredApproved =
    hasDocuments &&
    hasGovIdApproved &&
    pendingDocs.length === 0 &&
    rejectedDocs.length === 0 &&
    approvedDocs.length === nonSuperseded.length;

  const employerChecks = application.employer_checks ?? [];
  const checklistDone =
    application.track !== "EMPLOYER" || employerChecklistComplete(application);
  const isZeroAreaServices =
    application.track === "SERVICES" && application.service_area_ids.length === 0;

  return {
    hasDocuments,
    hasGovIdApproved,
    approvedDocsCount: approvedDocs.length,
    pendingDocsCount: pendingDocs.length,
    rejectedDocsCount: rejectedDocs.length,
    totalDocsCount: nonSuperseded.length,
    allRequiredApproved,
    checklistDone,
    employerPassedCount: employerChecks.filter((c) => c.result === "PASS").length,
    employerTotalCount: employerChecks.length,
    isZeroAreaServices,
    areasCount: application.service_area_ids.length,
    consentsCount: (application.consents ?? []).length,
    readyToApprove: allRequiredApproved && checklistDone && !isZeroAreaServices,
  };
}
