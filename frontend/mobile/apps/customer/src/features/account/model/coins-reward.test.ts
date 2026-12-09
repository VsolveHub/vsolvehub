// Ported from frontend/apps/customer/features/coins/model/coins-reward.test.ts

import { coinsRewardLine } from "./coins-reward";

describe("coinsRewardLine", () => {
  it("says nothing when the visit earned no coins", () => {
    expect(coinsRewardLine(null)).toBeNull();
  });

  it("names the day waiting coins can be used, from the server", () => {
    expect(coinsRewardLine({ coins: 50, status: "WAITING", usable_from: "2026-12-12T09:00:00Z", worth_paise: null })).toEqual({
      text: "+50 V Coins earned · Usable from Sat, 12 Dec",
      earned: true,
    });
  });

  it("does not invent a day when the server has none", () => {
    expect(coinsRewardLine({ coins: 50, status: "WAITING", usable_from: null, worth_paise: null })?.text).toBe("+50 V Coins earned");
  });

  it("says ready coins can be used", () => {
    expect(coinsRewardLine({ coins: 1200, status: "READY", usable_from: null, worth_paise: null })).toEqual({
      text: "+1,200 V Coins earned · Ready to use",
      earned: true,
    });
  });

  it("never calls coins since spent or expired ready to use", () => {
    expect(coinsRewardLine({ coins: 50, status: "EARNED", usable_from: null, worth_paise: null })).toEqual({
      text: "+50 V Coins earned",
      earned: true,
    });
  });

  it("says cancelled coins were cancelled, not earned", () => {
    expect(coinsRewardLine({ coins: 50, status: "CANCELLED", usable_from: null, worth_paise: null })).toEqual({
      text: "50 V Coins cancelled (booking refunded)",
      earned: false,
    });
  });
});
