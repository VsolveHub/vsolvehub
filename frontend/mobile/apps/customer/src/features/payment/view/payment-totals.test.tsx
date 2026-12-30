// Ported from frontend/apps/customer/features/payment/view/payment-totals.test.tsx
import { render } from "@testing-library/react-native";

import { paidSummary } from "@/features/bookings/fixtures";

import { PaymentTotals } from "./payment-totals";

test("keeps bill, coupon, total paid and ways of paying apart", async () => {
  const view = await render(
    <PaymentTotals
      summary={paidSummary({ coins_used: 100, coin_value_paise: 1_000, wallet_paise: 5_000, online_paise: 19_893 })}
    />,
  );

  for (const text of [
    "Bill total", "₹358.93", "Coupon · SAVE100", "Total paid", "₹258.93", "How you paid",
    "100 V Coins", "₹10", "Wallet", "₹50", "Online payment", "₹198.93",
  ]) {
    expect(view.getByText(text)).toBeTruthy();
  }
  expect(view.queryByText("Returned to you")).toBeNull();
});

test("shows money returned and on its way apart, and says when a payment was taken twice", async () => {
  const summary = paidSummary({}, { cash_refunded_paise: 5_000, refund_pending_paise: 2_000 });
  const view = await render(
    <PaymentTotals
      summary={{ ...summary, payments: [...summary.payments, { ...summary.payments[0]!, id: "again", is_duplicate: true }] }}
    />,
  );

  expect(view.getByText("Refunded to you")).toBeTruthy();
  expect(view.getByText("₹50")).toBeTruthy();
  expect(view.getByText("Refund on its way")).toBeTruthy();
  expect(view.getByText("₹20")).toBeTruthy();
  expect(view.getByText(/You were charged twice/)).toBeTruthy();
});
