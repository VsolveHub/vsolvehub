"use client";

/**
 * Where a Customer's refund is, shared by the website and the Expo app: the read, how long it
 * keeps asking, and every word shown.
 *
 * Every amount and every status comes from
 * `GET /api/v1/booking-groups/{group_id}/refund-summary/`. Nothing here adds, compares or rounds
 * money; it only picks which of the server's fields to show and what to call them.
 */

import { useQuery } from "@tanstack/react-query";
import { request, type ApiClient, type Schemas } from "@vsolve/api-client";

import { EXPIRING_STATE } from "./freshness";
import { queryKeys } from "./keys";
import { boundedPoll } from "./polling";

export type RefundSummary = Schemas["RefundSummary"];
export type RefundDetail = Schemas["RefundDetail"];
export type RefundState = RefundDetail["status"];
type Money = Schemas["Money"];
type Group = Schemas["BookingGroup"];
type Unit = Schemas["FulfilmentUnit"];

/** A refund takes days, so this only has to beat the Customer pulling to refresh. */
const REFUND_POLL_INTERVAL_MS = 30_000;

const CLOSED: readonly Group["status"][] = ["CANCELLED", "EXPIRED", "FAILED"];

/** A paid booking, or one that ended: a payment can arrive after a booking has closed. */
export function tracksRefunds(group: Group | null | undefined): boolean {
  if (group == null) return false;
  return group.order_id !== null || CLOSED.includes(group.status);
}

/** Changes when a visit does, so cancelling one asks about its refund at once. */
function bookingSignature(group: Group): string {
  return [group.status, group.order_id ?? "", ...group.units.map((unit) => unit.booking_status ?? unit.status)].join("|");
}

/** Whether the server's answer can still change by itself. */
export function isRefundMoving(summary: RefundSummary): boolean {
  return summary.status === "IN_PROGRESS" || summary.status === "DELAYED";
}

export interface RefundTracking {
  /** Undefined until it has been read, and always for a booking that is not tracked. */
  summary: RefundSummary | undefined;
  isPending: boolean;
  isError: boolean;
  isFetching: boolean;
  refetch: () => Promise<unknown>;
}

export function useRefundTracking(client: ApiClient, group: Group | null | undefined): RefundTracking {
  const enabled = tracksRefunds(group);
  const groupId = group?.id ?? "";
  const query = useQuery({
    queryKey: queryKeys.booking.refundSummary(groupId, group ? bookingSignature(group) : ""),
    queryFn: () =>
      request(() =>
        client.GET("/api/v1/booking-groups/{group_id}/refund-summary/", {
          params: { path: { group_id: groupId } },
        }),
      ),
    enabled,
    // Keeps this booking's last answer on screen while it is re-read, never another booking's.
    placeholderData: (previous: RefundSummary | undefined) =>
      previous?.booking_group_id === groupId ? previous : undefined,
    ...EXPIRING_STATE,
    ...boundedPoll<RefundSummary>({
      intervalMs: REFUND_POLL_INTERVAL_MS,
      isSettled: (summary) => !isRefundMoving(summary),
    }),
  });
  return {
    summary: enabled ? query.data : undefined,
    isPending: enabled && query.isPending,
    isError: enabled && query.isError && query.data === undefined,
    isFetching: query.isFetching,
    refetch: query.refetch,
  };
}

export interface RefundBadge {
  label: string;
  tone: "success" | "warning" | "info" | "neutral";
}

const PAID: RefundBadge = { label: "Paid", tone: "success" };

const REFUND_BADGES: Record<RefundState, RefundBadge> = {
  NONE: PAID,
  IN_PROGRESS: { label: "Refund in progress", tone: "info" },
  PROCESSED: { label: "Refund processed", tone: "success" },
  DELAYED: { label: "Refund delayed", tone: "warning" },
  NO_REFUND: { label: "No refund", tone: "neutral" },
  UNAVAILABLE: { label: "Cancelled", tone: "neutral" },
};

/**
 * What a paid visit's payment says. Null for a cancelled visit whose refund has not been read yet:
 * calling it "Paid" even for a moment is what this feature is here to stop.
 */
export function visitPaymentBadge(unit: Unit, group: Group | null, tracking: RefundTracking): RefundBadge | null {
  if (!tracksRefunds(group)) return PAID;
  const detail = tracking.summary?.visits.find((visit) => visit.fulfilment_unit_id === unit.id);
  if (detail !== undefined) return detailBadge(detail);
  return unit.booking_status === "CANCELLED" ? null : PAID;
}

/** One badge for the whole payment, or null when its visits differ and each shows its own. */
export function groupPaymentBadge(group: Group, tracking: RefundTracking): RefundBadge | null {
  const badges = group.units.map((unit) => visitPaymentBadge(unit, group, tracking));
  const first = badges[0] ?? null;
  return badges.every((badge) => badge?.label === first?.label) ? first : null;
}

/** The refunds to show, in visit order: every visit that has something to say, then the rest. */
export function refundsToShow(summary: RefundSummary | undefined, unitId?: string): RefundDetail[] {
  if (summary === undefined) return [];
  const visits = summary.visits.filter(
    (visit) => visit.status !== "NONE" && (unitId === undefined || visit.fulfilment_unit_id === unitId),
  );
  return unitId === undefined && summary.unassigned !== null ? [...visits, summary.unassigned] : visits;
}

export type RefundRow = { key: string; label: string } & (
  | { kind: "money"; value: Money; strong?: boolean }
  | { kind: "date"; value: string }
  | { kind: "text"; value: string }
);

export interface RefundView {
  title: string;
  tone: RefundBadge["tone"];
  message: string;
  rows: RefundRow[];
  references: RefundDetail["references"];
}

const isPositive = (money: Money) => money.amount_paise > 0;

const REFUND_STARTED: readonly RefundState[] = ["IN_PROGRESS", "PROCESSED", "DELAYED"];

/** The visit was cancelled, and a coupon had paid for all of it: no money and no V Coins go back. */
function isCouponOnly(detail: RefundDetail): boolean {
  return (
    REFUND_STARTED.includes(detail.status) &&
    isPositive(detail.coupon_not_refunded) &&
    !isPositive(detail.refund) &&
    !isPositive(detail.coins_value)
  );
}

function detailBadge(detail: RefundDetail): RefundBadge {
  return isCouponOnly(detail) ? { label: "Nothing to return", tone: "neutral" } : REFUND_BADGES[detail.status];
}

function refundMessage(detail: RefundDetail): string {
  if (isCouponOnly(detail)) return "Your coupon covered this visit, so there is no money to return.";
  const message = refundProgress(detail);
  if (detail.fulfilment_unit_id !== null || detail.status === "UNAVAILABLE") return message;
  // Money that paid for no visit: a second payment, or one that arrived too late.
  return detail.is_duplicate
    ? `You were charged twice for this booking, so the second payment is returned to you in full. ${message}`
    : `Your payment arrived after this booking had closed, so it is returned to you. ${message}`;
}

function refundProgress(detail: RefundDetail): string {
  switch (detail.status) {
    case "IN_PROGRESS":
      return isPositive(detail.to_original_payment)
        ? "Usually takes 5–7 working days."
        : "We are returning this to you now.";
    case "PROCESSED":
      return isPositive(detail.to_original_payment)
        ? "We have sent your refund. Your bank may take a few more days to show it."
        : "Your refund is complete.";
    case "DELAYED":
      return "Your refund is taking longer than usual. Our team is checking it. You don't need to do anything.";
    case "NO_REFUND":
      return "The cancellation fee was the full amount, so there is no money to return.";
    case "UNAVAILABLE":
      return "This visit was cancelled. We can't show its refund details here. Contact us and we will check for you.";
    case "NONE":
      return "";
  }
}

function destinationRows(detail: RefundDetail): RefundRow[] {
  const toOriginal = isPositive(detail.to_original_payment);
  const toWallet = isPositive(detail.to_wallet);
  if (toOriginal && toWallet) {
    return [
      { key: "original", label: "To your original payment method", kind: "money", value: detail.to_original_payment },
      { key: "wallet", label: "To your V Solve Hub wallet", kind: "money", value: detail.to_wallet },
    ];
  }
  if (toOriginal) return [{ key: "original", label: "Refund to", kind: "text", value: "Original payment method" }];
  if (toWallet) return [{ key: "wallet", label: "Refund to", kind: "text", value: "V Solve Hub wallet" }];
  return [];
}

function coinRows(detail: RefundDetail): RefundRow[] {
  if (!isPositive(detail.coins_value)) return [];
  if (detail.coins_returned > 0) {
    const coins = detail.coins_returned === 1 ? "1 V Coin" : `${detail.coins_returned} V Coins`;
    return [{ key: "coins", label: "V Coins returned", kind: "text", value: coins }];
  }
  if (detail.status === "PROCESSED") {
    return [{ key: "coins", label: "V Coins", kind: "text", value: "Expired, so not returned" }];
  }
  return [{ key: "coins", label: "Returned as V Coins, worth", kind: "money", value: detail.coins_value }];
}

/** Everything the refund card shows, in order. */
export function refundView(detail: RefundDetail): RefundView {
  const rows: RefundRow[] = [];
  if (isPositive(detail.refund)) {
    rows.push({ key: "refund", label: "Refund amount", kind: "money", value: detail.refund, strong: true });
    if (detail.status !== "PROCESSED" && isPositive(detail.processed)) {
      rows.push({ key: "processed", label: "Already processed", kind: "money", value: detail.processed });
    }
  }
  rows.push(...destinationRows(detail), ...coinRows(detail));
  if (detail.kept !== null && isPositive(detail.kept)) {
    const label = detail.kept_reason === "WORK_DONE" ? "Paid for work done" : "Cancellation fee";
    rows.push({ key: "kept", label, kind: "money", value: detail.kept });
  }
  if (isPositive(detail.coupon_not_refunded)) {
    rows.push({
      key: "coupon",
      label: "Coupon discount, not paid as cash",
      kind: "money",
      value: detail.coupon_not_refunded,
    });
  }
  if (detail.initiated_at !== null) {
    rows.push({ key: "initiated", label: "Started on", kind: "date", value: detail.initiated_at });
  }
  if (detail.processed_at !== null) {
    rows.push({ key: "processed-on", label: "Processed on", kind: "date", value: detail.processed_at });
  }
  const badge = detailBadge(detail);
  return {
    title: detail.status === "UNAVAILABLE" ? "Refund details not available" : badge.label,
    tone: badge.tone,
    message: refundMessage(detail),
    rows,
    references: detail.references,
  };
}
