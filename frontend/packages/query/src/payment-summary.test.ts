import type { Schemas } from "@vsolve/api-client";
import { describe, expect, it } from "vitest";

import {
  cancellationNotes,
  cancellationRows,
  countedPayments,
  couponSaving,
  duplicatePayments,
  feeReturnedText,
  fundingRows,
  isPaid,
  listAmount,
  paidHeadline,
  paidWith,
  returnedRows,
  summaryBadge,
  totalRows,
  type CancellationPreview,
  type PaymentSummary,
  type SummaryPayment,
} from "./payment-summary";

const rupees = (paise: number) => `₹${paise / 100}`;

/** The reference booking: a ₹358.93 bill, ₹100 coupon, ₹258.93 paid. */
function payment(overrides: Partial<SummaryPayment> = {}): SummaryPayment {
  return {
    id: "payment-1",
    label: "Booking",
    purpose: "BOOKING_GROUP",
    status: "PAID",
    bill_paise: 35_893,
    coupon_code: "SAVE100",
    coupon_discount_paise: 10_000,
    coins_used: 0,
    coin_value_paise: 0,
    wallet_paise: 0,
    online_paise: 25_893,
    customer_paid_paise: 25_893,
    paid_at: "2026-12-29T10:00:00Z",
    is_duplicate: false,
    ...overrides,
  };
}

function summary(overrides: Partial<PaymentSummary> = {}): PaymentSummary {
  return {
    ...payment(),
    currency: "INR",
    status: "PAID",
    due_paise: 0,
    cash_refunded_paise: 0,
    wallet_refunded_paise: 0,
    online_refunded_paise: 0,
    coins_returned: 0,
    coins_expired: 0,
    coupon_refund_share_paise: 0,
    gross_refunded_paise: 0,
    refund_pending_paise: 0,
    payments: [payment()],
    refunds: [],
    ...overrides,
  } as PaymentSummary;
}

describe("the bill and what was paid", () => {
  it("shows the bill, the coupon and the customer's own payment", () => {
    expect(totalRows(payment())).toEqual([
      { key: "bill", label: "Bill total", paise: 35_893 },
      { key: "coupon", label: "Coupon · SAVE100", paise: 10_000, minus: true },
      { key: "paid", label: "Total paid", paise: 25_893, strong: true },
    ]);
  });

  it("leaves the coupon out when none was used, and keeps a paid total of nothing", () => {
    const covered = payment({ coupon_discount_paise: 35_893, online_paise: 0, customer_paid_paise: 0 });
    expect(totalRows(covered).at(-1)).toMatchObject({ label: "Total paid", paise: 0 });
    expect(totalRows(payment({ coupon_discount_paise: 0 })).map((row) => row.key)).toEqual(["bill", "paid"]);
  });
});

describe("how it was paid", () => {
  const mixed = payment({ coins_used: 100, coin_value_paise: 1_000, wallet_paise: 5_000, online_paise: 19_893 });

  it("lists V Coins, wallet and online as payment, and leaves out what was not used", () => {
    expect(fundingRows(mixed).map((row) => [row.label, row.paise])).toEqual([
      ["100 V Coins", 1_000],
      ["Wallet", 5_000],
      ["Online payment", 19_893],
    ]);
    expect(fundingRows(payment()).map((row) => row.label)).toEqual(["Online payment"]);
  });

  it.each([
    [payment(), "Paid online"],
    [payment({ wallet_paise: 25_893, online_paise: 0 }), "Paid using your wallet"],
    [payment({ coin_value_paise: 25_893, online_paise: 0 }), "Paid using V Coins"],
    [payment({ wallet_paise: 5_000 }), "Paid using your wallet and an online payment"],
    [mixed, "Paid using V Coins, your wallet and an online payment"],
    [payment({ online_paise: 0, coupon_discount_paise: 35_893 }), "Covered by coupon"],
    [payment({ online_paise: 0, coupon_discount_paise: 0 }), "No payment required"],
  ])("says it in words (%#)", (paid, words) => {
    expect(paidWith(paid)).toBe(words);
  });

  it("says what was paid on the confirmation, never the bill", () => {
    expect(paidHeadline(payment(), rupees)).toBe("Paid ₹258.93");
    expect(couponSaving(payment(), rupees)).toBe("Coupon applied · You saved ₹100");
    expect(paidHeadline(payment({ customer_paid_paise: 0 }), rupees)).toBe("No payment required");
    expect(couponSaving(payment({ coupon_discount_paise: 0 }), rupees)).toBeNull();
  });
});

describe("lists", () => {
  const pending = { to_pay_paise: 25_893 } as Schemas["PendingPayment"];

  it("shows what was paid for the whole booking, and what is due before that", () => {
    expect(listAmount(summary(), pending)).toEqual({ label: "Paid", paise: 25_893 });
    expect(listAmount(summary({ payments: [] }), pending)).toEqual({ label: "To pay", paise: 25_893 });
    expect(listAmount(summary({ customer_paid_paise: 0 }), null)).toEqual({ label: "Covered by coupon", paise: 0 });
    expect(listAmount(summary({ payments: [] }), null)).toBeNull();
  });

  it("counts a payment taken twice once, and still names the second", () => {
    const twice = summary({ payments: [payment(), payment({ id: "payment-2", is_duplicate: true })] });
    expect(countedPayments(twice).map((item) => item.id)).toEqual(["payment-1"]);
    expect(duplicatePayments(twice).map((item) => item.id)).toEqual(["payment-2"]);
  });

  it("an open payment is not a paid one", () => {
    expect(isPaid(summary({ payments: [payment({ status: "PENDING" })] }))).toBe(false);
    expect(isPaid(null)).toBe(false);
  });
});

describe("what came back", () => {
  it("is money returned or on its way, never the bill reversed", () => {
    const refunded = summary({ cash_refunded_paise: 5_000, refund_pending_paise: 2_000, gross_refunded_paise: 9_000 });
    expect(returnedRows(refunded)).toEqual([
      { key: "refunded", label: "Refunded to you", paise: 5_000 },
      { key: "pending", label: "Refund on its way", paise: 2_000 },
    ]);
    expect(returnedRows(summary())).toEqual([]);
  });

  it("tells a delayed refund from one that arrived", () => {
    expect(summaryBadge(summary({ status: "REFUND_DELAYED" }))).toEqual({ label: "Refund delayed", tone: "warning" });
    expect(summaryBadge(summary({ status: "REFUNDED" }))?.label).toBe("Refunded");
    expect(summaryBadge(summary({ status: "NOT_PAID" }))).toBeNull();
  });

  it("names a returned booking fee by what was really paid", () => {
    expect(feeReturnedText(summary(), rupees)).toBe("What you paid, ₹258.93, is returned");
    expect(feeReturnedText(undefined, rupees)).toBe("Your booking fee is returned");
  });
});

describe("cancelling", () => {
  function preview(overrides: Partial<CancellationPreview> = {}): CancellationPreview {
    return {
      band_code: "FREE",
      fee_paise: 0,
      fee_waiver: "",
      refund_paise: 25_893,
      refund_online_paise: 25_893,
      refund_wallet_paise: 0,
      coins_returned: 0,
      coupon_share_paise: 10_000,
      currency: "INR",
      ...overrides,
    } as CancellationPreview;
  }

  it("shows the fee and what comes back, and says a coupon is not returned as money", () => {
    expect(cancellationRows(preview()).map((row) => [row.key, row.paise])).toEqual([
      ["fee", 0],
      ["refund", 25_893],
    ]);
    expect(cancellationNotes(preview(), rupees)).toEqual([
      "Your coupon covered ₹100 of this bill, so that part is not returned as money.",
      "Money goes back to the way you paid, usually within 5–7 working days.",
    ]);
  });

  it("splits wallet and online only when both are returned, and names the coins", () => {
    const mixed = preview({ refund_wallet_paise: 5_000, refund_online_paise: 20_893, coins_returned: 1 });
    expect(cancellationRows(mixed).map((row) => row.key)).toEqual(["fee", "wallet", "online", "refund"]);
    expect(cancellationNotes(mixed, rupees)[0]).toBe("1 V Coin come back too.");
    const walletOnly = preview({ refund_wallet_paise: 25_893, refund_online_paise: 0, coupon_share_paise: 0 });
    expect(cancellationNotes(walletOnly, rupees)).toEqual(["The money goes back to your wallet."]);
  });
});
