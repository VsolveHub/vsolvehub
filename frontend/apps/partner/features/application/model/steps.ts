import { isListingTrack } from "@vsolve/query/partner-work";

/**
 * The onboarding step sequence.
 *
 * One list, imported by both the shell's navigation and the editor's
 * "Save and continue". They were previously separate concerns — the nav had the
 * order and the editor had none — which is exactly how a button labelled
 * "continue" ended up not continuing: nothing in the editor knew what came next,
 * so it silently did half of what it said.
 *
 * Keeping the order here also means adding or reordering a step is one edit
 * rather than two that can disagree.
 */

export interface ApplicationStep {
  href: string;
  /** A catalogue key (`@vsolve/ui` `useT`), not the label itself — resolve with `t(labelKey)`. */
  labelKey: string;
}

/**
 * Team and project work's details: part of the Work step, shown only when such work is picked.
 * Not a step of its own in the sequence, so progress and Back treat it as Work.
 */
export const WORK_DETAILS_HREF = "/apply/work/details";

export const APPLICATION_STEPS: readonly ApplicationStep[] = [
  { href: "/apply", labelKey: "apply.steps.overview" },
  { href: "/apply/about", labelKey: "apply.steps.about" },
  // Trades, job types and service areas on one screen: the server validates them together.
  { href: "/apply/work", labelKey: "apply.steps.work" },
  // Its own step so it cannot be scrolled past under a long list of trades.
  { href: "/apply/areas", labelKey: "apply.steps.areas" },
  { href: "/apply/schedule", labelKey: "apply.steps.schedule" },
  { href: "/apply/documents", labelKey: "apply.steps.documents" },
  // The agreements are accepted on the screen that sends the application.
  { href: "/apply/review", labelKey: "apply.steps.review" },
] as const;

/**
 * What the partner signed up to do, as the server records it on the application.
 *
 * `STAY_HOST` lists a property, `RENTAL_OWNER` lists items for rent and `EMPLOYER`
 * hires staff. Trades, service areas and working hours describe travelling to a
 * customer, so none of the three sees those steps.
 */
export type { ApplicationTrack } from "@vsolve/query/partner-work";

const LISTING_STEPS = new Set(["/apply", "/apply/about", "/apply/documents", "/apply/review"]);

/** Who an employer hires for. Empty until they choose. */
export type HiringAs = "INDIVIDUAL" | "BUSINESS";

const OVERVIEW: ApplicationStep = { href: "/apply", labelKey: "apply.steps.overview" };
const HIRING_AS: ApplicationStep = { href: "/apply/hiring-as", labelKey: "apply.steps.hiringAs" };
const DOCUMENTS: ApplicationStep = { href: "/apply/documents", labelKey: "apply.steps.documents" };
const REVIEW: ApplicationStep = { href: "/apply/review", labelKey: "apply.steps.review" };

/**
 * An employer first says who is hiring, and what they are asked next follows from it. Each is its
 * own list, so `APPLICATION_STEPS` stays exactly the services path. Before a choice, only the
 * overview and the choice show: what comes after depends on it.
 */
const EMPLOYER_UNCHOSEN_STEPS: readonly ApplicationStep[] = [OVERVIEW, HIRING_AS];
const EMPLOYER_INDIVIDUAL_STEPS: readonly ApplicationStep[] = [
  OVERVIEW,
  HIRING_AS,
  { href: "/apply/employer/about", labelKey: "apply.steps.employerAbout" },
  DOCUMENTS,
  REVIEW,
];
const EMPLOYER_BUSINESS_STEPS: readonly ApplicationStep[] = [
  OVERVIEW,
  HIRING_AS,
  { href: "/apply/employer/business", labelKey: "apply.steps.employerBusiness" },
  { href: "/apply/employer/contact", labelKey: "apply.steps.employerContact" },
  DOCUMENTS,
  REVIEW,
];

/** Stays, rentals and hiring share the short application. Services walk the full list. */
export { isListingTrack };

/**
 * The step sequence for this partner. Every caller goes through here, never the constant.
 * `hiringAs` only matters to an employer.
 */
export function applicationSteps(
  track?: string | null,
  hiringAs?: string | null,
): readonly ApplicationStep[] {
  if (track === "EMPLOYER") {
    if (hiringAs === "INDIVIDUAL") return EMPLOYER_INDIVIDUAL_STEPS;
    if (hiringAs === "BUSINESS") return EMPLOYER_BUSINESS_STEPS;
    return EMPLOYER_UNCHOSEN_STEPS;
  }
  return isListingTrack(track)
    ? APPLICATION_STEPS.filter((step) => LISTING_STEPS.has(step.href))
    : APPLICATION_STEPS;
}

/**
 * Which step a path is on, or -1.
 *
 * Compared exactly rather than by prefix: `/apply` is a prefix of every other
 * step, so a `startsWith` check would report the overview for all of them. A
 * trailing slash is tolerated because Next can produce either form.
 */
/**
 * A draft nobody has touched yet. The server creates one, on the Services track, the first time
 * a signed-in partner's application is read, so "no application" never actually happens; every
 * choice or edit raises the version. Until then the partner has not chosen how to join, and is
 * shown the choice rather than dropped into the Services steps.
 */
export function isUnchosenDraft(application: { status: string; version: number } | null | undefined): boolean {
  return application?.status === "DRAFT" && application.version === 1;
}

/**
 * Where a partner goes first once they have chosen how to join. An employer starts by saying who
 * is hiring; everyone else starts with who they are.
 */
export function firstStepHref(track: string): string {
  return track === "EMPLOYER" ? "/apply/hiring-as" : "/apply/about";
}

/** The ways to join offered on the first screen. */
export type StartTrack = "SERVICES" | "STAY_HOST" | "RENTAL_OWNER" | "EMPLOYER";

const AFTER_APPROVAL: Record<StartTrack, string> = {
  SERVICES: "apply.overview.preview.after.services",
  STAY_HOST: "apply.overview.preview.after.stays",
  RENTAL_OWNER: "apply.overview.preview.after.rentals",
  EMPLOYER: "apply.overview.preview.after.employer",
};

/**
 * What the first screen shows once a way of joining is picked: the same steps the application
 * will walk (without the overview), roughly how long, and what approval leads to.
 */
export function trackPreview(track: StartTrack): {
  steps: readonly ApplicationStep[];
  timeKey: string;
  afterKey: string;
} {
  return {
    steps:
      track === "EMPLOYER"
        ? // Who is hiring comes first and decides the rest, so the preview names the one
          // "your details" stage that follows rather than either path.
          [HIRING_AS, { href: "/apply/employer", labelKey: "apply.steps.employerDetails" }, DOCUMENTS, REVIEW]
        : applicationSteps(track).filter((step) => step.href !== "/apply"),
    timeKey: isListingTrack(track)
      ? "apply.overview.preview.time.listing"
      : "apply.overview.preview.time.services",
    afterKey: AFTER_APPROVAL[track],
  };
}

export function stepIndexOf(
  pathname: string,
  track?: string | null,
  hiringAs?: string | null,
): number {
  return applicationSteps(track, hiringAs).findIndex((step) => step.href === normalise(pathname));
}

function normalise(pathname: string): string {
  const trimmed =
    pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
  return trimmed === WORK_DETAILS_HREF ? "/apply/work" : trimmed;
}

/** The step after `pathname`, or null at the end of the sequence or off it. */
export function nextStep(
  pathname: string,
  track?: string | null,
  hiringAs?: string | null,
): ApplicationStep | null {
  const index = stepIndexOf(pathname, track, hiringAs);
  if (index === -1) return null;
  return applicationSteps(track, hiringAs)[index + 1] ?? null;
}
