import { describe, expect, it } from "vitest";

import {
  callNumber,
  canPartnerCancel,
  deliveryPrice,
  partnerStage,
  partnerTabFrom,
  reasonLabel,
  stageNotes,
  type PartnerRental,
} from "./partner-vehicle-booking";
import { partnerVehicleBookingCopy } from "./partner-vehicle-booking-copy";
import type { Translate } from "./vehicle-listing";

const delivery = (change: object = {}) => ({
  status: "REQUESTED",
  trip: null,
  customer_note: "",
  quote_paise: null,
  quote_count: 0,
  max_quotes: 3,
  respond_by: "2027-01-13T12:30:00Z",
  ...change,
});
const rental = (change: object = {}) =>
  ({
    id: "b1",
    status: "CONFIRMED",
    mode: "PICKUP",
    customer_name: "Rahul",
    customer_phone: "+919000000009",
    can_cancel: true,
    delivery: null,
    delivery_address: null,
    ended: null,
    refund: null,
    ...change,
  }) as unknown as PartnerRental;
const request = (change: object = {}) =>
  rental({ status: "AWAITING_TRANSPORT_QUOTE", mode: "DELIVERY", delivery: delivery(change) });

const t: Translate = (key, params = {}) => {
  const found = partnerVehicleBookingCopy["en-IN"][key] ?? key;
  const text = typeof found === "string" ? found : params.count === 1 ? found.one : found.other;
  return text.replace(/\{(\w+)\}/g, (_, name: string) => String(params[name]));
};
const notes = (booking: PartnerRental) =>
  stageNotes(booking, partnerStage(booking), t).map((note) => note.text);

describe("where a booking stands", () => {
  it.each([
    [request(), "price"],
    [request({ quote_count: 1 }), "priceAgain"],
    [request({ status: "QUOTED", quote_count: 1 }), "sent"],
    [request({ status: "DECLINED", quote_count: 1 }), "declined"],
    [request({ status: "DECLINED", quote_count: 3 }), "limit"],
    [request({ status: "EXPIRED" }), "expired"],
    [rental({ status: "PENDING_PAYMENT", mode: "DELIVERY" }), "paying"],
    [rental(), "confirmed"],
    [rental({ mode: "DELIVERY", delivery: delivery({ status: "ACCEPTED" }) }), "paid"],
    [rental({ mode: "DELIVERY", delivery: delivery({ status: "OUT_FOR_DELIVERY" }) }), "out"],
    [rental({ status: "HANDOVER" }), "onRent"],
    [rental({ status: "DISPUTED" }), "returned"],
    [rental({ status: "CANCELLED", ended: { by: "PARTNER", reason: "" } }), "ended"],
  ])("%#: is %s", (booking, stage) => {
    expect(partnerStage(booking as PartnerRental)).toBe(stage);
  });

  it("counts the prices left after a rejection", () => {
    expect(notes(request({ quote_count: 1 }))).toEqual([
      "Rahul rejected this price. You can send 2 more prices.",
      "Price 2 of 3. Reply by 13 Jan, 6:00 PM.",
    ]);
    expect(notes(request({ quote_count: 2 }))[0]).toContain("1 more price.");
  });

  it("says that no more prices can be sent after the third", () => {
    expect(notes(request({ status: "DECLINED", quote_count: 3 }))[0]).toContain("rejected all 3 prices");
  });

  it("says who cancelled, why, and that the money goes back", () => {
    const booking = rental({
      status: "CANCELLED",
      ended: { by: "PARTNER", reason: "Maintenance needed" },
      refund: { amount_paise: 825000, done: false },
    });
    expect(notes(booking)).toEqual([
      "You cancelled this booking. Reason: Maintenance needed",
      "Full refund started. Rahul gets ₹8,250.",
    ]);
  });
});

it("offers Cancel only where it can work", () => {
  const can = (booking: PartnerRental) => canPartnerCancel(booking, partnerStage(booking));
  expect(can(rental())).toBe(true);
  expect(can(request({ status: "QUOTED" }))).toBe(true);
  // An unpriced request is declined instead.
  expect(can(request())).toBe(false);
  expect(can(rental({ can_cancel: false, status: "HANDOVER" }))).toBe(false);
});

it("takes only a real price", () => {
  expect(deliveryPrice("1,250")).toBe(125000);
  expect(deliveryPrice("0")).toBeNull();
  expect(deliveryPrice("free")).toBeNull();
});

it("calls the number given for the delivery", () => {
  const address = { line: "", city: "", pincode: "", contact_phone: "9876543210" };
  expect(callNumber(rental({ mode: "DELIVERY", delivery_address: address }))).toBe("9876543210");
  expect(callNumber(rental())).toBe("+919000000009");
});

it("translates its own reasons and shows any other as written", () => {
  expect(reasonLabel("Other", (key) => key)).toBe("vehicles.booking.reason.other");
  expect(reasonLabel("The tyre burst", (key) => key)).toBe("The tyre burst");
  expect(partnerTabFrom("nonsense")).toBe("requests");
});

it("has every message, with the same blanks, in all three languages", () => {
  const blanks = (text: unknown) => [...JSON.stringify(text).matchAll(/\{\w+\}/g)].map(([blank]) => blank);
  const en = partnerVehicleBookingCopy["en-IN"];
  for (const locale of ["te-IN", "hi-IN"] as const) {
    const copy = partnerVehicleBookingCopy[locale];
    expect(Object.keys(copy).sort()).toEqual(Object.keys(en).sort());
    for (const key of Object.keys(en)) {
      expect(new Set(blanks(copy[key])), `${locale} ${key}`).toEqual(new Set(blanks(en[key])));
    }
  }
});
