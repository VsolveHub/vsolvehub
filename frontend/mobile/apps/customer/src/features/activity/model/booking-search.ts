// Ported from frontend/apps/customer/features/activity/model/booking-search.ts
import type { BookingGroup } from "@/features/bookings/queries";
import { GROUP_STATUS_LABELS } from "@/features/bookings/model/group-status";
import type { EngagementRowView } from "@/features/engagement/adapters";
import { ENGAGEMENT_STATUS } from "@/features/engagement/model/engagement-status";
import type { RentalBooking } from "@/features/rentals/model";
import type { RequestRowView } from "@/features/requirement/adapters";
import type { StayEnquiry, StayReservation, StayVisit } from "@/features/stays/queries";
import { normalizeSearchText } from "@/lib/search-text";

/**
 * Client-side matching for the Bookings hub search field.
 *
 * The page already holds the list; this only decides which of those rows stay
 * visible. There is no second fetch and no reordering — a match keeps its
 * original section and its original place in that section.
 */

export type SearchableBooking =
  | { kind: "group"; group: BookingGroup }
  | { kind: "request"; row: RequestRowView }
  | { kind: "engagement"; row: EngagementRowView }
  | { kind: "rental"; booking: RentalBooking }
  | { kind: "stay-enquiry"; enquiry: StayEnquiry }
  | { kind: "stay-visit"; visit: StayVisit }
  | { kind: "stay-reservation"; reservation: StayReservation };

/**
 * The query in the same shape as the text it is matched against: punctuation gone,
 * "a c" joined, lowercase. So "VSH-1234" and "vsh 1234" find the same booking, and a
 * full stop a speech engine adds to "cleaning." does not stop it matching.
 */
export function normalizeBookingSearch(query: string): string {
  return normalizeSearchText(query);
}

export function matchesBookingSearch(haystack: string, query: string): boolean {
  const normalised = normalizeBookingSearch(query);
  if (normalised === "") return true;

  const hay = normalizeSearchText(haystack);
  if (hay.includes(normalised)) return true;

  return normalised.split(" ").every((token) => token.length > 0 && hay.includes(token));
}

function parts(...values: (string | null | undefined)[]): string {
  return values
    .filter((value): value is string => typeof value === "string" && value.trim() !== "")
    .join(" ");
}

function slugAsWords(slug: string): string {
  return slug.replace(/[-_./]/g, " ");
}

export function groupSearchHaystack(group: BookingGroup): string {
  const lineBits = group.units.flatMap((unit) =>
    unit.lines.flatMap((line) => [line.label, line.code, slugAsWords(line.code)]),
  );
  const unitBits = group.units.flatMap((unit) => [
    unit.id,
    unit.booking_id,
    unit.professional?.display_name,
    unit.professional?.headline,
  ]);

  return parts(
    group.id,
    group.checkout_id,
    group.order_id,
    GROUP_STATUS_LABELS[group.status],
    group.status,
    ...lineBits,
    ...unitBits,
  );
}

export function requestSearchHaystack(row: RequestRowView): string {
  return parts(
    row.id,
    row.title,
    row.status,
    row.lifecycleExplanation,
    row.categorySlug,
    row.categorySlug ? slugAsWords(row.categorySlug) : null,
  );
}

export function engagementSearchHaystack(row: EngagementRowView): string {
  return parts(
    row.engagementId,
    row.requirementId,
    row.serviceName,
    row.serviceSlug,
    row.serviceSlug ? slugAsWords(row.serviceSlug) : null,
    row.activeStageLabel,
    row.status,
    ENGAGEMENT_STATUS[row.status]?.label,
  );
}

export function rentalSearchHaystack(booking: RentalBooking): string {
  return parts(
    booking.id,
    booking.asset?.title,
    booking.asset?.partner_name,
    booking.asset?.location_text,
    booking.status,
    slugAsWords(booking.status ?? ""),
    "rental",
  );
}

function staySearchHaystack(
  row: { id: string; property_title?: string | null; unit_name?: string | null; status?: string | null },
  host: string | null | undefined,
  kind: string,
): string {
  return parts(row.id, row.property_title, row.unit_name, host, row.status, "stay", kind);
}

export function searchableBookingMatches(item: SearchableBooking, query: string): boolean {
  switch (item.kind) {
    case "group":
      return matchesBookingSearch(groupSearchHaystack(item.group), query);
    case "engagement":
      return matchesBookingSearch(engagementSearchHaystack(item.row), query);
    case "request":
      return matchesBookingSearch(requestSearchHaystack(item.row), query);
    case "rental":
      return matchesBookingSearch(rentalSearchHaystack(item.booking), query);
    case "stay-enquiry":
      return matchesBookingSearch(staySearchHaystack(item.enquiry, item.enquiry.host_name, "enquiry"), query);
    case "stay-visit":
      return matchesBookingSearch(staySearchHaystack(item.visit, item.visit.host_name, "visit"), query);
    case "stay-reservation":
      return matchesBookingSearch(staySearchHaystack(item.reservation, null, "reservation"), query);
  }
}

export function filterBookingsBySearch<T extends SearchableBooking>(
  items: readonly T[],
  query: string,
): T[] {
  if (normalizeBookingSearch(query) === "") return [...items];
  return items.filter((item) => searchableBookingMatches(item, query));
}
