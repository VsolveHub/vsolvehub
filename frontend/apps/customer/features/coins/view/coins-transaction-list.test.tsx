import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { CoinTransaction } from "../queries";

import { CoinsTransactionList } from "./coins-transaction-list";

function txn(id: string, kind: CoinTransaction["kind"], amount: number, description: string): CoinTransaction {
  return { id, kind, amount, description, created_at: "2026-08-04T10:00:00Z" } as CoinTransaction;
}

describe("CoinsTransactionList", () => {
  it("takes the sign from the server's amount, so a deduction never reads as a gift", () => {
    render(
      <CoinsTransactionList
        transactions={[
          txn("t-1", "ADJUSTMENT", -50, "Removed by V Solve Hub"),
          txn("t-2", "ADJUSTMENT", 30, "From V Solve Hub"),
          txn("t-3", "BURN", -20, "Used on a booking"),
        ]}
      />,
    );

    expect(screen.getByText("-50 coins")).toBeInTheDocument();
    expect(screen.getByText("+30 coins")).toBeInTheDocument();
    expect(screen.getByText("-20 coins")).toBeInTheDocument();
  });

  it("shows a hold that was given back without a minus, since it took nothing", () => {
    const held = { ...txn("t-1", "RESERVE", -50, "Held for a booking"), status: "RESERVED" } as CoinTransaction;
    const returned = { ...txn("t-2", "RESERVE", -40, "Held, then returned to your balance"), status: "RELEASED" } as CoinTransaction;
    render(<CoinsTransactionList transactions={[held, returned]} />);

    expect(screen.getByText("-50 coins")).toBeInTheDocument();
    expect(screen.getByText("40 coins")).toBeInTheDocument();
  });

  it("names coins that came back from a refund", () => {
    render(<CoinsTransactionList transactions={[txn("t-1", "RETURN", 129, "From a refund")]} />);

    expect(screen.getByText(/Coins Returned/)).toBeInTheDocument();
    expect(screen.queryByText(/Adjustment/)).toBeNull();
  });

  it("does not repeat words the label already says", () => {
    render(<CoinsTransactionList transactions={[txn("t-1", "EXPIRE", -5, "Expired")]} />);

    expect(screen.getAllByText(/Expired/)).toHaveLength(1);
  });
});
