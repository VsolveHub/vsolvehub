import { hasLiveWorkRequests } from "@vsolve/query/partner-work-picker";
import type { Schemas } from "@vsolve/api-client";
import {
  isServiceAreaRequirementMet,
  isWorkingHoursRequirementMet,
} from "@vsolve/query";

import { employerStepFor, hiringAsOf, type EmployerStepHref } from "./employer";
import { documentLabelKey, isDocumentRejected } from "./status";
import { isListingTrack } from "./steps";

/**
 * What is still missing before an application can be submitted.
 *
 * This is a *presentation* of readiness, not a gate. Django decides whether a
 * submission is accepted, and it may refuse for reasons the client cannot see —
 * a skill that was deactivated, a service area closed to new Partners. So this
 * never blocks the submit button on its own; it tells the Partner what to expect
 * and gives them somewhere to go.
 *
 * The distinction matters because getting it backwards produces the worst
 * failure mode in onboarding: a client-side rule that is stricter than the
 * server's, trapping someone who has actually finished.
 */

type Application = Schemas["PartnerApplication"];
type DocumentKind = Schemas["PartnerDocumentKindEnum"];
type Schedule = Schemas["PartnerSchedule"];

export type RequirementCode =
  | "DISPLAY_NAME"
  | "HIRING_AS"
  | "EMPLOYER_ABOUT"
  | "EMPLOYER_BUSINESS"
  | "EMPLOYER_CONTACT"
  | "EXPERIENCE_YEARS"
  | "SKILLS"
  | "SERVICE_AREAS"
  | "SERVICES"
  | "WORKING_HOURS"
  | "SCHEDULED_CONSENT"
  | "GOVERNMENT_ID"
  | "ADDRESS_PROOF"
  | "SELFIE"
  | "BUSINESS_PROOF"
  | "AUTHORIZATION_LETTER"
  | "CONSENTS";

export interface Requirement {
  code: RequirementCode;
  /** A catalogue key (`@vsolve/ui` `useT`), not the label itself — resolve with `t(labelKey)`. */
  labelKey: string;
  /** Route to the step that satisfies it, so the summary is actionable. */
  href: string;
  isMet: boolean;
}

/**
 * The requirement each document kind satisfies.
 *
 * Which kinds are *required* and which are *offered* is the server's answer
 * (`required_document_kinds`, `offered_document_kinds`), never a list kept here: a copy here once
 * demanded proof of address that Django does not require, and blocked applicants who had finished.
 */
const DOCUMENT_REQUIREMENT_CODES: Partial<Record<DocumentKind, RequirementCode>> = {
  GOVERNMENT_ID: "GOVERNMENT_ID",
  ADDRESS_PROOF: "ADDRESS_PROOF",
  SELFIE: "SELFIE",
  BUSINESS_PROOF: "BUSINESS_PROOF",
  AUTHORIZATION_LETTER: "AUTHORIZATION_LETTER",
};

/**
 * The document slots to show. Before an application exists there is no answer to read, so the two
 * every non-employer track has always offered stand in until the first save.
 */
export function offeredDocumentKinds(application: Application | null): readonly DocumentKind[] {
  return application?.offered_document_kinds ?? ["GOVERNMENT_ID", "ADDRESS_PROOF"];
}

const EMPLOYER_STEP_REQUIREMENTS: Record<
  EmployerStepHref,
  { code: RequirementCode; labelKey: string }
> = {
  "/apply/hiring-as": { code: "HIRING_AS", labelKey: "apply.steps.hiringAs" },
  "/apply/employer/about": { code: "EMPLOYER_ABOUT", labelKey: "apply.steps.employerAbout" },
  "/apply/employer/business": { code: "EMPLOYER_BUSINESS", labelKey: "apply.steps.employerBusiness" },
  "/apply/employer/contact": { code: "EMPLOYER_CONTACT", labelKey: "apply.steps.employerContact" },
};

/**
 * What an employer still has to give, one requirement per screen they are walked through.
 *
 * Whether anything is missing is the server's `employer.missing_fields`; this only groups it by
 * the screen that asks for it, so each step is "done" exactly when the server has nothing left to
 * ask on it. Before the application exists, or before they choose, only the choice is asked.
 */
function employerRequirements(application: Application | null): Requirement[] {
  const hiringAs = hiringAsOf(application?.employer);
  const missing = application?.employer?.missing_fields ?? ["hiring_as"];
  const screens: EmployerStepHref[] =
    hiringAs === "INDIVIDUAL"
      ? ["/apply/hiring-as", "/apply/employer/about"]
      : hiringAs === "BUSINESS"
        ? ["/apply/hiring-as", "/apply/employer/business", "/apply/employer/contact"]
        : ["/apply/hiring-as"];
  return screens.map((href) => ({
    ...EMPLOYER_STEP_REQUIREMENTS[href],
    href,
    isMet: !missing.some((field) => employerStepFor(field, hiringAs) === href),
  }));
}

/**
 * A document counts when it exists and has not been rejected.
 *
 * `PENDING` counts: the Partner has done their part and is waiting for a review
 * they do not control. Treating pending as missing would tell someone to
 * re-upload a document that is sitting in a queue.
 *
 * `SUPERSEDED` does not count — a newer version replaced it, and that newer
 * version is the one in this list carrying its own status.
 */
function hasUsableDocument(application: Application | null, kind: DocumentKind): boolean {
  if (application === null) return false;
  return application.documents.some(
    (document) =>
      document.kind === kind &&
      (document.status === "PENDING" || document.status === "APPROVED"),
  );
}

/** Requests the reviewer has not dismissed: the server ignores "Not valid" ones at submit too. */
function openAreaRequestCount(
  application: { area_requests?: readonly { status: string }[] } | null | undefined,
): number {
  return (application?.area_requests ?? []).filter((r) => r.status !== "NOT_VALID").length;
}

/**
 * Takes `null` for the applicant who has not started.
 *
 * `GET /api/v1/partner/application/` answers 404 before an application exists,
 * and that is a state rather than a failure — so every caller already holds
 * `Application | null`. Widening here means "what does an application need?" has
 * one answer whether or not there is one yet, and every requirement is simply
 * unmet.
 *
 * The alternative was for callers to special-case `null` themselves, which
 * `stepProgress` did briefly and got wrong: with an empty list to group, every
 * step looked like it collected nothing, so a brand-new applicant's progress bar
 * reported "everything is filled in".
 */
export function requirements(
  application: Application | null,
  availability?: Schedule | null,
): Requirement[] {
  const isEmployer = application?.track === "EMPLOYER";
  const list: Requirement[] = [
    // An employer's name is asked on their own screens, with the rest of who is hiring.
    ...(isEmployer
      ? employerRequirements(application)
      : [
          {
            code: "DISPLAY_NAME" as const,
            labelKey: "apply.requirements.displayName",
            href: "/apply/about",
            isMet: (application?.display_name ?? "").trim().length > 0,
          },
        ]),
    {
      code: "EXPERIENCE_YEARS",
      labelKey: "apply.requirements.experienceYears",
      href: "/apply/about",
      isMet: Boolean(application?.experience_band) || (application?.experience_years ?? 0) > 0,
    },
    // A crew lead or a project firm may have no fixed-price job and so no trade: their team or
    // project work is what they do (contract 1.138.0).
    {
      code: "SKILLS",
      labelKey: "apply.requirements.skills",
      href: "/apply/work",
      isMet:
        (application?.skill_codes.length ?? 0) > 0 ||
        hasLiveWorkRequests(application?.work_requests),
    },
    {
      code: "SERVICES",
      labelKey: "apply.requirements.services",
      href: "/apply/work",
      isMet:
        (application?.service_variant_ids.length ?? 0) > 0 ||
        hasLiveWorkRequests(application?.work_requests),
    },
    {
      code: "SERVICE_AREAS",
      labelKey: "apply.requirements.serviceAreas",
      href: "/apply/areas",
      isMet: isServiceAreaRequirementMet({
        serviceAreaIds: application?.service_area_ids ?? [],
        requestedPostalCodes: application?.requested_postal_codes ?? [],
        areaRequestsCount: openAreaRequestCount(application),
      }),
    },
    {
      code: "WORKING_HOURS",
      labelKey: "apply.requirements.workingHours",
      href: "/apply/schedule",
      isMet: application?.working_hours_required === false || isWorkingHoursRequirementMet({
        serviceAreaIds: application?.service_area_ids ?? [],
        requestedPostalCodes: application?.requested_postal_codes ?? [],
        areaRequestsCount: openAreaRequestCount(application),
        availabilityRules: availability?.rules ?? [],
      }),
    },
    // Scheduled jobs are assigned automatically during the partner's hours, so the server asks
    // for the partner's own agreement before it accepts or approves such an application
    // (contract 1.143.0). Instant-only partners and crew or project work need none.
    {
      code: "SCHEDULED_CONSENT",
      labelKey: "apply.requirements.scheduledConsent",
      href: "/apply/schedule",
      isMet:
        application !== null &&
        (application.working_hours_required !== true || Boolean(application.scheduled_consent_at)),
    },
    ...requiredDocumentKinds(application).map((kind) => ({
      code: DOCUMENT_REQUIREMENT_CODES[kind] ?? "GOVERNMENT_ID",
      labelKey: documentLabelKey(kind),
      href: "/apply/documents",
      isMet: hasUsableDocument(application, kind),
    })),
    {
      code: "CONSENTS",
      labelKey: "apply.requirements.consents",
      href: "/apply/review",
      isMet: application?.consents_complete ?? false,
    },
  ];

  // A stay host, rental owner or employer lists something or hires. Trades, areas and
  // experience are for people who travel to a customer, and the server does not ask a listing
  // track for them.
  if (isListingTrack(application?.track)) {
    return list.filter((requirement) => !SERVICE_ONLY_REQUIREMENTS.has(requirement.code));
  }
  return list;
}

const SERVICE_ONLY_REQUIREMENTS: ReadonlySet<RequirementCode> = new Set([
  "EXPERIENCE_YEARS",
  "SKILLS",
  "SERVICES",
  "SERVICE_AREAS",
  "WORKING_HOURS",
  "SCHEDULED_CONSENT",
]);

/**
 * What the server requires before review. Before an application exists there is no answer to
 * read, so the one kind every track has always needed stands in until the first save.
 */
export function requiredDocumentKinds(application: Application | null): readonly DocumentKind[] {
  return application?.required_document_kinds ?? ["GOVERNMENT_ID"];
}

export function outstandingRequirements(
  application: Application | null,
  availability?: Schedule | null,
): Requirement[] {
  return requirements(application, availability).filter((requirement) => !requirement.isMet);
}

/**
 * Rejected documents the Partner can replace right now.
 *
 * Read from the server's `can_replace`, the same rule the upload endpoint enforces. A rejected
 * document on a declined application is not here: offering a replacement the API refuses is the
 * bug this exists to prevent.
 */
export function replaceableRejectedDocuments(application: Application): Schemas["PartnerDocument"][] {
  return application.documents.filter(
    (document) => document.can_replace && isDocumentRejected(document),
  );
}

/**
 * Whether the application is still the Partner's to edit: a draft, or one sent back for changes.
 * The server's own answer (`can_edit`).
 */
export function isEditable(application: Application): boolean {
  return application.can_edit;
}

/** Whether the Partner may act on the submit button at all. */
export function canSubmit(
  application: Application,
  availability?: Schedule | null,
): boolean {
  return isEditable(application) && outstandingRequirements(application, availability).length === 0;
}
