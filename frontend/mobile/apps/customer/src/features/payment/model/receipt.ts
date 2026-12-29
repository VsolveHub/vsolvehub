// Ported from frontend/apps/customer/features/payment/model/receipt.ts
import type { Schemas } from "@vsolve/api-client";

import { cleanServiceLabel, linePresentationLabel } from "@/features/bookings/view/booking-format";

/**
 * What the receipt screen shows, read from the Booking Group and its Order.
 *
 * Amounts are server fields rendered as sent. The one sum made here is `totalPaid`.
 * The only choices made here are which rows a Customer reads and what they are called.
 *
 * ## What this screen never says
 *
 * The issuer's legal entity, address and GSTIN. The document's own title comes from the server
 * (`TaxDocument.title`, contract 1.78.0): "Payment receipt" until V Solve Hub's GSTIN is
 * configured, "Tax invoice" after. A screen that called itself a tax invoice, or said GST was
 * included, before then would be making a claim nobody can make. The PDF is the formal document
 * and carries exactly what the backend is configured to state.
 */

type Money = Schemas["Money"];
type Order = Schemas["Order"];
type PaymentSplit = Schemas["OrderPaymentSplit"];
type TaxDocument = Schemas["TaxDocument"];
type FulfilmentUnit = Schemas["FulfilmentUnit"];
type FulfilmentUnitLine = Schemas["FulfilmentUnitLine"];

export const ORDER_STATUS_LABELS: Record<Order["status"], string> = {
  CONFIRMED: "Paid",
  CANCELLED: "Cancelled",
  REFUNDING: "Refund in progress",
  REFUNDED: "Refunded",
};

export interface ReceiptLine {
  id: string;
  label: string;
  amount: Money;
}

/**
 * A row's name on a bill.
 *
 * A service is its name, with "× N" only when more than one was booked. Older bookings stored
 * "Cupboard / Hinge Repair x 1", so the stored count is removed before the real one is added.
 * Charge rows are named by kind, as on the booking and checkout screens.
 */
export function receiptLineLabel(line: FulfilmentUnitLine): string {
  if (line.kind !== "SERVICE") return linePresentationLabel(line);
  const name = cleanServiceLabel(line.label, line.quantity);
  return line.quantity > 1 ? `${name} × ${line.quantity}` : name;
}

/**
 * The rows of one visit a Customer was charged for.
 *
 * A ₹0 charge row is not a charge (the booking and checkout screens leave it out too). Bookings
 * made before quotes stopped writing them carry a "Minimum visit charge top-up ₹0" row.
 */
export function receiptLines(unit: FulfilmentUnit): ReceiptLine[] {
  return unit.lines
    .filter((line) => line.kind === "SERVICE" || line.amount.amount_paise !== 0)
    .map((line) => ({ id: line.id, label: receiptLineLabel(line), amount: line.amount }));
}

/** The end of a visit's arrival window: the server sends its start and its length. */
export function arrivalEndsAt(unit: FulfilmentUnit): string {
  return new Date(Date.parse(unit.starts_at) + unit.arrival_window_minutes * 60_000).toISOString();
}

/**
 * How the money was paid, when wallet money or V Coins were part of it.
 *
 * Null for a plain online payment, where the total paid already says everything. A coupon is not
 * a way of paying: it comes off the bill (see `couponDiscount`).
 */
export function walletOrCoinsSplit(order: Order): PaymentSplit | null {
  const split = order.payment_split;
  if (split == null) return null;
  return split.wallet.amount_paise > 0 || split.coin_discount.amount_paise > 0 ? split : null;
}

/** What a coupon took off the bill, or null when none was used. */
export function couponDiscount(order: Order): Money | null {
  const coupon = order.payment_split?.coupon;
  return coupon != null && coupon.amount_paise > 0 ? coupon : null;
}

/** What the Customer paid: the bill less the coupon. The Order total is the bill before it. */
export function totalPaid(order: Order): Money {
  const coupon = couponDiscount(order);
  if (coupon === null) return order.total;
  return { ...order.total, amount_paise: order.total.amount_paise - coupon.amount_paise };
}

/** The document issued for the payment. Null until the server has issued one. */
export function paymentDocument(order: Order): TaxDocument | null {
  return order.tax_documents.find((document) => document.kind === "INVOICE") ?? null;
}

/** What the screen calls the document: the server's word for it, never a stronger one. */
export function documentTitle(document: TaxDocument | null): string {
  return document?.title ?? "Payment receipt";
}

export function isTaxInvoice(document: TaxDocument | null): boolean {
  return document?.title === "Tax invoice";
}

/** Any document on this order was issued while payments ran in test mode. */
export function hasTestDocument(order: Order): boolean {
  return order.tax_documents.some((document) => document.is_test);
}

/** `payment-receipt-INV-2026-27-25.pdf`: what the document is, then its number. */
export function pdfFileName(document: TaxDocument): string {
  return `${document.title.toLowerCase().replaceAll(" ", "-")}-${document.number}.pdf`;
}
