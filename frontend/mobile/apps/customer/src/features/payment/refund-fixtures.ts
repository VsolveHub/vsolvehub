// Ported from frontend/apps/customer/features/payment/refund-fixtures.ts
import type { RefundDetail, RefundSummary, RefundTracking } from "@vsolve/query/native";

import { money } from "@/features/bookings/fixtures";

/** Contract-shaped refunds for tests, typed against the generated client. */

export function refundDetail(overrides: Partial<RefundDetail> = {}): RefundDetail {
  return {
    fulfilment_unit_id: "fu-1",
    status: "IN_PROGRESS",
    is_duplicate: false,
    billed: money(32800),
    refund: money(22900),
    processed: money(0),
    to_original_payment: money(22900),
    to_wallet: money(0),
    coins_value: money(0),
    coins_returned: 0,
    coupon_not_refunded: money(0),
    kept: money(9900),
    kept_reason: "CANCELLATION_FEE",
    initiated_at: "2026-12-01T06:00:00Z",
    processed_at: null,
    references: [],
    ...overrides,
  };
}

export function processedRefund(overrides: Partial<RefundDetail> = {}): RefundDetail {
  return refundDetail({
    status: "PROCESSED",
    processed: money(22900),
    processed_at: "2026-12-03T06:00:00Z",
    references: [{ refund_id: "VSH-RF-3F9A2C71", amount: money(22900), processed_at: "2026-12-03T06:00:00Z" }],
    ...overrides,
  });
}

/** A visit with nothing to refund. */
export function noRefundDue(unitId: string): RefundDetail {
  return refundDetail({
    fulfilment_unit_id: unitId,
    status: "NONE",
    refund: money(0),
    to_original_payment: money(0),
    kept: money(0),
    kept_reason: null,
    initiated_at: null,
  });
}

export function refundSummary(...visits: RefundDetail[]): RefundSummary {
  return {
    booking_group_id: "group-1",
    status: visits.find((visit) => visit.status !== "NONE")?.status ?? "NONE",
    visits,
    unassigned: null,
  };
}

/** What `useBookingRefunds` returns once the summary has been read. */
export function tracking(overrides: Partial<RefundTracking> = {}): RefundTracking {
  return {
    summary: undefined,
    isPending: false,
    isError: false,
    isFetching: false,
    refetch: () => Promise.resolve(),
    ...overrides,
  };
}
