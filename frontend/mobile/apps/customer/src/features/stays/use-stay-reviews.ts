import { useRestOfList } from "@vsolve/query/native";

import type { StayProperty } from "./model";
import { fetchStayReviewsPage } from "./queries";

/**
 * A property's reviews: the newest come with the page, older ones load on request.
 *
 * The heading counts and averages every published review, which only the server can do; the rows on
 * screen are at most one page of them.
 */
export function useStayReviews(property: StayProperty) {
  const rows = property.reviews ?? [];
  const count = property.review_count ?? rows.length;
  const list = useRestOfList(["stay-property-reviews", property.id], { rows, total: count }, (cursor) =>
    fetchStayReviewsPage(property.id, cursor),
  );
  const heading =
    property.average_rating != null && count > 0
      ? `${Number(property.average_rating).toFixed(1)} · ${count} Review${count === 1 ? "" : "s"}`
      : "Guest Reviews";
  return { ...list, heading };
}
