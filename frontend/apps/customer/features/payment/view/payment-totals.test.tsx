import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { paidSummary } from "@/features/bookings/fixtures";

import { PaymentTotals } from "./payment-totals";

const row = (label: string) => screen.getByText(label).nextElementSibling;

describe("PaymentTotals", () => {
  it("keeps bill, coupon, total paid and ways of paying apart", () => {
    render(
      <PaymentTotals
        summary={paidSummary({ coins_used: 100, coin_value_paise: 1_000, wallet_paise: 5_000, online_paise: 19_893 })}
      />,
    );

    expect(row("Bill total")).toHaveTextContent("₹358.93");
    expect(row("Coupon · SAVE100")).toHaveTextContent("−₹100");
    expect(row("Total paid")).toHaveTextContent("₹258.93");
    expect(screen.getByRole("heading", { name: "How you paid" })).toBeInTheDocument();
    expect(row("100 V Coins")).toHaveTextContent("₹10");
    expect(row("Wallet")).toHaveTextContent("₹50");
    expect(row("Online payment")).toHaveTextContent("₹198.93");
    expect(screen.queryByText("Returned to you")).not.toBeInTheDocument();
  });

  it("names a payment for additional work on its own line", () => {
    const summary = paidSummary();
    render(
      <PaymentTotals
        summary={{
          ...summary,
          bill_paise: 45_893,
          customer_paid_paise: 35_893,
          online_paise: 35_893,
          payments: [
            ...summary.payments,
            { ...summary.payments[0]!, id: "payment-2", label: "Additional work", bill_paise: 10_000, coupon_code: "", coupon_discount_paise: 0, online_paise: 10_000, customer_paid_paise: 10_000 },
          ],
        }}
      />,
    );

    expect(row("Additional work")).toHaveTextContent("₹100");
    expect(row("Bill total")).toHaveTextContent("₹458.93");
  });

  it("shows money returned and on its way apart, and says when a payment was taken twice", () => {
    const summary = paidSummary({}, { cash_refunded_paise: 5_000, refund_pending_paise: 25_893, coins_returned: 20 });
    render(
      <PaymentTotals
        summary={{ ...summary, payments: [...summary.payments, { ...summary.payments[0]!, id: "again", is_duplicate: true }] }}
      />,
    );

    expect(row("Refunded to you")).toHaveTextContent("₹50");
    expect(row("Refund on its way")).toHaveTextContent("₹258.93");
    expect(screen.getByText("20 V Coins returned")).toBeInTheDocument();
    expect(screen.getByText(/You were charged twice/)).toBeInTheDocument();
    // The second charge is in no total.
    expect(row("Bill total")).toHaveTextContent("₹358.93");
  });

  it("wraps a long coupon code and keeps a large amount whole", () => {
    render(
      <PaymentTotals
        summary={paidSummary({ coupon_code: "MONSOONFESTIVALSPECIALSAVINGS2026", bill_paise: 1_234_567_890, customer_paid_paise: 1_234_557_890 })}
      />,
    );

    expect(screen.getByText("Coupon · MONSOONFESTIVALSPECIALSAVINGS2026")).toHaveClass("wrap-anywhere");
    expect(screen.getByText("₹1,23,45,678.90")).toBeInTheDocument();
  });
});
