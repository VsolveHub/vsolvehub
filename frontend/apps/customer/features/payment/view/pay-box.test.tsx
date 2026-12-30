import { fireEvent, render, screen } from "@testing-library/react";
import type { PaymentBox, PaymentPreview, PaymentReference } from "@vsolve/query";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api/browser", () => ({ getApiClient: () => ({}) }));
vi.mock("@vsolve/query", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@vsolve/query")>()),
  usePaymentOffers: () => ({ isPending: false, isError: false, data: [] }),
}));

const { PayBox } = await import("./pay-box");

const reference: PaymentReference = { kind: "CHECKOUT", reference_id: "checkout-1" };

function preview(
  overrides: Partial<PaymentPreview> = {},
  coins: Partial<PaymentPreview["coins"]> = {},
): PaymentPreview {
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
      ...coins,
    },
    wallet: { allowed: true, balance_paise: 0, applied_paise: 0 },
    to_pay_paise: 57_613,
    ...overrides,
  };
}

function box(data: PaymentPreview): PaymentBox {
  return {
    preview: data,
    funding: null,
    ready: true,
    locked: data.payment_attempt_id !== null,
    isLoading: false,
    error: null,
    refetch: vi.fn(),
    refresh: vi.fn(),
    couponCode: "",
    applyCoupon: vi.fn(),
    removeCoupon: vi.fn(),
    useCoins: false,
    setUseCoins: vi.fn(),
    useWallet: false,
    setUseWallet: vi.fn(),
  } as unknown as PaymentBox;
}

const editableReference: PaymentReference = { kind: "SCOPE_AMENDMENT", reference_id: "amendment-1" };
const show = (value: PaymentBox, paymentReference = reference) => render(<PayBox box={value} reference={paymentReference} />);

describe("PayBox", () => {
  it("shows the server's To pay, with no coins row for a customer with no coins", () => {
    show(box(preview()));
    expect(screen.getByText("To pay").parentElement).toHaveTextContent("576.13");
    expect(screen.queryByText(/V Coins/)).not.toBeInTheDocument();
  });

  it("shows an applied coupon and removes it", () => {
    const value = box(
      preview({ coupon: { code: "FLAT50", discount_paise: 5_000 }, to_pay_paise: 52_613 }),
    );
    show(value, editableReference);
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(value.removeCoupon).toHaveBeenCalledTimes(1);
  });

  it("offers the V Coins switch with what the server says it saves", () => {
    const value = box(
      preview({}, { spendable_coins: 1_000, usable_coins: 1_000, saving_paise: 10_000 }),
    );
    show(value);
    expect(screen.getByText(/Use 1,000 · save/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("switch"));
    expect(value.setUseCoins).toHaveBeenCalledWith(true);
  });

  it("says when waiting coins unlock, with no switch", () => {
    show(
      box(
        preview({}, {
          pending_coins: 120,
          next_unlock_coins: 120,
          next_unlock_at: "2026-12-18T06:00:00Z",
        }),
      ),
    );
    expect(screen.getByText(/120 V Coins unlock on 18 Dec/)).toBeInTheDocument();
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
  });

  it("applying a code does not submit a form the box is inside", () => {
    const value = box(preview());
    const onSubmit = vi.fn();
    render(
      <form onSubmit={onSubmit}>
        <PayBox box={value} reference={editableReference} />
      </form>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Apply coupon" }));
    fireEvent.change(screen.getByLabelText("Coupon code"), { target: { value: "flat50" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(value.applyCoupon).toHaveBeenCalledWith("FLAT50");
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("changes nothing once the payment has started", () => {
    show(
      box(
        preview(
          {
            payment_attempt_id: "attempt-1",
            coupon: { code: "FLAT50", discount_paise: 5_000 },
            to_pay_paise: 42_613,
          },
          { applied_coins: 1_000, discount_paise: 10_000 },
        ),
      ),
    );
    expect(screen.getByText("V Coins (1000)")).toBeInTheDocument();
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Remove" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Apply coupon" })).not.toBeInTheDocument();
  });

  it("does not offer coupon selection or removal on group payment", () => {
    show(box(preview({ coupon: { code: "SAVE50", discount_paise: 5000 } })));
    expect(screen.queryByRole("button", { name: "Remove" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Apply coupon" })).not.toBeInTheDocument();
  });
});
