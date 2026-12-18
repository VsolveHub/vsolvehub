import { request, type Schemas } from "@vsolve/api-client";
import { getApiClient } from "@vsolve/mobile-core";

import type {
  HostStaySummary,
  PartnerStayVisit,
  StayEnquiry,
  StayProperty,
  StayPropertyAction,
  StayReservation,
  StayLook,
  StayReservationAction,
  StayRoom,
  StayTaxonomySubcategory,
  StayUnit,
  StayUnitMedia,
} from "./model";

export async function fetchPartnerDefaultLocation(): Promise<string> {
  const data = await request(() =>
    getApiClient().GET<{ default_location_text?: string }>("/api/v1/partner/me/"),
  );
  return (data?.default_location_text ?? "").trim();
}

export async function fetchPartnerStayProperties(): Promise<StayProperty[]> {
  const data = await request(() =>
    getApiClient().GET<StayProperty[]>("/api/v1/partner/stays/properties"),
  );
  return Array.isArray(data) ? data : [];
}

export async function fetchPartnerStaySummary(): Promise<HostStaySummary | null> {
  const data = await request(() =>
    getApiClient().GET<HostStaySummary>("/api/v1/partner/stays/summary"),
  );
  return data ?? null;
}

export async function fetchPartnerStayEnquiries(): Promise<StayEnquiry[]> {
  const data = await request(() =>
    getApiClient().GET<StayEnquiry[]>("/api/v1/partner/stays/enquiries"),
  );
  return Array.isArray(data) ? data : [];
}

export async function fetchPartnerStayVisits(): Promise<PartnerStayVisit[]> {
  const data = await request(() =>
    getApiClient().GET<PartnerStayVisit[]>("/api/v1/partner/stays/visits"),
  );
  return Array.isArray(data) ? data : [];
}

export function fetchPartnerStayReservations(cursor?: string) {
  return request(() =>
    getApiClient().GET("/api/v1/partner/stays/reservations", { params: { query: { cursor } } }),
  );
}

export function approveStayReservation(id: string, decision: "accept" | "decline") {
  return request(() => getApiClient().POST("/api/v1/partner/stays/reservations/{reservation_id}/approval/{decision}", {
    params: { path: { reservation_id: id, decision } },
  }));
}

export async function partnerStayReservationAction(
  reservationId: string,
  action: StayReservationAction,
  reason: string = "",
  depositReturnPaise?: number,
  depositReason = "",
): Promise<StayReservation> {
  const data = await request(() =>
    getApiClient().POST<StayReservation>(
      "/api/v1/partner/stays/reservations/{reservation_id}/{action}",
      {
        params: { path: { reservation_id: reservationId, action } },
        body: { reason, deposit_return_paise: depositReturnPaise, deposit_deduction_reason: depositReason },
      },
    ),
  );
  return data;
}

export async function createPartnerStayProperty(payload: {
  variant_id?: string;
  title: string;
  location_text: string;
  description?: string;
  house_rules?: string;
  nightly_rate_paise?: number;
  sharing_count?: number;
  unit_name?: string;
  min_stay_nights?: number;
  structured_fields?: Record<string, unknown>;
  image_urls?: string[];
  /** The host's own amenities, beside the checklist (proposal 0032). */
  custom_amenities?: string[];
  /** The host's map pin. Guests only ever see it rounded to an area. */
  pin?: { latitude: string; longitude: string } | null;
}): Promise<StayProperty> {
  const data = await request(() =>
    getApiClient().POST<StayProperty>("/api/v1/partner/stays/properties", {
      body: {
        variant_id: payload.variant_id,
        title: payload.title,
        location_text: payload.location_text,
        description: payload.description ?? "",
        house_rules: payload.house_rules ?? "",
        nightly_rate_paise: payload.nightly_rate_paise,
        sharing_count: payload.sharing_count ?? 1,
        unit_name: payload.unit_name ?? "",
        min_stay_nights: payload.min_stay_nights ?? 1,
        structured_fields: payload.structured_fields ?? {},
        image_urls: payload.image_urls ?? [],
        custom_amenities: payload.custom_amenities ?? [],
        ...(payload.pin ?? {}),
      },
    }),
  );
  return data;
}

export async function updatePartnerStayProperty(
  propertyId: string,
  payload: Partial<StayProperty>,
): Promise<StayProperty> {
  const data = await request(() =>
    getApiClient().PATCH<StayProperty>("/api/v1/partner/stays/properties/{property_id}", {
      params: { path: { property_id: propertyId } },
      body: payload,
    }),
  );
  return data;
}

export async function partnerStayPropertyAction(
  propertyId: string,
  action: StayPropertyAction,
): Promise<StayProperty> {
  const data = await request(() =>
    getApiClient().POST<StayProperty>("/api/v1/partner/stays/properties/{property_id}/{action}", {
      params: { path: { property_id: propertyId, action } },
    }),
  );
  return data;
}

export async function addPartnerStayPropertyMedia(
  propertyId: string,
  payload: { url: string; caption?: string; display_order?: number },
) {
  return request(() =>
    getApiClient().POST("/api/v1/partner/stays/properties/{property_id}/media", {
      params: { path: { property_id: propertyId } },
      body: {
        url: payload.url,
        caption: payload.caption ?? "",
        display_order: payload.display_order ?? 0,
      },
    }),
  );
}

export async function deletePartnerStayPropertyMedia(
  propertyId: string,
  mediaId: string,
) {
  return request(() =>
    getApiClient().DELETE(
      "/api/v1/partner/stays/properties/{property_id}/media/{media_id}",
      {
        params: { path: { property_id: propertyId, media_id: mediaId } },
      },
    ),
  );
}

export async function listPartnerStayUnits(propertyId: string): Promise<StayUnit[]> {
  const data = await request(() =>
    getApiClient().GET("/api/v1/partner/stays/properties/{property_id}/units", {
      params: { path: { property_id: propertyId } },
    }),
  );
  return Array.isArray(data) ? (data as StayUnit[]) : [];
}

export async function createPartnerStayUnit(
  propertyId: string,
  payload: {
    name: string;
    nightly_rate_paise: number;
    sharing_count?: number;
    quantity?: number;
    max_guests?: number;
    room_numbers?: string[];
    image_urls?: string[];
    attributes?: Record<string, unknown>;
  },
): Promise<StayUnit> {
  const data = await request(() =>
    getApiClient().POST<StayUnit>("/api/v1/partner/stays/properties/{property_id}/units", {
      params: { path: { property_id: propertyId } },
      body: {
        name: payload.name,
        nightly_rate_paise: payload.nightly_rate_paise,
        sharing_count: payload.sharing_count ?? 1,
        quantity: payload.quantity ?? 1,
        max_guests: payload.max_guests,
        room_numbers: payload.room_numbers ?? [],
        image_urls: payload.image_urls ?? [],
        attributes: payload.attributes ?? {},
      },
    }),
  );
  return data;
}

export async function updatePartnerStayUnit(
  unitId: string,
  payload: Partial<StayUnit>,
): Promise<StayUnit> {
  const data = await request(() =>
    getApiClient().PATCH<StayUnit>("/api/v1/partner/stays/units/{unit_id}", {
      params: { path: { unit_id: unitId } },
      body: payload,
    }),
  );
  return data;
}

export async function addPartnerStayUnitMedia(
  unitId: string,
  url: string,
): Promise<StayUnitMedia> {
  const data = await request(() =>
    getApiClient().POST<StayUnitMedia>("/api/v1/partner/stays/units/{unit_id}/media", {
      params: { path: { unit_id: unitId } },
      body: { url },
    }),
  );
  return data;
}

export async function deletePartnerStayUnitMedia(
  unitId: string,
  mediaId: string,
): Promise<void> {
  await request(() =>
    getApiClient().DELETE("/api/v1/partner/stays/units/{unit_id}/media/{media_id}", {
      params: { path: { unit_id: unitId, media_id: mediaId } },
    }),
  );
}

export async function setPartnerVisitingHours(
  propertyId: string,
  input: {
    visits_enabled: boolean;
    slots: { weekday: number; start_time: string; end_time: string }[];
    blocked_dates: string[];
  },
): Promise<StayProperty> {
  const data = await request(() =>
    getApiClient().PUT<StayProperty>(
      "/api/v1/partner/stays/properties/{property_id}/visiting-hours",
      {
        params: { path: { property_id: propertyId } },
        body: input,
      },
    ),
  );
  return data;
}

export async function respondPartnerStayEnquiry(
  enquiryId: string,
  responseMessage: string,
  decline: boolean = false,
): Promise<StayEnquiry> {
  const data = await request(() =>
    getApiClient().POST<StayEnquiry>("/api/v1/partner/stays/enquiries/{enquiry_id}/respond", {
      params: { path: { enquiry_id: enquiryId } },
      body: { response: responseMessage, decline },
    }),
  );
  return data;
}

export async function confirmPartnerStayEnquiry(
  enquiryId: string,
  roomId?: string | null | BookingBody,
): Promise<StayEnquiry> {
  const data = await request(() =>
    getApiClient().POST<StayEnquiry>("/api/v1/partner/stays/enquiries/{enquiry_id}/confirm", {
      params: { path: { enquiry_id: enquiryId } },
      body: roomId && typeof roomId === "object"
        ? { ...roomId, open_ended: roomId.check_out === null }
        : { room_id: roomId || null },
    }),
  );
  return data;
}

export async function cancelPartnerStayEnquiry(
  enquiryId: string,
): Promise<StayEnquiry> {
  const data = await request(() =>
    getApiClient().POST<StayEnquiry>("/api/v1/partner/stays/enquiries/{enquiry_id}/cancel", {
      params: { path: { enquiry_id: enquiryId } },
    }),
  );
  return data;
}

export async function addPartnerStayRoom(
  unitId: string,
  input: {
    number: string;
    available?: boolean;
    look_id?: string;
    new_look?: { name: string; image_urls: string[] };
  },
): Promise<StayRoom> {
  const data = await request(() =>
    getApiClient().POST<StayRoom>("/api/v1/partner/stays/units/{unit_id}/rooms", {
      params: { path: { unit_id: unitId } },
      body: {
        number: input.number,
        available: input.available ?? true,
        ...(input.new_look ? { new_look: input.new_look } : { look_id: input.look_id ?? null }),
      },
    }),
  );
  return data;
}

export async function updatePartnerStayRoom(
  roomId: string,
  payload: { number?: string; available?: boolean; look_id?: string },
): Promise<StayRoom> {
  const data = await request(() =>
    getApiClient().PATCH<StayRoom>("/api/v1/partner/stays/rooms/{room_id}", {
      params: { path: { room_id: roomId } },
      body: payload,
    }),
  );
  return data;
}

export async function createPartnerStayLook(
  unitId: string,
  input: { name: string; image_urls?: string[] },
): Promise<StayLook> {
  const data = await request(() =>
    getApiClient().POST<StayLook>("/api/v1/partner/stays/units/{unit_id}/looks", {
      params: { path: { unit_id: unitId } },
      body: { name: input.name, image_urls: input.image_urls ?? [] },
    }),
  );
  return data;
}

export async function renamePartnerStayLook(
  lookId: string,
  name: string,
): Promise<StayLook> {
  const data = await request(() =>
    getApiClient().PATCH<StayLook>("/api/v1/partner/stays/looks/{look_id}", {
      params: { path: { look_id: lookId } },
      body: { name },
    }),
  );
  return data;
}

export async function deletePartnerStayLook(lookId: string): Promise<void> {
  await request(() =>
    getApiClient().DELETE("/api/v1/partner/stays/looks/{look_id}", {
      params: { path: { look_id: lookId } },
    }),
  );
}

export async function addPartnerStayLookMedia(
  lookId: string,
  url: string,
): Promise<StayUnitMedia> {
  const data = await request(() =>
    getApiClient().POST<StayUnitMedia>("/api/v1/partner/stays/looks/{look_id}/media", {
      params: { path: { look_id: lookId } },
      body: { url },
    }),
  );
  return data;
}

export async function deletePartnerStayRoom(roomId: string): Promise<void> {
  await request(() =>
    getApiClient().DELETE("/api/v1/partner/stays/rooms/{room_id}", {
      params: { path: { room_id: roomId } },
    }),
  );
}

export async function partnerStayRoomAction(
  roomId: string,
  action: "book" | "release",
  payload?: { occupant_name?: string },
): Promise<StayRoom> {
  const data = await request(() =>
    getApiClient().POST<StayRoom>("/api/v1/partner/stays/rooms/{room_id}/{action}", {
      params: { path: { room_id: roomId, action } },
      body: payload ?? {},
    }),
  );
  return data;
}

export async function partnerStayVisitAction(
  visitId: string,
  action: "accept" | "decline",
  payload?: { reason?: string; note?: string } | string,
  noteParam: string = "",
): Promise<PartnerStayVisit> {
  const body =
    typeof payload === "object"
      ? payload
      : { reason: payload ?? "", note: noteParam };

  const data = await request(() =>
    getApiClient().POST<PartnerStayVisit>("/api/v1/partner/stays/visits/{visit_id}/{action}", {
      params: { path: { visit_id: visitId, action } },
      body,
    }),
  );
  return data;
}

export async function fetchStayTaxonomy(): Promise<StayTaxonomySubcategory[]> {
  const data = await request(() =>
    getApiClient().GET<StayTaxonomySubcategory[]>("/api/v1/stays/taxonomy"),
  );
  return Array.isArray(data) ? data : [];
}

export type StayBooking = Schemas["StayBooking"];
export type StayBookingAction = "extend" | "set_move_out" | "complete" | "cancel" | "no_show";
export type BookingBody = {
  room_id: string | null;
  bed: number | null;
  check_in: string | null;
  check_out: string | null;
};
export function fetchPartnerStayBookingsPage(cursor?: string, tab: "current" | "past" | "all" = "current") {
  return request(() =>
    getApiClient().GET("/api/v1/partner/stays/bookings", { params: { query: { cursor, tab } } }),
  );
}

/** A walk-in, phone or other offline guest. No account needed; payment stays with the host. */
export function createPartnerManualBooking(input: {
  property_id: string;
  guest_name: string;
  guest_phone: string;
  note?: string;
} & BookingBody): Promise<StayBooking> {
  return request(() =>
    getApiClient().POST("/api/v1/partner/stays/bookings", {
      body: {
        ...input,
        room_id: input.room_id ?? "",
        check_in: input.check_in ?? "",
        note: input.note ?? "",
      },
    }),
  );
}

export function partnerStayBookingAction(
  bookingId: string,
  action: StayBookingAction,
  checkOut?: string | null,
): Promise<StayBooking> {
  return request(() =>
    getApiClient().POST("/api/v1/partner/stays/bookings/{booking_id}/{action}", {
      params: { path: { booking_id: bookingId, action: action.replace(/_/g, "-") } },
      body: { check_out: checkOut ?? null },
    }),
  );
}
