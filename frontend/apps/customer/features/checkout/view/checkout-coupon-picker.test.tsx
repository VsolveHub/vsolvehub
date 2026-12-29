import { fireEvent, render, screen } from "@testing-library/react";
import type { PaymentBox, PaymentReference } from "@vsolve/query";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api/browser", () => ({ getApiClient: () => ({}) }));
vi.mock("@vsolve/query", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@vsolve/query")>()),
  usePaymentOffers: () => ({ isPending: false, isError: false, data: [{ code: "SAVE50", title: "Save ₹50", customer_line: "On this booking", saving_paise: 5_000 }] }),
}));

const { CheckoutCouponPicker } = await import("./checkout-coupon-picker");

const reference: PaymentReference = { kind: "PLAN_QUOTE", reference_id: "quote-1" };

function couponBox(): PaymentBox {
  return {
    preview: { coupon: null, coupon_error: null },
    ready: true,
    error: null,
    applyCoupon: vi.fn(),
    removeCoupon: vi.fn(),
    refetch: vi.fn(),
  } as unknown as PaymentBox;
}

describe("CheckoutCouponPicker", () => {
  it("opens the shared offer picker and applies a listed code", () => {
    const box = couponBox();
    render(<CheckoutCouponPicker box={box} reference={reference} />);

    fireEvent.click(screen.getByRole("button", { name: /Apply coupon/ }));
    fireEvent.click(screen.getByRole("button", { name: "Apply SAVE50" }));

    expect(box.applyCoupon).toHaveBeenCalledWith("SAVE50");
  });

  it("shows the chosen code with a remove action", () => {
    const box = { ...couponBox(), preview: { coupon: { code: "SAVE50", discount_paise: 5_000 } } } as unknown as PaymentBox;
    render(<CheckoutCouponPicker box={box} reference={reference} />);
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(box.removeCoupon).toHaveBeenCalledOnce();
  });
});
