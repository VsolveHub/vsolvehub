// Ported from frontend/apps/customer/features/bookings/model/celebrations.test.ts
import AsyncStorage from "@react-native-async-storage/async-storage";
import { sessionRemove } from "@vsolve/mobile-core/storage";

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

afterEach(async () => {
  sessionRemove("vsolve.pay-started.g-1");
  sessionRemove("vsolve.pay-started.g-2");
  await AsyncStorage.clear();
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

  test("never for a booking that was already paid when the screen opened without the flag", () => {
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

  test("never twice", async () => {
    markPayStarted("g-1");
    expect(
      shouldCelebratePaid({ group: paid, payStarted: readPayStarted("g-1"), celebrated: await readPaidCelebrated("g-1") }),
    ).toBe(true);

    await markPaidCelebrated("g-1");

    expect(readPayStarted("g-1")).toBe(false);
    expect(await readPaidCelebrated("g-1")).toBe(true);
    // Even if Pay is pressed again in this app session.
    markPayStarted("g-1");
    expect(
      shouldCelebratePaid({ group: paid, payStarted: readPayStarted("g-1"), celebrated: await readPaidCelebrated("g-1") }),
    ).toBe(false);
  });

  test("keeps flags per booking", async () => {
    markPayStarted("g-1");
    expect(readPayStarted("g-2")).toBe(false);
    await markPaidCelebrated("g-1");
    expect(await readPaidCelebrated("g-2")).toBe(false);
  });
});
