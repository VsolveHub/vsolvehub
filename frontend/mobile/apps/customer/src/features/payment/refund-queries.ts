// Ported from frontend/apps/customer/features/payment/refund-queries.ts
import { getApiClient } from "@vsolve/mobile-core";
import { useRefundTracking, type RefundTracking } from "@vsolve/query/native";

import type { BookingGroup } from "@/features/bookings/queries";

/** Where this booking's refunds are. Every card on a screen shares the one cached read. */
export function useBookingRefunds(group: BookingGroup | null | undefined): RefundTracking {
  return useRefundTracking(getApiClient(), group);
}
