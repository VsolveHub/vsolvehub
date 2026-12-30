// Ported from frontend/apps/customer/features/payment/view/pay-box.test.tsx
import { fireEvent, render } from "@testing-library/react-native";
import type { PaymentBox, PaymentPreview, PaymentReference } from "@vsolve/query/native";

import { PayBox } from "./pay-box";

jest.mock("@vsolve/mobile-core", () => ({ getApiClient: () => ({}) }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("@vsolve/query/native", () => ({
  ...jest.requireActual("@vsolve/query/native"),
  usePaymentOffers: () => ({ isPending: false, isError: false, data: [] }),
}));

const reference: PaymentReference = { kind: "CHECKOUT", reference_id: "checkout-1" };
const editableReference: PaymentReference = { kind: "SCOPE_AMENDMENT", reference_id: "amendment-1" };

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
    refetch: jest.fn(),
    refresh: jest.fn(),
    couponCode: "",
    applyCoupon: jest.fn(),
    removeCoupon: jest.fn(),
    useCoins: false,
    setUseCoins: jest.fn(),
    useWallet: false,
    setUseWallet: jest.fn(),
  } as unknown as PaymentBox;
}

const show = (value: PaymentBox, paymentReference = reference) => render(<PayBox box={value} reference={paymentReference} />);

test("shows the server's To pay, with no coins row for a customer with no coins", async () => {
  const view = await show(box(preview()));
  expect(view.getByText(/576\.13/)).toBeTruthy();
  expect(view.queryByText(/V Coins/)).toBeNull();
});

test("shows an applied coupon and removes it", async () => {
  const value = box(
    preview({ coupon: { code: "FLAT50", discount_paise: 5_000 }, to_pay_paise: 52_613 }),
  );
  const view = await show(value, editableReference);
  await fireEvent.press(view.getByText("Remove"));
  expect(value.removeCoupon).toHaveBeenCalledTimes(1);
});

test("offers the V Coins switch with what the server says it saves", async () => {
  const value = box(preview({}, { spendable_coins: 1_000, usable_coins: 1_000, saving_paise: 10_000 }));
  const view = await show(value);
  expect(view.getByText(/Use 1,000 · save/)).toBeTruthy();
  await fireEvent(view.getByRole("switch", { name: "V Coins" }), "valueChange", true);
  expect(value.setUseCoins).toHaveBeenCalledWith(true);
});

test("says when waiting coins unlock, with no switch", async () => {
  const view = await show(
    box(preview({}, { pending_coins: 120, next_unlock_coins: 120, next_unlock_at: "2026-12-18T06:00:00Z" })),
  );
  expect(view.getByText(/V Coins unlock on/)).toBeTruthy();
  expect(view.queryByRole("switch")).toBeNull();
});

test("changes nothing once the payment has started", async () => {
  const view = await show(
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
  expect(view.getByText("V Coins (1000)")).toBeTruthy();
  expect(view.queryByRole("switch")).toBeNull();
  expect(view.queryByText("Remove")).toBeNull();
  expect(view.queryByText("Apply coupon")).toBeNull();
});

test("does not offer coupon selection or removal on group payment", async () => {
  const view = await show(box(preview({ coupon: { code: "SAVE50", discount_paise: 5_000 } })));
  expect(view.queryByText("Remove")).toBeNull();
  expect(view.queryByText("Apply coupon")).toBeNull();
});
