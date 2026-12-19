import { describe, expect, it } from "vitest";

import { offerLines } from "./referral-offer";

const tier = (from: number, coins: number, walletPaise = 0) => ({
  min_qualified_referrals: from,
  referrer_coins_amount: coins,
  referrer_wallet_paise: walletPaise,
});

describe("offerLines", () => {
  it("says what each person gets, step by step", () => {
    expect(
      offerLines({
        reward_sides: "BOTH",
        referee_coins_amount: 100,
        referee_wallet_paise: 0,
        tiers: [tier(5, 300, 5_000), tier(1, 100), tier(4, 150)],
      }),
    ).toEqual([
      { who: "The friend who joins", gets: "100 coins" },
      { who: "The inviter, for friends 1 to 3", gets: "100 coins" },
      { who: "The inviter, for friend 4", gets: "150 coins" },
      { who: "The inviter, for friend 5 onwards", gets: "300 coins + ₹50 in the wallet" },
    ]);
  });

  it("does not promise a reward to the side the offer leaves out", () => {
    const offer = { referee_coins_amount: 100, referee_wallet_paise: 0, tiers: [tier(1, 100)] };
    expect(offerLines({ ...offer, reward_sides: "REFERRER_ONLY" })[0]?.gets).toBe("nothing");
    expect(offerLines({ ...offer, reward_sides: "REFEREE_ONLY" })[1]?.gets).toBe("nothing");
  });
});
