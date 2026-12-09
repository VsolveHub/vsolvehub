import { describe, expect, it } from "vitest";

import { bandsToTiers, bandsValid, describeBands, EMPTY_BAND } from "./earn-bands";
import type { CoinEarnTier } from "./queries";

describe("booking coin bands", () => {
  it("needs every band filled, coins of at least 1 and most at least fewest", () => {
    expect(bandsValid([{ from: "0", to: "499", fewest: "5", most: "20" }])).toBe(true);
    expect(bandsValid([{ from: "500", to: "", fewest: "15", most: "15" }])).toBe(true);
    expect(bandsValid([EMPTY_BAND])).toBe(false);
    expect(bandsValid([{ from: "0", to: "499", fewest: "20", most: "5" }])).toBe(false);
    expect(bandsValid([{ from: "0", to: "499", fewest: "0", most: "5" }])).toBe(false);
    expect(bandsValid([{ from: "500", to: "100", fewest: "1", most: "5" }])).toBe(false);
    expect(bandsValid([])).toBe(false);
  });

  it("sends a band's end as its last paisa, so ₹499.50 is not lost between bands", () => {
    expect(
      bandsToTiers([
        { from: "0", to: "499", fewest: "5", most: "20" },
        { from: "500", to: "", fewest: "15", most: "50" },
      ]),
    ).toEqual([
      { min_order_paise: 0, max_order_paise: 49999, coins_amount: 5, max_coins_amount: 20, sort_order: 0 },
      { min_order_paise: 50000, max_order_paise: null, coins_amount: 15, max_coins_amount: 50, sort_order: 1 },
    ]);
  });

  it("describes bands in whole rupees with their coin range", () => {
    const tiers = [
      { min_order_paise: 0, max_order_paise: 49999, coins_amount: 5, max_coins_amount: 20 },
      { min_order_paise: 50000, max_order_paise: null, coins_amount: 40, max_coins_amount: null },
    ] as CoinEarnTier[];
    expect(describeBands(tiers)).toBe("₹0–₹499: 5–20 coins · ₹500+: 40 coins");
  });
});
