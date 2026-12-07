// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Visit } from "@/features/visit/queries";

import {
  COINS_POLL_INTERVAL_MS,
  COINS_POLL_LIMIT_MS,
  coinsPollDelay,
  coinsWorthPaise,
  markCoinsCelebrated,
  readCoinsCelebrated,
  shouldCelebrateCoins,
} from "./coins-celebration";

function done(
  coinsReward: Visit["coins_reward"],
  { respondedAt = "2026-12-04T10:00:00Z", serverNow = "2026-12-07T10:00:00Z" } = {},
): Visit {
  return {
    id: "b-1",
    status: "COMPLETED",
    server_now: serverNow,
    coins_reward: coinsReward,
    completion: { response: { responded_at: respondedAt } },
  } as Visit;
}

const waiting = { coins: 50, status: "WAITING", usable_from: "2026-12-12T09:00:00Z" } as const;

afterEach(() => window.localStorage.clear());

describe("coinsPollDelay", () => {
  it("keeps asking every 3 s while the coins are not known", () => {
    expect(coinsPollDelay(done(null), 0, 3_000)).toBe(COINS_POLL_INTERVAL_MS);
  });

  it("stops as soon as the coins arrive", () => {
    expect(coinsPollDelay(done(waiting), 0, 3_000)).toBe(false);
  });

  it("stops after 45 s with no coins", () => {
    expect(coinsPollDelay(done(null), 0, COINS_POLL_LIMIT_MS)).toBe(false);
  });
});

describe("shouldCelebrateCoins", () => {
  it("celebrates waiting or ready coins on a finished visit", () => {
    expect(shouldCelebrateCoins({ visit: done(waiting), celebrated: false })).toBe(true);
    expect(shouldCelebrateCoins({ visit: done({ ...waiting, status: "READY" }), celebrated: false })).toBe(true);
  });

  it("never twice", () => {
    expect(shouldCelebrateCoins({ visit: done(waiting), celebrated: true })).toBe(false);
  });

  it("never for cancelled, spent or missing coins", () => {
    expect(shouldCelebrateCoins({ visit: done({ ...waiting, status: "CANCELLED" }), celebrated: false })).toBe(false);
    expect(shouldCelebrateCoins({ visit: done({ ...waiting, status: "EARNED" }), celebrated: false })).toBe(false);
    expect(shouldCelebrateCoins({ visit: done(null), celebrated: false })).toBe(false);
  });

  it("never past 14 days, by the server's clock", () => {
    const old = done(waiting, { respondedAt: "2026-11-20T10:00:00Z", serverNow: "2026-12-07T10:00:00Z" });
    expect(shouldCelebrateCoins({ visit: old, celebrated: false })).toBe(false);
  });

  it("never before the visit is completed", () => {
    expect(shouldCelebrateCoins({ visit: { ...done(waiting), status: "DISPUTED" }, celebrated: false })).toBe(false);
  });
});

describe("celebrated flag", () => {
  it("is kept per visit", () => {
    markCoinsCelebrated("b-flag-1");
    expect(readCoinsCelebrated("b-flag-1")).toBe(true);
    expect(readCoinsCelebrated("b-flag-2")).toBe(false);
  });

  it("still holds in this tab when the lasting write fails (Safari private mode)", () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    markCoinsCelebrated("b-flag-3");
    setItem.mockRestore();

    expect(readCoinsCelebrated("b-flag-3")).toBe(true);
  });
});

describe("coinsWorthPaise", () => {
  it("multiplies by the server's coin value, and is unknown without it", () => {
    expect(coinsWorthPaise(50, 10)).toBe(500);
    expect(coinsWorthPaise(50, undefined)).toBeNull();
  });
});
