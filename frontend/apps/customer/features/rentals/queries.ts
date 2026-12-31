"use client";

import { request, type Schemas } from "@vsolve/api-client";
import type { Page, PaymentFunding } from "@vsolve/query";

import { getApiClient } from "@/lib/api/browser";
import type { RentalFilterParams } from "./model";

export type RentalAsset = Schemas["RentalAsset"];
export type RentalAssetDetail = Schemas["RentalAssetDetail"];
export type RentalBooking = Schemas["RentalBooking"];
export type CreateBookingRequest = Schemas["CreateBookingRequest"];

/**
 * One browse page, newest first. The server never returns everything: without `limit` it sends
 * its default page, so a caller that wants more pages uses `useBrowseList`.
 */
export function fetchRentals(params?: RentalFilterParams & { limit?: number; offset?: number }) {
  return request(() =>
    getApiClient().GET("/api/v1/rentals", {
      params: {
        query: {
          limit: params?.limit,
          offset: params?.offset,
          q: params?.q,
          location: params?.location,
          service: params?.service,
          category: params?.category,
          min_price: params?.min_price,
          max_price: params?.max_price,
          max_deposit: params?.max_deposit,
          start_date: params?.start_date,
          end_date: params?.end_date,
          lat: params?.lat,
          lng: params?.lng,
        },
      },
    }),
  );
}

/** `key` is the page slug; an old link's asset id works too. */
export function fetchRentalAsset(key: string) {
  return request(() =>
    getApiClient().GET("/api/v1/rentals/{key}", {
      params: {
        path: { key },
      },
    }),
  );
}

/**
 * One page of the customer's rentals, newest first. The tab's states (comma-separated) are
 * filtered on the server, so a tab never hides rows that sit on a page not yet loaded.
 */
/** Self-drive vehicle bookings are left out: they are only in the mobile app. */
export async function fetchMyRentalsPage(
  statuses?: string,
  cursor?: string,
): Promise<Page<RentalBooking>> {
  const page = await request(() =>
    getApiClient().GET("/api/v1/me/rentals", {
      params: { query: { status: statuses || undefined, cursor } },
    }),
  );
  return { ...page, results: page.results.filter((booking) => !booking.vehicle) };
}

export function fetchRentalTaxonomy() {
  return request(() => getApiClient().GET("/api/v1/rentals/taxonomy"));
}

/** What these dates cost before any transport, priced by the server the way booking is. */
export function fetchRentalEstimate(query: {
  asset_id: string;
  start_date: string;
  end_date: string;
  quantity: number;
}) {
  return request(() => getApiClient().GET("/api/v1/rentals/estimate", { params: { query } }));
}

export type DeliveryAddress = Schemas["DeliveryAddressRequest"];
export type RentalMode = Schemas["RentalBookingModeEnum"];

export function bookRental(payload: {
  asset_id: string;
  start_date: string;
  end_date: string;
  pickup_or_delivery_mode?: RentalMode;
  delivery_address?: DeliveryAddress;
  delivery_note?: string;
  notes?: string;
  quantity?: number;
  /** The coupon, V Coins and "To pay" the Customer was shown. Self pickup only. */
  funding?: PaymentFunding;
}) {
  const mode = payload.pickup_or_delivery_mode ?? "PICKUP";
  return request(() =>
    getApiClient().POST("/api/v1/rentals/book", {
      body: {
        asset_id: payload.asset_id,
        start_date: payload.start_date,
        end_date: payload.end_date,
        quantity: payload.quantity ?? 1,
        pickup_or_delivery_mode: mode,
        ...(mode === "DELIVERY" ? { delivery_address: payload.delivery_address } : {}),
        delivery_note: mode === "DELIVERY" ? (payload.delivery_note ?? "") : "",
        notes: payload.notes ?? "",
        ...payload.funding,
      },
    }),
  );
}

/**
 * The customer's answer on a delivery request.
 *
 * `accept` agrees the owner's transport price and starts the one payment for rent, fee,
 * deposit and transport. `switch-to-pickup` drops delivery and starts the pickup payment.
 */
export function rentalTransportAction(
  bookingId: string,
  action: "accept" | "reject" | "switch-to-pickup",
  note = "",
  /** For `accept` and `switch-to-pickup`, which start the payment. */
  funding?: PaymentFunding,
) {
  return request(() =>
    getApiClient().POST("/api/v1/me/rentals/{booking_id}/transport/{action}", {
      params: { path: { booking_id: bookingId, action } },
      body: { note, ...funding },
    }),
  );
}

/** Pre-handover cancel only (AWAITING_TRANSPORT_QUOTE | PENDING_PAYMENT | CONFIRMED). */
export function cancelRentalBooking(bookingId: string) {
  return request(() =>
    getApiClient().POST("/api/v1/me/rentals/{booking_id}/cancel", {
      params: { path: { booking_id: bookingId } },
    }),
  );
}

export function canCancelRentalBooking(status?: string): boolean {
  const value = (status ?? "").toUpperCase();
  return value === "AWAITING_TRANSPORT_QUOTE" || value === "PENDING_PAYMENT" || value === "CONFIRMED";
}
