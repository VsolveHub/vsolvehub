import type { EnquirySummary } from "@/features/enquiry/queries";

export interface MissedOffer {
  readonly id: string;
  readonly href: string;
  readonly service: string;
  readonly area: string | null;
  /** The day the offer's answer window ended (falls back to the day the customer asked for). */
  readonly whenIso: string | null;
  /** "expired": the time ran out. "cancelled": the customer cancelled. "passed": it went to someone else / was pulled back. */
  readonly outcome: "expired" | "passed" | "cancelled";
}

/**
 * Enquiries the partner never took: EXPIRED (ran out of time) or WITHDRAWN (went to someone else).
 * DECLINED is the partner's own answer, so it is not "missed". Read-only, newest first.
 */
export function toMissedOffers(enquiries: readonly EnquirySummary[]): MissedOffer[] {
  return enquiries
    .filter((enquiry) => enquiry.status === "EXPIRED" || enquiry.status === "WITHDRAWN")
    .map((enquiry): MissedOffer => ({
      id: enquiry.id,
      href: `/work/enquiries/${enquiry.id}`,
      service: enquiry.service_name,
      area: enquiry.approximate_area.trim() || null,
      whenIso: enquiry.responds_by || enquiry.requested_start || null,
      outcome:
        enquiry.status === "EXPIRED"
          ? "expired"
          : enquiry.requirement_status === "CLOSED_CANCELLED"
            ? "cancelled"
            : "passed",
    }))
    .sort((a, b) => (b.whenIso ?? "").localeCompare(a.whenIso ?? ""));
}
