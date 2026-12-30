import { describe, expect, it } from "vitest";

import {
  answerFromQuery,
  answerPath,
  bookingPath,
  cancelLabel,
  checkoutPath,
  deliveryProblem,
  handoverPath,
  landedFrom,
  listLine,
  refundSteps,
  refusedPrice,
  rentalRows,
  rentalView,
  sameRental,
  stageOf,
  tabFrom,
  type VehicleRental,
} from "./vehicle-booking";

const delivery = (change: object = {}) => ({
  id: "t1",
  status: "REQUESTED",
  trip: null,
  customer_note: "",
  reject_note: "",
  decline_reason: "",
  quote_paise: null,
  quote_note: "",
  quote_count: 0,
  max_quotes: 3,
  respond_by: "2027-01-13T12:30:00Z",
  ...change,
});

const rental = (change: object = {}) =>
  ({
    id: "b1",
    reference: "VR1A2B3C4D",
    status: "CONFIRMED",
    mode: "PICKUP",
    starts_at: "2027-01-14T04:30:00Z",
    ends_at: "2027-01-16T04:30:00Z",
    days: 2,
    vehicle: { id: "creta", title: "Hyundai Creta" },
    daily_rate_paise: 250000,
    rent_paise: 500000,
    platform_fee_percent: 5,
    platform_fee_paise: 25000,
    deposit_paise: 300000,
    delivery_paise: 0,
    total_paise: 825000,
    to_pay_paise: 825000,
    paid_paise: 0,
    delivery: null,
    ended: null,
    refund: null,
    partner_name: "Sri Sai Rentals",
    ...change,
  }) as unknown as VehicleRental;

const wanted = { vehicleId: "creta", startsAt: "2027-01-14T10:00:00+05:30", days: 2 };

describe("the pages of a booking", () => {
  it("keeps the vehicle and the times from page to page", () => {
    expect(handoverPath(wanted)).toMatch(/^\/rentals\/self-drive\/handover\?vehicle=creta/);
    expect(checkoutPath(wanted)).toMatch(/^\/rentals\/self-drive\/checkout\?vehicle=creta/);
  });

  it("reads back only what it wrote", () => {
    const query = new URL(answerPath("b1", "collect"), "https://x.test").searchParams;
    expect(answerFromQuery(Object.fromEntries(query))).toEqual({ booking: "b1", answer: "collect" });
    expect(answerFromQuery({ booking: "b1", answer: "refund" })).toBeNull();
    expect(bookingPath("b1", "paid")).toBe("/rentals/self-drive/bookings/b1?pay=paid");
    expect(landedFrom("anything")).toBeNull();
    expect(tabFrom("nonsense")).toBe("upcoming");
  });

  it("finds the booking already made for these times, however they are written", () => {
    expect(sameRental([rental()], wanted)?.id).toBe("b1");
    expect(sameRental([rental()], { ...wanted, days: 3 })).toBeUndefined();
  });
});

describe("asking for a delivery", () => {
  const now = Date.parse("2027-01-13T10:00:00+05:30");
  it("needs the partner to offer it, and a day's notice", () => {
    expect(deliveryProblem({ delivery_available: false }, { day: "2027-01-20" }, now)).toContain("isn’t offered");
    expect(deliveryProblem({ delivery_available: true }, { day: "2027-01-13" }, now)).toContain("one day’s notice");
    expect(deliveryProblem({ delivery_available: true }, { day: "2027-01-14" }, now)).toBeNull();
  });
});

describe("where a rental stands", () => {
  const waiting = (change: object) =>
    rental({ status: "AWAITING_TRANSPORT_QUOTE", mode: "DELIVERY", delivery: delivery(change) });

  it.each([
    [waiting({}), "asked"],
    [waiting({ quote_count: 1 }), "askedAgain"],
    [waiting({ status: "QUOTED", quote_count: 1 }), "priced"],
    [waiting({ status: "DECLINED" }), "deliveryEnded"],
    [rental({ status: "PENDING_PAYMENT" }), "pay"],
    [rental(), "confirmed"],
    [rental({ delivery: delivery({ status: "OUT_FOR_DELIVERY" }) }), "outForDelivery"],
    [rental({ status: "HANDOVER" }), "onRent"],
    [rental({ status: "RETURNED" }), "returned"],
    [rental({ status: "CANCELLED", ended: { by: "CUSTOMER", reason: "" } }), "ended"],
  ])("%#: is %s", (booking, stage) => {
    expect(stageOf(booking as VehicleRental)).toBe(stage);
  });

  it("believes the payment window only while the server still waits for the payment", () => {
    const pending = rental({ status: "PENDING_PAYMENT" });
    expect(stageOf(pending, "paid")).toBe("confirming");
    expect(stageOf(pending, "closed")).toBe("payAgain");
    expect(stageOf(rental(), "closed")).toBe("confirmed");
  });

  it("names all three states My rentals has to show", () => {
    expect(rentalView(rental({ status: "PENDING_PAYMENT" })).tag).toBe("Payment pending");
    expect(rentalView(waiting({})).tag).toBe("Delivery requested");
    expect(rentalView(waiting({ status: "QUOTED", quote_paise: 40000 })).tag).toBe("Delivery price received");
  });

  it("says the payment time ended, and does not call it a cancellation", () => {
    const view = rentalView(rental({ status: "CANCELLED", ended: { by: "PAYMENT_TIME", reason: "" } }));
    expect(view.title).toBe("Payment time ended");
    expect(view.detail).toContain("book it again");
  });

  it("gives the time to answer in India", () => {
    expect(rentalView(waiting({})).detail).toBe("Reply by 6:00 PM on 13 Jan.");
  });
});

describe("the money", () => {
  it("lists what the server charged, and leaves delivery out when it is collected", () => {
    const priced = rental({ delivery_paise: 40000, delivery: delivery({ trip: "ONE_WAY" }) });
    expect(rentalRows(priced).map((row) => row.paise)).toEqual([500000, 25000, 300000, 40000]);
    expect(rentalRows(priced).at(-1)?.label).toBe("Drop only");
    expect(rentalRows(priced, true)).toHaveLength(3);
  });

  it("shows a refund only when money goes back", () => {
    expect(refundSteps(rental())).toBeNull();
    expect(refundSteps(rental({ refund: { amount_paise: 0, done: false } }))).toBeNull();
    expect(refundSteps(rental({ refund: { amount_paise: 825000, done: false } }))?.map((s) => s.step)).toEqual([
      "done",
      "now",
      "next",
    ]);
  });

  it("names the price that was refused", () => {
    expect(refusedPrice(rental({ delivery: delivery({ quote_paise: 40000 }) }))).toContain("You rejected ₹400.");
  });

  it("puts the amount to pay on the list", () => {
    expect(listLine(rental({ status: "PENDING_PAYMENT" }))).toMatchObject({ title: "Pay ₹8,250", action: "Pay now" });
  });
});

it("cancels a request before it is a booking", () => {
  expect(cancelLabel("asked")).toBe("Cancel request");
  expect(cancelLabel("confirmed")).toBe("Cancel booking");
});
