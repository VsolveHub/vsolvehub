"use client";

/**
 * What a Customer was billed, paid and got back, in words. Shared by the website and the Expo app,
 * so both show the same rows with the same names.
 *
 * Every amount is a field of Django's `PaymentSummary`. Nothing here adds, subtracts or rounds
 * money; it only picks which fields to show and what to call them.
 */

import type { Schemas } from "@vsolve/api-client";

export type PaymentSummary = Schemas["PaymentSummary"];
export type SummaryPayment = Schemas["SummaryPayment"];
export type PendingPayment = Schemas["PendingPayment"];

export interface MoneyRow {
  key: string;
  label: string;
  paise: number;
  /** Shown with a minus: it makes the total smaller. */
  minus?: boolean;
  strong?: boolean;
}

/** What every payment, one payment and one payment's receipt have in common. */
type Funding = Pick<
  SummaryPayment,
  | "bill_paise"
  | "coupon_code"
  | "coupon_discount_paise"
  | "coins_used"
  | "coin_value_paise"
  | "wallet_paise"
  | "online_paise"
  | "customer_paid_paise"
>;

export function coinsLabel(coins: number): string {
  return coins === 1 ? "1 V Coin" : `${coins.toLocaleString("en-IN")} V Coins`;
}

export function couponLabel(code: string): string {
  return code ? `Coupon · ${code}` : "Coupon";
}

/** Whether the Customer has paid for this, with money, coins or a coupon. */
export function isPaid(summary: PaymentSummary | null | undefined): summary is PaymentSummary {
  return summary != null && summary.payments.some((payment) => payment.status === "PAID");
}

/** Bill total, the coupon, and what the Customer paid. The last two only when they add something. */
export function totalRows(paid: Funding): MoneyRow[] {
  const rows: MoneyRow[] = [{ key: "bill", label: "Bill total", paise: paid.bill_paise }];
  if (paid.coupon_discount_paise > 0) {
    rows.push({
      key: "coupon",
      label: couponLabel(paid.coupon_code),
      paise: paid.coupon_discount_paise,
      minus: true,
    });
  }
  rows.push({ key: "paid", label: "Total paid", paise: paid.customer_paid_paise, strong: true });
  return rows;
}

/** "How you paid": only the ways that were used. Empty when a coupon covered everything. */
export function fundingRows(paid: Funding): MoneyRow[] {
  const rows: MoneyRow[] = [];
  if (paid.coin_value_paise > 0) {
    rows.push({ key: "coins", label: coinsLabel(paid.coins_used), paise: paid.coin_value_paise });
  }
  if (paid.wallet_paise > 0) rows.push({ key: "wallet", label: "Wallet", paise: paid.wallet_paise });
  if (paid.online_paise > 0) {
    rows.push({ key: "online", label: "Online payment", paise: paid.online_paise });
  }
  return rows;
}

/** One sentence for how it was paid. */
export function paidWith(paid: Funding): string {
  const ways: string[] = [];
  if (paid.coin_value_paise > 0) ways.push("V Coins");
  if (paid.wallet_paise > 0) ways.push("your wallet");
  if (paid.online_paise > 0) {
    if (ways.length === 0) return "Paid online";
    ways.push("an online payment");
  }
  if (ways.length === 0) {
    return paid.coupon_discount_paise > 0 ? "Covered by coupon" : "No payment required";
  }
  const last = ways.pop();
  return `Paid using ${ways.length > 0 ? `${ways.join(", ")} and ${last}` : last}`;
}

export type CancellationPreview = Schemas["CancellationPreview"];

/** What cancelling a visit costs and returns, before it is confirmed. Every row is a server field. */
export function cancellationRows(preview: CancellationPreview): MoneyRow[] {
  const rows: MoneyRow[] = [{ key: "fee", label: "Cancellation fee", paise: preview.fee_paise }];
  if (preview.refund_wallet_paise > 0 && preview.refund_online_paise > 0) {
    rows.push({ key: "wallet", label: "To your wallet", paise: preview.refund_wallet_paise });
    rows.push({ key: "online", label: "To the way you paid online", paise: preview.refund_online_paise });
  }
  rows.push({ key: "refund", label: "Back to you", paise: preview.refund_paise, strong: true });
  return rows;
}

/** The V Coins, the coupon and the route of a cancellation refund, one sentence each. */
export function cancellationNotes(
  preview: CancellationPreview,
  format: (paise: number) => string,
): string[] {
  const notes: string[] = [];
  if (preview.coins_returned > 0) notes.push(`${coinsLabel(preview.coins_returned)} come back too.`);
  if (preview.coupon_share_paise > 0) {
    notes.push(
      `Your coupon covered ${format(preview.coupon_share_paise)} of this bill, so that part is not returned as money.`,
    );
  }
  if (preview.refund_online_paise > 0) {
    notes.push("Money goes back to the way you paid, usually within 5–7 working days.");
  } else if (preview.refund_wallet_paise > 0) {
    notes.push("The money goes back to your wallet.");
  }
  return notes;
}

/** The start of "… and we find another crew", for a booking fee that is returned in full. */
export function feeReturnedText(
  summary: PaymentSummary | null | undefined,
  format: (paise: number) => string,
): string {
  return isPaid(summary) && summary.customer_paid_paise > 0
    ? `What you paid, ${format(summary.customer_paid_paise)}, is returned`
    : "Your booking fee is returned";
}

/** What came back and what is still on its way. Money first; V Coins are counted, not priced. */
export function returnedRows(summary: PaymentSummary): MoneyRow[] {
  const rows: MoneyRow[] = [];
  if (summary.cash_refunded_paise > 0) {
    rows.push({ key: "refunded", label: "Refunded to you", paise: summary.cash_refunded_paise });
  }
  if (summary.refund_pending_paise > 0) {
    rows.push({
      key: "pending",
      label: summary.status === "REFUND_DELAYED" ? "Refund delayed" : "Refund on its way",
      paise: summary.refund_pending_paise,
    });
  }
  return rows;
}

export interface SummaryBadge {
  label: string;
  tone: "success" | "warning" | "info" | "neutral";
}

const BADGES: Record<PaymentSummary["status"], SummaryBadge | null> = {
  NOT_PAID: null,
  PENDING: { label: "Payment pending", tone: "warning" },
  FAILED: { label: "Payment failed", tone: "warning" },
  PAID: { label: "Paid", tone: "success" },
  REFUND_PENDING: { label: "Refund in progress", tone: "info" },
  REFUND_DELAYED: { label: "Refund delayed", tone: "warning" },
  PARTIALLY_REFUNDED: { label: "Partly refunded", tone: "info" },
  REFUNDED: { label: "Refunded", tone: "neutral" },
};

export function summaryBadge(summary: PaymentSummary): SummaryBadge | null {
  return BADGES[summary.status];
}

/** The payments that count, oldest first. A payment taken twice is on its own list below. */
export function countedPayments(summary: PaymentSummary): SummaryPayment[] {
  return summary.payments.filter((payment) => payment.status === "PAID" && !payment.is_duplicate);
}

/** Money taken twice for one thing, and on its way back or already returned. */
export function duplicatePayments(summary: PaymentSummary): SummaryPayment[] {
  return summary.payments.filter((payment) => payment.is_duplicate);
}

/** What to say about them, or null when every payment counts. */
export function duplicateNote(summary: PaymentSummary): string | null {
  if (duplicatePayments(summary).length === 0) return null;
  const returns = summary.refunds.filter((refund) => refund.is_duplicate);
  const isReturned = returns.length > 0 && returns.every((refund) => refund.status === "SUCCEEDED");
  if (countedPayments(summary).length === 0) {
    // An earlier try that went through late, while its replacement is still unpaid.
    return isReturned
      ? "An earlier payment arrived too late to use. We returned it in full."
      : "An earlier payment arrived too late to use. We are returning it in full.";
  }
  return isReturned
    ? "You were charged twice. We returned the second payment in full."
    : "You were charged twice. We are returning the second payment in full.";
}

export interface FeeRefundView {
  title: string;
  message: string;
  badge: SummaryBadge | null;
  rows: MoneyRow[];
}

/** A booking fee we give back: what it came to for this Customer, and whether it has arrived. */
export function feeRefundView(summary: PaymentSummary): FeeRefundView {
  const rows = returnedRows(summary);
  const badge = summaryBadge(summary);
  if (rows.length > 0) {
    return {
      title: summary.refund_pending_paise > 0 ? "Your booking fee is being returned" : "Your booking fee was returned",
      message: "It goes back the way you paid it.",
      badge,
      rows,
    };
  }
  if (summary.coin_value_paise > 0) {
    return {
      title: summary.status === "REFUNDED" ? "Your booking fee was returned" : "Your booking fee is being returned",
      message: "You paid with V Coins, so they go back to your balance.",
      badge,
      rows,
    };
  }
  return {
    title: "This booking ended",
    message: "Your coupon covered the booking fee, so there is no money to return.",
    badge: null,
    rows,
  };
}

/**
 * The one amount a list shows for a booking: what is due while it waits to be paid, what the
 * Customer paid after that. Null when there is nothing true to show.
 */
export function listAmount(
  summary: PaymentSummary | null | undefined,
  pending: PendingPayment | null | undefined,
): { label: string; paise: number } | null {
  if (isPaid(summary)) {
    return summary.customer_paid_paise === 0
      ? { label: "Covered by coupon", paise: 0 }
      : { label: "Paid", paise: summary.customer_paid_paise };
  }
  return pending != null ? { label: "To pay", paise: pending.to_pay_paise } : null;
}

/** For the paid screen: the headline under "Booking confirmed" and the coupon line, if any. */
export function paidHeadline(paid: Funding, format: (paise: number) => string): string {
  return paid.customer_paid_paise === 0 ? "No payment required" : `Paid ${format(paid.customer_paid_paise)}`;
}

export function couponSaving(paid: Funding, format: (paise: number) => string): string | null {
  return paid.coupon_discount_paise > 0
    ? `Coupon applied · You saved ${format(paid.coupon_discount_paise)}`
    : null;
}
