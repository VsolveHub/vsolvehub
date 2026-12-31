import { request, type Schemas } from "@vsolve/api-client";
import { fetchAllPages, type Page } from "@vsolve/query";

import { getApiClient } from "@/lib/api/browser";

export type OpsRentalAsset = Schemas["OpsRentalAsset"];
export type OpsStayProperty = Schemas["OpsProperty"];
export type ModerationAction = "APPROVE" | "REJECT" | "REMOVE" | "REINSTATE";

export type OpsRentalDisputePhoto = {
  id: string;
  url: string;
};

export type OpsRentalDispute = {
  booking_id: string;
  asset_title: string;
  partner_name: string;
  reason: string;
  deposit_amount_paise: number;
  requested_consume_paise: number;
  consumed_paise: number;
  deposit_status: string;
  awaiting_decision: boolean;
  photos: OpsRentalDisputePhoto[];
};

type OpsClientResult<T> = {
  data?: T;
  error?: unknown;
  response: Response;
};

function opsGet<T>(path: string): Promise<OpsClientResult<T>> {
  const get = getApiClient().GET as unknown as (url: string) => Promise<OpsClientResult<T>>;
  return get(path);
}

function opsPost<T>(path: string, body: unknown): Promise<OpsClientResult<T>> {
  const post = getApiClient().POST as unknown as (
    url: string,
    init: { body: unknown },
  ) => Promise<OpsClientResult<T>>;
  return post(path, { body });
}

function opsPatch<T>(path: string, body: unknown): Promise<OpsClientResult<T>> {
  const patch = getApiClient().PATCH as unknown as (
    url: string,
    init: { body: unknown },
  ) => Promise<OpsClientResult<T>>;
  return patch(path, { body });
}

export async function fetchOpsRentalDisputes(): Promise<OpsRentalDispute[]> {
  const data = await request(() => opsGet<OpsRentalDispute[]>("/api/v1/ops/rentals/disputes"));
  return Array.isArray(data) ? data : [];
}

export async function decideOpsRentalDispute(
  bookingId: string,
  decision: "APPROVE" | "REJECT",
): Promise<OpsRentalDispute> {
  return request(() =>
    opsPost<OpsRentalDispute>(`/api/v1/ops/rentals/disputes/${bookingId}/decision`, { decision }),
  );
}


export async function moderateOpsRental(
  assetId: string,
  action: ModerationAction,
  reason: string,
): Promise<void> {
  await request(() =>
    getApiClient().POST("/api/v1/ops/rentals/{asset_id}/moderate", {
      params: { path: { asset_id: assetId } },
      body: { action, reason },
    }),
  );
}

// The stays endpoints return cursor pages, so the "every row" fetchers walk the pages rather than
// reading the envelope as if it were an array, which made every list come back empty.
export function fetchOpsRentalPlatformFee() {
  return request(() => getApiClient().GET("/api/v1/ops/rentals/platform-fee"));
}

/** Add a fee version. `effectiveFrom` omitted means it takes effect now. */
export function scheduleOpsRentalPlatformFee(input: {
  percent: number;
  approvalReference: string;
  effectiveFrom?: string;
}) {
  return request(() =>
    getApiClient().POST("/api/v1/ops/rentals/platform-fee", {
      body: {
        percent: input.percent,
        approval_reference: input.approvalReference,
        ...(input.effectiveFrom ? { effective_from: input.effectiveFrom } : {}),
      },
    }),
  );
}

/** Withdraw a version that has not taken effect yet. */
export function withdrawOpsRentalPlatformFee(versionId: string) {
  return request(() =>
    getApiClient().DELETE("/api/v1/ops/rentals/platform-fee/{version_id}", {
      params: { path: { version_id: versionId } },
    }),
  );
}

export function fetchOpsSelfDriveRules() {
  return request(() => getApiClient().GET("/api/v1/ops/rentals/vehicles/rules"));
}

/** Add a version of the self-drive rules. No `effective_from` means it starts now. */
export function scheduleOpsSelfDriveRules(body: Schemas["SelfDriveRulesScheduleRequest"]) {
  return request(() => getApiClient().POST("/api/v1/ops/rentals/vehicles/rules", { body }));
}

/** Withdraw a version of the self-drive rules that has not started yet. */
export function withdrawOpsSelfDriveRules(versionId: string) {
  return request(() =>
    getApiClient().DELETE("/api/v1/ops/rentals/vehicles/rules/{version_id}", {
      params: { path: { version_id: versionId } },
    }),
  );
}

/** Vehicles waiting for a check, with links to their papers that work for 10 minutes. */
export function fetchOpsVehiclesPage(cursor?: string) {
  return request(() =>
    getApiClient().GET("/api/v1/ops/rentals/vehicles", { params: { query: { cursor } } }),
  );
}

/** Approve, reject or ask for a paper. Refused when the partner changed the vehicle since. */
export async function decideOpsVehicle(
  vehicleId: string,
  body: Schemas["VehicleDecisionRequest"],
): Promise<void> {
  await request(() =>
    getApiClient().POST("/api/v1/ops/rentals/vehicles/{vehicle_id}/decision", {
      params: { path: { vehicle_id: vehicleId } },
      body,
    }),
  );
}

export async function moderateOpsStay(
  propertyId: string,
  action: ModerationAction,
  reason: string,
): Promise<void> {
  await request(() =>
    getApiClient().POST("/api/v1/ops/stays/{property_id}/moderate", {
      params: { path: { property_id: propertyId } },
      body: { action, reason },
    }),
  );
}

export type OpsStayReservation = Schemas["CustomerStayReservation"];
export type OpsStayEnquiry = Schemas["StayEnquiry"];

export function fetchOpsStayReservations(): Promise<OpsStayReservation[]> {
  return fetchAllPages((cursor) => fetchOpsStayReservationsPage(cursor));
}

export function fetchOpsStayReservationsPage(
  cursor?: string,
  params?: { status?: string; q?: string },
): Promise<Page<OpsStayReservation>> {
  return request(() =>
    getApiClient().GET("/api/v1/ops/stays/reservations", {
      params: { query: { cursor, status: params?.status, q: params?.q } },
    }),
  );
}

export function fetchOpsStayEnquiries(): Promise<OpsStayEnquiry[]> {
  return fetchAllPages((cursor) => fetchOpsStayEnquiriesPage(cursor));
}

export function fetchOpsStayEnquiriesPage(cursor?: string): Promise<Page<OpsStayEnquiry>> {
  return request(() =>
    getApiClient().GET("/api/v1/ops/stays/enquiries", { params: { query: { cursor } } }),
  );
}

export async function cancelOpsStayReservation(reservationId: string, reason: string): Promise<void> {
  await request(() =>
    getApiClient().POST("/api/v1/ops/stays/reservations/{reservation_id}/cancel", {
      params: { path: { reservation_id: reservationId } },
      body: { reason },
    }),
  );
}

/** One page of rental listings, newest first; `moderationStatus` narrows it, e.g. "PENDING". */
export function fetchOpsRentalsPage(
  cursor?: string,
  moderationStatus?: string,
): Promise<Page<OpsRentalAsset>> {
  return request(() =>
    getApiClient().GET("/api/v1/ops/rentals", {
      params: { query: { cursor, moderation_status: moderationStatus } },
    }),
  );
}

export function fetchOpsStaysPage(
  cursor?: string,
  moderationStatus?: string,
): Promise<Page<OpsStayProperty>> {
  return request(() =>
    getApiClient().GET("/api/v1/ops/stays", {
      params: { query: { cursor, moderation_status: moderationStatus } },
    }),
  );
}

export type OpsRentalBooking = {
  id: string;
  status?: string;
  start_date?: string;
  end_date?: string;
  quantity?: number;
  customer_name?: string;
  customer_phone?: string;
  partner_name?: string;
  amount_due_paise?: number;
  price_paise?: number;
  transport_paise?: number;
  deposit?: { amount_paise?: number };
  pickup_or_delivery_mode?: string;
  delivery_address?: unknown;
  cancellation_reason?: string;
  transport?: { status?: string; quote_paise?: number };
  asset?: { title?: string };
  /** Both are set only for a self-drive vehicle. */
  vehicle?: Schemas["OpsRentalBooking"]["vehicle"];
  vehicle_details?: Schemas["OpsRentalBooking"]["vehicle_details"];
};

/**
 * The API has no rental-bookings list today: the backend view went in 4ad77c4b and the contract no
 * longer carries the path. This request therefore fails, and the screen shows that failure instead
 * of an empty list. It needs no change once the endpoint is back.
 */
export function fetchOpsRentalBookingsPage(
  cursor?: string,
  params?: { status?: string; q?: string },
): Promise<Page<OpsRentalBooking>> {
  const query = new URLSearchParams({
    ...(params?.status ? { status: params.status } : {}),
    ...(params?.q ? { q: params.q } : {}),
    ...(cursor ? { cursor } : {}),
  });
  return request(() => opsGet<Page<OpsRentalBooking>>(`/api/v1/ops/rentals/bookings?${query.toString()}`));
}

/** The licence a partner reported. The server records each call with who made it. */
export function openReportedLicence(bookingId: string) {
  return request(() =>
    getApiClient().GET("/api/v1/ops/rentals/vehicles/bookings/{booking_id}/licence", {
      params: { path: { booking_id: bookingId } },
    }),
  );
}

/** The licence mismatch the partner reported is settled, so the handover can go on. */
export function clearLicenceMismatch(bookingId: string) {
  return request(() =>
    getApiClient().POST("/api/v1/ops/rentals/vehicles/bookings/{booking_id}/licence-mismatch/clear", {
      params: { path: { booking_id: bookingId } },
    }),
  );
}

/** Disputed and unanswered charges on returned vehicles, oldest first. */
export function fetchOpsVehicleCharges() {
  return request(() => getApiClient().GET("/api/v1/ops/rentals/vehicles/charges"));
}

export function decideOpsVehicleCharge(chargeId: string, approvedPaise: number, note: string) {
  return request(() =>
    getApiClient().POST("/api/v1/ops/rentals/vehicles/charges/{charge_id}/decision", {
      params: { path: { charge_id: chargeId } },
      body: { approved_paise: approvedPaise, note },
    }),
  );
}

/** Disputed fines and tolls, oldest first. */
export function fetchOpsVehicleFines() {
  return request(() => getApiClient().GET("/api/v1/ops/rentals/vehicles/fines"));
}

export function decideOpsVehicleFine(fineId: string, approvedPaise: number, note: string) {
  return request(() =>
    getApiClient().POST("/api/v1/ops/rentals/vehicles/fines/{fine_id}/decision", {
      params: { path: { fine_id: fineId } },
      body: { approved_paise: approvedPaise, note },
    }),
  );
}

export function fetchOpsReviews() {
  return request(() => getApiClient().GET("/api/v1/ops/rentals/vehicles/reviews"));
}

export function setOpsReviewHidden(reviewId: string, hidden: boolean, reason: string) {
  return request(() =>
    getApiClient().POST("/api/v1/ops/rentals/vehicles/reviews/{review_id}/visibility", {
      params: { path: { review_id: reviewId } },
      body: { hidden, reason },
    }),
  );
}

/** Breakdowns, accidents and vehicles not returned, the most urgent first. */
export function fetchOpsRoadCases() {
  return request(() => getApiClient().GET("/api/v1/ops/rentals/vehicles/cases"));
}

export function takeOpsRoadCase(caseId: string) {
  return request(() =>
    getApiClient().POST("/api/v1/ops/rentals/vehicles/cases/{incident_id}/take", {
      params: { path: { incident_id: caseId } },
    }),
  );
}

export function addOpsRoadNote(caseId: string, text: string) {
  return request(() =>
    getApiClient().POST("/api/v1/ops/rentals/vehicles/cases/{incident_id}/notes", {
      params: { path: { incident_id: caseId } },
      body: { text },
    }),
  );
}

export function resolveOpsRoadCase(
  caseId: string,
  resolution: Schemas["VehicleCaseResolutionEnum"],
  note: string,
) {
  return request(() =>
    getApiClient().POST("/api/v1/ops/rentals/vehicles/cases/{incident_id}/resolve", {
      params: { path: { incident_id: caseId } },
      body: { resolution, note },
    }),
  );
}

// The cancel endpoint currently takes no body, so the reason is not stored server-side (4ad77c4b
// removed the column). It is still sent, for when the backend records it again.
export async function cancelOpsRentalBooking(bookingId: string, reason: string): Promise<void> {
  await request(() => opsPost(`/api/v1/ops/rentals/bookings/${bookingId}/cancel`, { reason }));
}

export type OpsStaySubscriptionPlan = {
  id: string;
  code: string;
  name: string;
  price_paise: number;
  quarterly_price_paise?: number | null;
  annual_price_paise?: number | null;
  duration_days: number;
  max_properties: number;
  max_rooms?: number;
  included_featured_slots?: number;
  details?: string;
  is_active: boolean;
};

export type StayPlanDraft = {
  code: string;
  name: string;
  price_paise: number;
  quarterly_price_paise: number | null;
  annual_price_paise: number | null;
  duration_days: number;
  max_properties: number;
  max_rooms: number;
  included_featured_slots: number;
  details?: string;
  is_active: boolean;
};

export async function fetchOpsStayPlans(): Promise<OpsStaySubscriptionPlan[]> {
  const data = await request(() => opsGet<OpsStaySubscriptionPlan[]>("/api/v1/ops/stay-subscription-plans"));
  return Array.isArray(data) ? data : [];
}

export async function createOpsStayPlan(body: StayPlanDraft): Promise<OpsStaySubscriptionPlan> {
  return request(() => opsPost<OpsStaySubscriptionPlan>("/api/v1/ops/stay-subscription-plans", body));
}

export async function updateOpsStayPlan(
  planId: string,
  body: Partial<StayPlanDraft>,
): Promise<OpsStaySubscriptionPlan> {
  return request(() => opsPatch<OpsStaySubscriptionPlan>(`/api/v1/ops/stay-subscription-plans/${planId}`, body));
}


