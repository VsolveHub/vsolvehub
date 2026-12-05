import { describe, expect, it } from "vitest";

import {
  KIND_VEHICLES,
  RIDE_FILTERS,
  areasOf,
  canChangeVehicleType,
  canForceCancel,
  cancelReasonError,
  changedRates,
  distanceText,
  durationText,
  fareText,
  fromInput,
  mapLink,
  rateFields,
  rateForm,
  readRates,
  rentalUsageText,
  stateLabel,
  stateTone,
  tripTitle,
} from "./model";

const CARD = {
  base_fare_paise: 1500,
  included_distance_m: 1000,
  per_km_paise: 600,
  per_minute_paise: 100,
  minimum_fare_paise: 2500,
  free_waiting_minutes: 3,
  waiting_per_minute_paise: 100,
};

describe("rides model", () => {
  it("lets Operations cancel any open ride, even in trip, but never a finished one", () => {
    expect(canForceCancel("SEARCHING")).toBe(true);
    expect(canForceCancel("IN_TRIP")).toBe(true);
    expect(canForceCancel("COMPLETED")).toBe(false);
    expect(canForceCancel("CANCELLED")).toBe(false);
    expect(canForceCancel("NO_CAPTAIN_FOUND")).toBe(false);
  });

  it("needs a reason the server accepts", () => {
    expect(cancelReasonError("  ")).toBe("Say why you are cancelling.");
    expect(cancelReasonError("x".repeat(65))).toMatch(/64/);
    expect(cancelReasonError("Rider called support")).toBeNull();
  });

  it("asks the server for every open state on the Live filter, including a parcel coming back", () => {
    expect(RIDE_FILTERS[0]).toMatchObject({
      key: "live",
      states: "SEARCHING,CAPTAIN_ASSIGNED,CAPTAIN_ARRIVED,IN_TRIP,RETURNING",
    });
  });

  it("names states plainly, and keeps an unknown one readable", () => {
    expect(stateLabel("CAPTAIN_ARRIVED")).toBe("Captain at pickup");
    expect(stateLabel("SOMETHING_NEW")).toBe("SOMETHING_NEW");
    expect(stateTone("IN_TRIP")).toBe("info");
    expect(stateTone("COMPLETED")).toBe("success");
  });

  it("shows distances and SOS places", () => {
    expect(distanceText(350)).toBe("350 m");
    expect(distanceText(1240)).toBe("1.2 km");
    expect(mapLink("9.490000", "76.330000")).toBe("https://www.google.com/maps?q=9.490000,76.330000");
    expect(mapLink(null, null)).toBeNull();
  });

  it("reads rupees as paise, and refuses what the server would", () => {
    expect(fromInput("12.5", "rupees")).toBe(1250);
    expect(fromInput("1000", "metres")).toBe(1000);
    expect(fromInput("2.5", "minutes")).toBeNull();
    expect(fromInput("-1", "rupees")).toBeNull();
    expect(fromInput(" ", "rupees")).toBeNull();
  });

  it("round-trips a card through the form and sends only what changed", () => {
    const form = rateForm(CARD);
    expect(form.base_fare_paise).toBe("15");
    const read = readRates({ ...form, per_km_paise: "7" });
    expect(read).toEqual({ rates: { ...CARD, per_km_paise: 700 } });
    if ("rates" in read) expect(changedRates(CARD, read.rates)).toEqual({ per_km_paise: 700 });
    expect(readRates({ ...form, minimum_fare_paise: "" })).toEqual({ error: expect.stringContaining("Minimum fare") });
  });

  it("offers each area once, by name", () => {
    const cards = [
      { service_area_id: "b", service_area_name: "Kochi" },
      { service_area_id: "a", service_area_name: "Alappuzha" },
      { service_area_id: "b", service_area_name: "Kochi" },
    ];
    expect(areasOf(cards)).toEqual([
      { id: "a", name: "Alappuzha" },
      { id: "b", name: "Kochi" },
    ]);
  });

  it("says pass lengths plainly", () => {
    expect(durationText(24)).toBe("1 day");
    expect(durationText(72)).toBe("3 days");
    expect(durationText(12)).toBe("12 h");
  });
});

const RENTAL_CARD = {
  kind: "RENTAL",
  per_km_paise: 1200,
  per_minute_paise: 200,
  free_waiting_minutes: 0,
  waiting_per_minute_paise: 0,
  rental_2h_paise: 49900,
  rental_4h_paise: 84900,
  rental_8h_paise: null,
};

describe("taxi in the rides model (Taxi brief §7)", () => {
  it("shows each kind's own boxes, in the brief's words", () => {
    expect(rateFields("RENTAL").map((field) => field.label)).toEqual([
      "2 h package (₹)",
      "4 h package (₹)",
      "8 h package (₹)",
      "Extra per km (₹)",
      "Extra per minute (₹)",
      "Free waiting (min)",
      "Waiting per minute after that (₹)",
    ]);
    expect(rateFields("OUTSTATION").map((field) => field.key)).toEqual([
      "per_km_paise",
      "minimum_fare_paise",
      "round_trip_per_km_paise",
      "round_trip_min_km_per_day",
      "free_waiting_minutes",
      "waiting_per_minute_paise",
    ]);
    expect(rateFields("PARCEL")).toBe(rateFields("RIDE"));
  });

  it("reads a rental: an empty package is not offered, but one is needed", () => {
    const form = rateForm(RENTAL_CARD);
    expect(form.rental_8h_paise).toBe("");
    expect(readRates(form, "RENTAL")).toEqual({
      rates: {
        rental_2h_paise: 49900,
        rental_4h_paise: 84900,
        per_km_paise: 1200,
        per_minute_paise: 200,
        free_waiting_minutes: 0,
        waiting_per_minute_paise: 0,
      },
    });
    expect(readRates({ ...form, rental_2h_paise: "", rental_4h_paise: " " }, "RENTAL")).toEqual({
      error: "Set the price of at least one package.",
    });
  });

  it("reads an outstation card, its km a day whole", () => {
    const form = rateForm({
      per_km_paise: 1400,
      minimum_fare_paise: 99900,
      round_trip_per_km_paise: 1100,
      round_trip_min_km_per_day: 250,
      free_waiting_minutes: 0,
      waiting_per_minute_paise: 0,
    });
    const read = readRates(form, "OUTSTATION");
    expect(read).toEqual({
      rates: {
        per_km_paise: 1400,
        minimum_fare_paise: 99900,
        round_trip_per_km_paise: 1100,
        round_trip_min_km_per_day: 250,
        free_waiting_minutes: 0,
        waiting_per_minute_paise: 0,
      },
    });
    expect(readRates({ ...form, round_trip_min_km_per_day: "250.5" }, "OUTSTATION")).toEqual({
      error: expect.stringContaining("Round trip minimum km a day"),
    });
  });

  it("sums up each kind's prices in one line", () => {
    expect(fareText(RENTAL_CARD)).toBe(
      "2 h ₹499 · 4 h ₹849 · extra ₹12/km, ₹2/min · 0 min free, then ₹0/min",
    );
    expect(
      fareText({
        kind: "OUTSTATION",
        per_km_paise: 1400,
        minimum_fare_paise: 99900,
        round_trip_per_km_paise: 1100,
        round_trip_min_km_per_day: 250,
        free_waiting_minutes: 0,
        waiting_per_minute_paise: 0,
      }),
    ).toBe("one way ₹14/km, at least ₹999 · round trip ₹11/km, 250 km a day · 0 min free, then ₹0/min");
    expect(fareText({ kind: "RIDE", ...CARD })).toBe(
      "₹15 for 1.0 km · ₹6/km, ₹1/min · at least ₹25 · 3 min free, then ₹1/min",
    );
  });

  it("offers each kind only its own vehicles (D3)", () => {
    expect(KIND_VEHICLES.PARCEL).toEqual(["BIKE", "AUTO"]);
    expect(KIND_VEHICLES.RENTAL).toContain("TEMPO");
    expect(KIND_VEHICLES.RENTAL).not.toContain("BIKE");
    expect(KIND_VEHICLES.OUTSTATION).not.toContain("EV_CAB");
    expect(KIND_VEHICLES.RIDE).not.toContain("TEMPO");
  });

  it("names a booked trip, lets Operations cancel it, and titles each kind", () => {
    expect(stateLabel("BOOKED")).toBe("Booked");
    expect(canForceCancel("BOOKED")).toBe(true);
    expect(RIDE_FILTERS.find((filter) => filter.key === "booked")).toMatchObject({ label: "Booked", booked: true });
    expect(tripTitle("RENTAL", "CAB")).toBe("Cab rental");
    expect(tripTitle("OUTSTATION", "SUV")).toBe("SUV outstation");
    expect(tripTitle("RIDE", "BIKE")).toBe("Bike ride");
    expect(tripTitle("PARCEL", "AUTO")).toBe("Pick up & Drop · Auto");
  });

  it("says rental use, and lets the type change only in review", () => {
    expect(rentalUsageText({ hours: 4, included_km: 40, used_minutes: 90, used_km: 12 })).toBe(
      "1 h 30 m of 4 h · 12 of 40 km",
    );
    expect(canChangeVehicleType("UNDER_REVIEW")).toBe(true);
    expect(canChangeVehicleType("APPROVED")).toBe(false);
  });
});
