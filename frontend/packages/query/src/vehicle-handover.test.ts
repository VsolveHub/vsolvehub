import { describe, expect, it } from "vitest";

import { partnerVehicleBookingCopy } from "./partner-vehicle-booking-copy";
import {
  FUEL_LEVELS,
  LICENCE_CHECKS,
  blockedKey,
  conditionPath,
  conditionProblems,
  conditionView,
  firstForm,
  fuelKey,
  fuelText,
  handoverOpensAt,
  handoverPage,
  itemKey,
  kilometres,
  lockedCodeText,
  partnerHandoverPath,
  rentalClock,
  wholeNumber,
  type PartnerHandover,
} from "./vehicle-handover";
import { keepLinks } from "./vehicle-handover-api";

const car = { fuel: "PETROL" };
const electric = { fuel: "ELECTRIC" };
const HOUR = 3_600_000;

const photo = (id: string, url: string | null, angle = "FRONT") =>
  ({ id, url, angle, taken_by: "PARTNER" }) as const;
const record = (id: string, url: string | null = "https://a/1") => ({
  id,
  revision: 1,
  odometer_km: 24580,
  fuel_percent: 75,
  marks: "Small mark",
  items: ["PRIMARY_KEY"],
  recorded_at: "2099-01-14T04:25:00Z",
  answer: "DIFFERENT",
  difference: "Scratch",
  photos: [photo("p1", url)],
});
const handover = (change: object = {}) =>
  ({
    step: "CONDITION",
    blocked: "",
    angles: ["FRONT", "REAR"],
    items: ["VEHICLE_PAPERS", "SPARE_KEY", "PRIMARY_KEY"],
    condition: null,
    handed_over_at: null,
    ...change,
  }) as unknown as PartnerHandover;

describe("readings", () => {
  it("names fuel levels and shows a battery in percent", () => {
    expect(FUEL_LEVELS.map((level) => fuelText(level, car))).toEqual([
      "Full", "¾ tank", "½ tank", "¼ tank", "Empty",
    ]);
    expect(fuelText(100, electric)).toBe("100%");
    expect(fuelText(60, car)).toBe("60%");
    expect(kilometres(24580)).toBe("24,580 km");
  });

  it("reads a typed number", () => {
    expect(wholeNumber("24,580", 100_000)).toBe(24580);
    expect(wholeNumber("0", 100)).toBe(0);
    for (const wrong of ["", "12.5", "-1", "abc", "101"]) expect(wholeNumber(wrong, 100)).toBeNull();
  });
});

describe("the clock", () => {
  it("counts down, warns under three hours and then counts up", () => {
    expect(rentalClock(18 * HOUR + 24 * 60_000)).toEqual({ state: "running", time: "18h 24m" });
    expect(rentalClock(51 * HOUR)).toEqual({ state: "running", time: "2d 03h" });
    expect(rentalClock(3 * HOUR).state).toBe("running");
    expect(rentalClock(2 * HOUR + 15 * 60_000)).toEqual({ state: "soon", time: "02h 15m" });
    expect(rentalClock(-2 * HOUR)).toEqual({ state: "late", time: "02h 00m" });
  });
});

describe("the customer's page", () => {
  const view = (step: string, on_hold = false, started = true) =>
    conditionView({ step, on_hold } as never, started);

  it("shows the record only while it needs an answer", () => {
    expect(view("LICENCE", false, false)).toBe("early");
    expect(view("LICENCE")).toBe("waiting");
    expect(view("CONDITION")).toBe("waiting");
    expect(view("WAITING")).toBe("check");
    expect(view("DIFFERENT")).toBe("sent");
    expect(view("CODE")).toBe("confirmed");
    expect(view("CODE", true)).toBe("hold");
    expect(view("DONE")).toBe("onRent");
  });

  it("says why the code is locked", () => {
    expect(lockedCodeText(undefined, false)).toMatch(/at handover/);
    expect(lockedCodeText(undefined, true)).toMatch(/Confirm the vehicle/);
    expect(lockedCodeText({ step: "DIFFERENT", on_hold: false }, true)).toMatch(/updating/);
    expect(lockedCodeText({ step: "CODE", on_hold: true }, true)).toMatch(/Support/);
  });

  it("opens an hour before the booked start", () => {
    expect(handoverOpensAt("2026-12-30T21:00:00+05:30")).toBe("2026-12-30T14:30:00.000Z");
  });
});

describe("the partner's pages", () => {
  it("shows one page for each step, and why it is closed first", () => {
    expect(handoverPage({ step: "LICENCE", blocked: "" })).toBe("licence");
    expect(handoverPage({ step: "CODE", blocked: "" })).toBe("code");
    expect(handoverPage({ step: "LICENCE", blocked: "handover_too_early" })).toBe("early");
    expect(handoverPage({ step: "CODE", blocked: "licence_mismatch" })).toBe("mismatch");
    expect(handoverPage({ step: "CODE", blocked: "vehicle_papers_expired" })).toBe("blocked");
    // A finished handover is never "not open".
    expect(handoverPage({ step: "DONE", blocked: "handover_not_open" })).toBe("done");
  });

  it("starts an update from the record it replaces", () => {
    expect(firstForm(handover(), car)).toMatchObject({ odometer: "", fuel: "100" });
    expect(firstForm(handover(), electric).fuel).toBe("");
    expect(firstForm(handover({ condition: record("r1") }), car)).toEqual({
      odometer: "24580",
      fuel: "75",
      marks: "Small mark",
      items: ["PRIMARY_KEY"],
    });
  });

  it("asks for the reading, the fuel and every photo", () => {
    const form = { odometer: "", fuel: "", marks: "", items: [] };
    expect(conditionProblems(form, ["FRONT", "REAR"], { FRONT: "p1" })).toEqual(["odometer", "fuel", "photos"]);
    const full = { ...form, odometer: "24580", fuel: "100" };
    expect(conditionProblems(full, ["FRONT"], { FRONT: "p1" })).toEqual([]);
  });

  it("has every word in every language", () => {
    const keys = [
      ...FUEL_LEVELS.map(fuelKey),
      ...(["VEHICLE_PAPERS", "SPARE_KEY", "HELMETS", "PRIMARY_KEY"] as const).map(itemKey),
      ...LICENCE_CHECKS.map((check) => `vehicles.handover.licence.${check}`),
      ...["handover_too_late", "handover_not_out", "vehicle_papers_expired", "anything"].map(blockedKey),
    ];
    const english = Object.keys(partnerVehicleBookingCopy["en-IN"]).sort();
    for (const copy of Object.values(partnerVehicleBookingCopy)) {
      expect(Object.keys(copy).sort()).toEqual(english);
      for (const key of keys) expect(copy[key]).toBeTruthy();
    }
  });
});

it("gives each page its own address", () => {
  expect(conditionPath("b1")).toBe("/rentals/self-drive/bookings/b1/condition");
  expect(partnerHandoverPath("b1")).toBe("/rentals/vehicles/bookings/b1/handover");
});

describe("photo links", () => {
  const seen = (id: string, url: string | null) => ({ condition: record(id, url) as never });

  it("keeps the links on screen while they work", () => {
    const first = keepLinks(undefined, seen("r1", "https://a/old"), 0);
    const next = keepLinks(first, seen("r1", "https://a/new"), 60_000);
    expect(next.condition).toMatchObject({ photos: [{ url: "https://a/old" }] });
    expect(next.linksAt).toBe(0);
  });

  it("takes new links for another record, when they are old, or when one was missing", () => {
    const first = keepLinks(undefined, seen("r1", "https://a/old"), 0);
    const fresh = { photos: [{ url: "https://a/new" }] };
    expect(keepLinks(first, seen("r2", "https://a/new"), 1).condition).toMatchObject(fresh);
    expect(keepLinks(first, seen("r1", "https://a/new"), 6 * 60_000).condition).toMatchObject(fresh);
    const missing = keepLinks(undefined, seen("r1", null), 0);
    expect(keepLinks(missing, seen("r1", "https://a/new"), 1).condition).toMatchObject(fresh);
  });
});
