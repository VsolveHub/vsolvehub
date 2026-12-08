// Ported from frontend/apps/partner/features/stays/queries.ts (Home reads all actionable pages).
import { request, type paths, type Schemas } from "@vsolve/api-client";
import { getApiClient } from "@vsolve/mobile-core";
import { cursorFromNextUrl } from "@vsolve/query/native";

type EnquiryPage = paths["/api/v1/partner/stays/enquiries"]["get"]["responses"][200]["content"]["application/json"];
type VisitPage = paths["/api/v1/partner/stays/visits"]["get"]["responses"][200]["content"]["application/json"];
type ReservationPage = paths["/api/v1/partner/stays/reservations"]["get"]["responses"][200]["content"]["application/json"];

export async function readHomePages<T>(read: (cursor?: string) => Promise<{ results: T[]; next?: string | null }>): Promise<T[]> {
  const rows: T[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;
  do {
    const page = await read(cursor);
    rows.push(...page.results);
    cursor = cursorFromNextUrl(page.next ?? null) ?? undefined;
    if (cursor && seen.has(cursor)) throw new Error("The next page repeated. Please try again.");
    if (cursor) seen.add(cursor);
  } while (cursor);
  return rows;
}
export function fetchStayHomeSummary() {
  return request(() => getApiClient().GET<Schemas["HostStaySummary"]>("/api/v1/partner/stays/summary"));
}
export function fetchStayHomeEnquiries() {
  return readHomePages(cursor => request(() => getApiClient().GET<EnquiryPage>("/api/v1/partner/stays/enquiries", { params: { query: { cursor, status: "SUBMITTED,CONFIRMED" } } })));
}
export function fetchStayHomeVisits() {
  return readHomePages(cursor => request(() => getApiClient().GET<VisitPage>("/api/v1/partner/stays/visits", { params: { query: { cursor, status: "REQUESTED,ACCEPTED" } } })));
}
export function fetchStayHomeReservations() {
  return readHomePages(cursor => request(() => getApiClient().GET<ReservationPage>("/api/v1/partner/stays/reservations", { params: { query: { cursor, status: "CONFIRMED,CHECKED_IN" } } })));
}
