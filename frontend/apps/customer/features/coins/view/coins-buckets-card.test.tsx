import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { CustomerCoinsSummary } from "../queries";

import { CoinsBucketsCard } from "./coins-buckets-card";

function summary(spendable: number, nextCoins: number): CustomerCoinsSummary {
  return {
    spendable_coins: spendable,
    promised_coins: 0,
    locked_coins: 0,
    pending_coins: nextCoins,
    next_pending_available_at: nextCoins > 0 ? "2026-12-18T10:00:00+05:30" : null,
    next_pending_coins: nextCoins,
    expiring_soon_coins: 0,
    active_burn_policy: { coin_value_paise: 10, max_burn_percent: 20 },
  };
}

describe("CoinsBucketsCard", () => {
  it("says coins work on any payment, with the server's cap", () => {
    render(<CoinsBucketsCard summary={summary(500, 0)} />);

    expect(screen.getByText("Use V Coins on any payment, up to 20% of the amount.")).toBeInTheDocument();
  });

  it("says when coins unlock if none can be spent yet", () => {
    render(<CoinsBucketsCard summary={summary(0, 120)} />);

    expect(screen.getByText(/120 V Coins unlock on 18 Dec/)).toBeInTheDocument();
  });

  it("leaves the unlock line out when some coins can already be spent", () => {
    render(<CoinsBucketsCard summary={summary(500, 120)} />);

    expect(screen.queryByText(/V Coins unlock on/)).toBeNull();
  });
});
