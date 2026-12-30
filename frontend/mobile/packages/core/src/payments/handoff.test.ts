import { razorpayCheckoutHtml } from "./checkout-html";
import { handoffTarget, type PaymentAttemptDetail } from "./handoff";

jest.mock("../api/client", () => ({ getApiClient: () => ({}) }));

/** A ₹358.93 bill with a ₹100 coupon: ₹258.93 is left to pay online. */
function attempt(overrides: Partial<PaymentAttemptDetail> = {}): PaymentAttemptDetail {
  return {
    id: "attempt-1",
    provider: "razorpay",
    provider_public_key: "rzp_test_key",
    provider_order_id: "order_1",
    status: "CREATED",
    amount: { amount_paise: 35_893, currency: "INR" },
    coupon_discount_paise: 10_000,
    wallet_reserved_paise: 0,
    coin_discount_paise: 0,
    razorpay_amount_paise: 25_893,
    ...overrides,
  } as PaymentAttemptDetail;
}

test("Razorpay opens for what is paid online, never the bill", () => {
  const target = handoffTarget(attempt());

  expect(target?.amountPaise).toBe(25_893);
  const html = razorpayCheckoutHtml(target!);
  expect(html).toContain('"amount":25893');
  expect(html).not.toContain("35893");
});

test("coins and wallet money are taken off what Razorpay asks for", () => {
  const mixed = attempt({ wallet_reserved_paise: 5_000, coin_discount_paise: 1_000, razorpay_amount_paise: 19_893 });

  expect(handoffTarget(mixed)?.amountPaise).toBe(19_893);
});

test("nothing opens when there is nothing left to pay online", () => {
  expect(handoffTarget(attempt({ razorpay_amount_paise: 0 }))).toBeNull();
});

test.each(["AUTHORIZED", "CAPTURED", "FAILED", "EXPIRED", "REFUNDED"] as const)(
  "a payment that is already %s is never opened again",
  (status) => {
    expect(handoffTarget(attempt({ status }))).toBeNull();
  },
);
