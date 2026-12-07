// @vitest-environment jsdom
import { afterEach, describe, expect, test, vi } from "vitest";

import { group, unit } from "../fixtures";
import {
  markPaidCelebrated,
  markPayStarted,
  readPaidCelebrated,
  readPayStarted,
  shouldCelebratePaid,
} from "./celebrations";

const paid = group({
  id: "g-1",
  status: "BOOKED",
  order_id: "order-1",
  units: [unit({ status: "BOOKED", booking_status: "CONFIRMED", booking_id: "b-1" })],
});

afterEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
});

describe("shouldCelebratePaid", () => {
  test("shows only when Pay was pressed here, the server says paid, and it was not shown before", () => {
    expect(shouldCelebratePaid({ group: paid, payStarted: true, celebrated: false })).toBe(true);

    const enRoute = group({
      status: "BOOKED",
      order_id: "order-1",
      units: [unit({ status: "BOOKED", booking_status: "EN_ROUTE", booking_id: "b-1" })],
    });
    expect(shouldCelebratePaid({ group: enRoute, payStarted: true, celebrated: false })).toBe(true);
  });

  test("never for a booking that was already paid when the page opened without the flag", () => {
    expect(shouldCelebratePaid({ group: paid, payStarted: false, celebrated: false })).toBe(false);
  });

  test("never before the server says paid", () => {
    const waiting = group({ status: "PAYMENT_PENDING" });
    expect(shouldCelebratePaid({ group: waiting, payStarted: true, celebrated: false })).toBe(false);
  });

  test("never once the visit is past booked, such as work done", () => {
    const done = group({ status: "COMPLETED", order_id: "order-1" });
    expect(shouldCelebratePaid({ group: done, payStarted: true, celebrated: false })).toBe(false);
  });

  test("never twice", () => {
    markPayStarted("g-1");
    expect(shouldCelebratePaid({ group: paid, payStarted: readPayStarted("g-1"), celebrated: readPaidCelebrated("g-1") })).toBe(true);

    markPaidCelebrated("g-1");

    expect(readPayStarted("g-1")).toBe(false);
    expect(readPaidCelebrated("g-1")).toBe(true);
    // Even if Pay is pressed again in this tab.
    markPayStarted("g-1");
    expect(shouldCelebratePaid({ group: paid, payStarted: readPayStarted("g-1"), celebrated: readPaidCelebrated("g-1") })).toBe(false);
  });

  test("closing it still sticks in this tab when the lasting write fails (Safari private mode)", () => {
    markPayStarted("g-1");
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });

    markPaidCelebrated("g-1");
    setItem.mockRestore();

    expect(shouldCelebratePaid({ group: paid, payStarted: readPayStarted("g-1"), celebrated: readPaidCelebrated("g-1") })).toBe(false);
  });

  test("keeps flags per booking", () => {
    markPayStarted("g-1");
    expect(readPayStarted("g-2")).toBe(false);
    markPaidCelebrated("g-1");
    expect(readPaidCelebrated("g-2")).toBe(false);
  });
});
