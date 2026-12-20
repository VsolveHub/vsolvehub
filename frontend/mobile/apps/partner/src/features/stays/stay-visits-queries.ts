// Ported from frontend/apps/partner/features/stays/queries.ts.
import { request, type Schemas } from "@vsolve/api-client";
import { getApiClient } from "@vsolve/mobile-core";

export type PortalVisit = Schemas["PartnerStayVisit"];
export const VISIT_FILTER_STATUSES = {
  REQUESTED: "REQUESTED",
  ACCEPTED: "ACCEPTED",
  CLOSED: "DECLINED,CANCELLED,EXPIRED,COMPLETED,NO_SHOW",
} as const;
export type VisitFilter = keyof typeof VISIT_FILTER_STATUSES;
export const VISIT_DECLINE_REASONS = [
  { value: "", labelKey: "stays.visits.noReason" },
  { value: "ROOM_UNAVAILABLE", labelKey: "stays.visitDecline.roomUnavailable" },
  { value: "DATE_MISMATCH", labelKey: "stays.visitDecline.dateMismatch" },
  { value: "ALREADY_OCCUPIED", labelKey: "stays.visitDecline.alreadyOccupied" },
  { value: "OTHER", labelKey: "stays.visitDecline.other" },
] as const;
export type VisitReason = (typeof VISIT_DECLINE_REASONS)[number]["value"];

export function fetchVisitsPage(status: string, cursor?: string) {
  return request(() => getApiClient().GET<Schemas["PartnerStayVisitPage"]>("/api/v1/partner/stays/visits", { params: { query: { status, cursor } } }));
}
export function updateVisit(id: string, action: "accept" | "decline", reason: VisitReason = "", note = "") {
  return request(() => getApiClient().POST<PortalVisit>("/api/v1/partner/stays/visits/{visit_id}/{action}", { params: { path: { visit_id: id, action } }, body: { reason, note } }));
}
export function bookVisitRoom(roomId: string, visitId: string, dates: import('./queries').BookingBody) {
  return request(() => getApiClient().POST<Schemas["Room"]>("/api/v1/partner/stays/rooms/{room_id}/{action}", { params: { path: { room_id: roomId, action: "book" } }, body: { ...dates, visit_id: visitId } }));
}
