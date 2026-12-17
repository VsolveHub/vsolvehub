import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { CheckoutLoyaltyOptions } from "./checkout-loyalty-options";

it("labels coin funding without calling it a discount", () => {
  render(<CheckoutLoyaltyOptions loyalty={{
    payablePaise: 32800, available: 0, spendable: 100, useWallet: false,
    setUseWallet: vi.fn(), useCoins: true, setUseCoins: vi.fn(), discountPaise: 1000,
    maxBurnPaise: 1000, walletPaise: 0, gatewayPaise: 31800,
    walletAmountPaise: 0, coinBurnAmount: 100, show: true,
  }} />);
  expect(screen.queryByText("Coin discount")).not.toBeInTheDocument();
  expect(screen.getByText("V Coins", { selector: "dt" })).toBeInTheDocument();
});
