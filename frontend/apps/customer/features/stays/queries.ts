"use client";

import { request, type Schemas } from "@vsolve/api-client";

import { getApiClient } from "@/lib/api/browser";
import type { StayFilterParams } from "./model";

export type StayProperty = Schemas["Property"];
export type StayPropertySummary = Schemas["PropertySummary"];
export type StayEnquiry = Schemas["StayEnquiry"];
export type StayQuote = Schemas["StayQuoteResponse"];
export type CreateEnquiryRequest = Schemas["CreateEnquiryRequest"];

export function fetchStays(params?: StayFilterParams) {
  return request(() =>
    getApiClient().GET("/api/v1/stays", {
      params: {
        query: {
          q: params?.q,
          location: params?.location,
          service: params?.service,
          sharing_count: params?.sharing_count,
          ac: params?.ac,
          food: params?.food,
          min_price: params?.min_price,
          max_price: params?.max_price,
          price_period: params?.price_period,
          tenant_preference: params?.tenant_preference,
          layout: params?.layout,
          furnishing: params?.furnishing,
          attached_bathroom: params?.attached_bathroom,
          amenities: params?.amenities,
          available_now: params?.available_now,
          floor: params?.floor,
          rules: params?.rules,
          stay_length: params?.stay_length,
          radius_km: params?.radius_km,
          check_in: params?.check_in,
          check_out: params?.check_out,
          sort: params?.sort,
          lat: params?.lat,
          lng: params?.lng,
          limit: params?.limit,
          offset: params?.offset,
        } as Record<string, unknown>,
      },
    }),
  );
}

export function fetchStayTaxonomy() {
  return request(() => getApiClient().GET("/api/v1/stays/taxonomy"));
}

/** `key` is the page slug; an old link's property id works too. */
export function fetchStayProperty(key: string) {
  return request(() =>
    getApiClient().GET("/api/v1/stays/{key}", {
      params: {
        path: { key },
      },
    }),
  );
}

/** `length` is in the property's price unit: nights or months. */
export function fetchStayQuote(params: {
  property_id: string;
  check_in: string;
  length: number;
  price_period: Schemas["StayPrice"]["period"];
  guest_count: number;
  unit_id?: string | null;
}) {
  return request(() =>
    getApiClient().GET("/api/v1/stays/quote", {
      params: {
        query: {
          property_id: params.property_id,
          check_in: params.check_in,
          length: params.length,
          price_period: params.price_period,
          guest_count: params.guest_count,
          unit_id: params.unit_id ?? undefined,
        },
      },
    }),
  );
}

export function createStayEnquiry(payload: CreateEnquiryRequest) {
  return request(() =>
    getApiClient().POST("/api/v1/stays/enquire", {
      body: payload,
    }),
  );
}

export function fetchMyStayEnquiries() {
  return request(() => getApiClient().GET("/api/v1/me/stay-enquiries"));
}

export function fetchMyStayEnquiriesPage(cursor?: string) {
  return request(() =>
    getApiClient().GET("/api/v1/me/stay-enquiries", { params: { query: { cursor } } }),
  );
}

export type StayReservation = Schemas["CustomerStayReservation"];

export function fetchMyStayReservations() {
  return request(() => getApiClient().GET("/api/v1/me/stay-reservations"));
}

export function fetchMyStayReservationsPage(cursor?: string) {
  return request(() =>
    getApiClient().GET("/api/v1/me/stay-reservations", { params: { query: { cursor } } }),
  );
}

export function cancelStayEnquiry(enquiryId: string) {
  return request(() =>
    getApiClient().POST("/api/v1/me/stay-enquiries/{enquiry_id}/cancel", {
      params: { path: { enquiry_id: enquiryId } },
    }),
  );
}

export function cancelStayReservation(reservationId: string) {
  return request(() =>
    getApiClient().POST("/api/v1/me/stay-reservations/{reservation_id}/cancel", {
      params: { path: { reservation_id: reservationId } },
    }),
  );
}

export function canCancelStayEnquiry(status?: string): boolean {
  const value = (status ?? "").toUpperCase();
  return ["SUBMITTED", "RESPONDED", "CONFIRMED"].includes(value);
}

export function canCancelStayReservation(status?: string): boolean {
  const value = (status ?? "").toUpperCase();
  return ["AWAITING_APPROVAL", "HELD", "PAYMENT_PENDING", "CONFIRMED"].includes(value);
}

export type StayVisit = Schemas["StayVisit"];

export function fetchMyStayVisits() {
  return request(() => getApiClient().GET("/api/v1/me/stay-visits"));
}

export function fetchMyStayVisitsPage(cursor?: string) {
  return request(() =>
    getApiClient().GET("/api/v1/me/stay-visits", { params: { query: { cursor } } }),
  );
}

export function fetchVisitSlots(propertyId: string) {
  return request(() =>
    getApiClient().GET("/api/v1/stays/{property_id}/visit-slots", {
      params: { path: { property_id: propertyId } },
    }),
  );
}

export function createStayVisit(payload: {
  property_id: string;
  slot_id: string;
  visit_date: string;
  unit_id?: string | null;
  look_id?: string | null;
  message?: string;
}) {
  return request(() =>
    getApiClient().POST("/api/v1/stays/visits", {
      body: {
        property_id: payload.property_id,
        slot_id: payload.slot_id,
        visit_date: payload.visit_date,
        unit_id: payload.unit_id ?? undefined,
        look_id: payload.look_id ?? undefined,
        message: payload.message ?? "",
      },
    }),
  );
}

export function cancelStayVisit(visitId: string) {
  return request(() =>
    getApiClient().POST("/api/v1/me/stay-visits/{visit_id}/cancel", {
      params: { path: { visit_id: visitId } },
    }),
  );
}

/** A guest can cancel a visit that is still requested or already accepted. */
export function canCancelStayVisit(status?: string): boolean {
  const value = (status ?? "").toUpperCase();
  return value === "REQUESTED" || value === "ACCEPTED";
}

export function submitStayReview(payload: {
  property_id: string;
  rating: number;
  comment?: string;
  enquiry_id?: string | null;
  reservation_id?: string | null;
  image_urls?: string[];
}) {
  return request(() =>
    getApiClient().POST("/api/v1/stays/reviews", {
      body: {
        property_id: payload.property_id,
        rating: payload.rating,
        comment: payload.comment ?? "",
        body: payload.comment ?? "",
        enquiry_id: payload.enquiry_id ?? undefined,
        reservation_id: payload.reservation_id ?? undefined,
        image_urls: payload.image_urls ?? [],
      },
    }),
  );
}


/** Uploads one review photo (JPEG, PNG or WebP, up to 10 MB); returns its link for the review. */
export async function uploadStayReviewPhoto(file: File): Promise<{ upload_id: string; url: string }> {
  const data = await request(() =>
    getApiClient().POST("/api/v1/stays/reviews/photos", {
      body: { file },
      bodySerializer(body) {
        const form = new FormData();
        const blob =
          body && typeof body === "object" && "file" in body ? (body as { file?: Blob }).file : undefined;
        if (blob) form.append("file", blob, file.name);
        return form;
      },
    }),
  );
  return data as { upload_id: string; url: string };
}


/** One page of a property's published reviews, newest first (10 a page). */
export function fetchStayReviewsPage(propertyId: string, cursor?: string) {
  return request(() =>
    getApiClient().GET("/api/v1/stays/{property_id}/reviews", {
      params: { path: { property_id: propertyId }, query: { cursor } },
    }),
  );
}
