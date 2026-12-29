"use client";

import { useRefundTracking, type RefundTracking } from "@vsolve/query";

import type { BookingGroup } from "@/features/bookings/queries";
import { getApiClient } from "@/lib/api/browser";

/** Where this booking's refunds are. Every card on a page shares the one cached read. */
export function useBookingRefunds(group: BookingGroup | null | undefined): RefundTracking {
  return useRefundTracking(getApiClient(), group);
}
