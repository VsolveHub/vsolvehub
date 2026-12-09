import { wholeNumber, type CoinEarnTier, type CoinEarnTierRequest } from "./queries";

/**
 * Booking coins by bill size: each band is a bill range in whole rupees and a coin range. The
 * server gives each finished visit a random whole number of coins within its band's range
 * (owner decision, 9 December 2026).
 */
export interface BandRow {
  from: string;
  to: string;
  fewest: string;
  most: string;
}

export const EMPTY_BAND: BandRow = { from: "", to: "", fewest: "", most: "" };

/** Every band filled in, coins at least 1, and each band's most at least its fewest. */
export function bandsValid(rows: BandRow[]): boolean {
  return (
    rows.length > 0 &&
    rows.every((row) => {
      const from = wholeNumber(row.from);
      const toBlank = row.to.trim() === "";
      const to = toBlank ? null : wholeNumber(row.to);
      const fewest = wholeNumber(row.fewest);
      const most = wholeNumber(row.most);
      return (
        from != null &&
        (toBlank || (to != null && to >= from)) &&
        fewest != null &&
        fewest > 0 &&
        most != null &&
        most >= fewest
      );
    })
  );
}

/**
 * The bands as the API's tiers. "To ₹499" covers up to ₹499.99, so a ₹499.50 visit is not lost
 * in the gap before the next band's "From ₹500".
 */
export function bandsToTiers(rows: BandRow[]): CoinEarnTierRequest[] {
  return rows.map((row, index) => {
    const to = row.to.trim() === "" ? null : wholeNumber(row.to);
    return {
      min_order_paise: (wholeNumber(row.from) ?? 0) * 100,
      max_order_paise: to == null ? null : to * 100 + 99,
      coins_amount: wholeNumber(row.fewest) ?? 0,
      max_coins_amount: wholeNumber(row.most) ?? 0,
      sort_order: index,
    };
  });
}

function wholeRupees(paise: number): string {
  return `₹${Math.floor(paise / 100).toLocaleString("en-IN")}`;
}

/** "₹0–₹499: 5–20 coins · ₹500+: 15–50 coins". */
export function describeBands(tiers: CoinEarnTier[]): string {
  return tiers
    .map((tier) => {
      const bill = `${wholeRupees(tier.min_order_paise ?? 0)}${
        tier.max_order_paise != null ? `–${wholeRupees(tier.max_order_paise)}` : "+"
      }`;
      const fewest = tier.coins_amount ?? 0;
      const most = tier.max_coins_amount;
      const coins = most != null && most > fewest ? `${fewest}–${most}` : `${fewest}`;
      return `${bill}: ${coins} coins`;
    })
    .join(" · ");
}
