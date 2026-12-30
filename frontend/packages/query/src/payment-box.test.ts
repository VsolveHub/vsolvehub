import { ApiRequestError } from "@vsolve/api-client";
import { describe, expect, it } from "vitest";

import { isPaymentPreviewChanged, paymentFunding, type PaymentPreview } from "./payment-box";

function preview(overrides: Partial<PaymentPreview> = {}): PaymentPreview {
  return {
    amount_paise: 57_613,
    price_paise: 49_900,
    taxes_and_fee_paise: 7_713,
    deposit_paise: 0,
    lines: [],
    payment_attempt_id: null,
    coupon: null,
    coupon_error: null,
    coins: {
      allowed: true,
      usable_coins: 0,
      saving_paise: 0,
      applied_coins: 0,
      discount_paise: 0,
      spendable_coins: 0,
      pending_coins: 0,
      next_unlock_coins: 0,
      next_unlock_at: null,
    },
    wallet: { allowed: true, balance_paise: 0, applied_paise: 0 },
    to_pay_paise: 57_613,
    ...overrides,
  };
}

describe("paymentFunding", () => {
  it("sends no coupon and no coins when neither is applied", () => {
    expect(paymentFunding(preview())).toEqual({
      coupon_code: "",
      coin_burn_amount: 0,
      expected_to_pay_paise: 57_613,
    });
  });

  it("sends what the server applied, and the To pay it worked out", () => {
    const base = preview();
    expect(
      paymentFunding(
        preview({
          coupon: { code: "FLAT50", discount_paise: 5_000 },
          coins: { ...base.coins, applied_coins: 1_000, discount_paise: 10_000 },
          to_pay_paise: 42_613,
        }),
      ),
    ).toEqual({ coupon_code: "FLAT50", coin_burn_amount: 1_000, expected_to_pay_paise: 42_613 });
  });

  it("sends only the coins the server would use, not the whole balance", () => {
    const base = preview();
    const funding = paymentFunding(
      preview({ coins: { ...base.coins, spendable_coins: 5_000, usable_coins: 1_052 } }),
    );
    expect(funding.coin_burn_amount).toBe(0);
  });

  it("does not send a code the server refused", () => {
    const funding = paymentFunding(
      preview({ coupon_error: { code: "coupon_expired", message: "This offer has ended." } }),
    );
    expect(funding.coupon_code).toBe("");
  });
});

describe("isPaymentPreviewChanged", () => {
  const error = (code: string) =>
    new ApiRequestError(409, {
      code,
      message: "",
      details: null,
      retryable: false,
      request_id: null,
    });

  it("recognises the server's refusal", () => {
    expect(isPaymentPreviewChanged(error("payment_preview_changed"))).toBe(true);
  });

  it("leaves other conflicts and other errors alone", () => {
    expect(isPaymentPreviewChanged(error("payment_conflict"))).toBe(false);
    expect(isPaymentPreviewChanged(new Error("offline"))).toBe(false);
  });
});
