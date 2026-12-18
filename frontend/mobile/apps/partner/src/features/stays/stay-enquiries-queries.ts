// Ported from frontend/apps/partner/features/stays/queries.ts.
import { request, type Schemas } from "@vsolve/api-client";
import { getApiClient } from "@vsolve/mobile-core";

export type PortalEnquiry = Schemas["PartnerStayEnquiry"];
export const ENQUIRY_FILTER_STATUSES = {
  OPEN: "SUBMITTED,RESPONDED",
  CONFIRMED: "CONFIRMED",
  PAST: "COMPLETED,NO_SHOW",
  CLOSED: "DECLINED,WITHDRAWN,EXPIRED,CANCELLED,COMPLETED,NO_SHOW",
  ALL: "",
} as const;
export type EnquiryFilter = keyof typeof ENQUIRY_FILTER_STATUSES;
export function fetchEnquiriesPage(status: string, cursor?: string) {
  return request(() => getApiClient().GET<Schemas["PartnerStayEnquiryPage"]>("/api/v1/partner/stays/enquiries", { params: { query: { status: status || undefined, cursor } } }));
}
