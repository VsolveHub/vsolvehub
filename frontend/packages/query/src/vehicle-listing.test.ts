import { describe, expect, it } from "vitest";

import {
  canSubmit,
  cardPage,
  detailsBody,
  detailsErrors,
  detailsOf,
  inFilter,
  isoFromTyped,
  missingAngles,
  nextPage,
  NO_PHOTOS,
  paiseFrom,
  paperLabel,
  paperProblem,
  photosBody,
  photosOf,
  priceBody,
  priceErrors,
  priceOf,
  typedDate,
  typedFromIso,
  withKind,
  withPhoto,
  withoutPhoto,
  type Vehicle,
  type VehiclePaper,
} from "./vehicle-listing";
import { vehicleListingCopy } from "./vehicle-listing-copy";

const paper = (state: VehiclePaper["state"], expires_on: string | null = "2099-05-31") =>
  ({ kind: "INSURANCE", state, paper_id: "p1", expires_on, reason: "" }) as VehiclePaper;

const SIDES = ["FRONT", "REAR", "LEFT", "RIGHT"] as const;

const creta = {
  id: "creta",
  title: "Hyundai Creta",
  kind: "CAR",
  state: "DRAFT",
  make: "Hyundai",
  model: "Creta",
  year: 2025,
  registration_number: "TS 09 AB 1234",
  colour: "White",
  fuel: "PETROL",
  gearbox: "AUTOMATIC",
  body_type: "SUV",
  seats: 5,
  engine_cc: null,
  features: [],
  helmet_count: 0,
  helmet_sizes: "",
  photos: SIDES.map((angle) => ({ url: `https://img.test/${angle}`, angle })),
  papers: [paper("CHECKING")],
  daily_rate_paise: 250000,
  deposit_paise: 0,
  km_limit_per_day: 300,
  extra_km_paise: 1250,
  late_fee_per_hour_paise: 15000,
  pickup_address_line: "12, Main Road",
  pickup_area: "Madhapur",
  pickup_city: "Hyderabad",
  pickup_pincode: "500081",
  pickup_latitude: "17.448294",
  pickup_longitude: "78.391487",
  delivery_available: false,
  go_live_when_approved: true,
  todo: [],
} as unknown as Vehicle;

const t = (key: string, values?: Record<string, unknown>) =>
  values ? `${key} ${JSON.stringify(values)}` : key;

describe("photos", () => {
  it("asks for all four sides", () => {
    expect(missingAngles("CAR", NO_PHOTOS)).toEqual(SIDES);
    expect(missingAngles("CAR", photosOf(creta))).toEqual([]);
  });

  it("sends the cover first and picks another when the cover is removed", () => {
    const chosen = { ...photosOf(creta), cover: "LEFT" };
    expect(photosBody("CAR", chosen).map((photo) => photo.angle)).toEqual([
      "LEFT",
      "FRONT",
      "REAR",
      "RIGHT",
    ]);
    expect(withoutPhoto(chosen, "LEFT").cover).toBe("FRONT");
    expect(withPhoto(NO_PHOTOS, "REAR", "https://img.test/x").cover).toBe("REAR");
  });

  it("keeps an interior photo when a car becomes a bike, in a free place", () => {
    const bike = { kind: "BIKE", photos: [{ url: "u", angle: "INTERIOR" }] } as unknown as Vehicle;
    expect(photosBody("BIKE", photosOf(bike))).toEqual([{ url: "u", angle: "OTHER" }]);
  });
});

describe("details", () => {
  it("accepts state and BH numbers and refuses others", () => {
    const withNumber = (number: string) => detailsErrors({ ...detailsOf(creta), number }, 2026).number;
    expect(withNumber("ts 09 ab 1234")).toBeUndefined();
    expect(withNumber("22 BH 1234 AA")).toBeUndefined();
    expect(withNumber("1234")).toBe("vehicles.error.number");
  });

  it("checks the year against this year", () => {
    const withYear = (year: string) => detailsErrors({ ...detailsOf(creta), year }, 2026).year;
    expect(withYear("2027")).toBeUndefined();
    expect(withYear("2028")).toBe("vehicles.error.year");
    expect(withYear("1989")).toBe("vehicles.error.year");
  });

  it("asks a car for its body type, and never sends one for a bike", () => {
    const car = { ...detailsOf(creta), bodyType: "" as const };
    expect(detailsErrors(car, 2026).bodyType).toBe("vehicles.error.bodyType");
    expect(detailsErrors(withKind(car, "BIKE"), 2026).bodyType).toBeUndefined();
    expect(detailsBody(withKind(detailsOf(creta), "BIKE"), NO_PHOTOS).body_type).toBe("");
  });

  it("asks a petrol bike for its engine size, but not an electric one", () => {
    const bike = withKind(detailsOf(creta), "BIKE");
    expect(detailsErrors(bike, 2026).engine).toBe("vehicles.error.engine");
    expect(detailsErrors({ ...bike, fuel: "ELECTRIC" }, 2026).engine).toBeUndefined();
  });

  it("never sends seats for a scooter or helmets for a car", () => {
    const scooter = { ...withKind(detailsOf(creta), "SCOOTER"), engine: "110", helmets: "2", helmetSizes: "M" };
    expect(scooter.gearbox).toBe("GEARLESS");
    expect(detailsBody(scooter, NO_PHOTOS)).toMatchObject({ seats: null, engine_cc: 110, helmet_count: 2 });
    expect(detailsBody({ ...detailsOf(creta), helmets: "2" }, NO_PHOTOS)).toMatchObject({
      seats: 5,
      helmet_count: 0,
      helmet_sizes: "",
    });
  });
});

describe("papers", () => {
  it("says what each paper still needs", () => {
    expect(paperProblem(paper("MISSING", null))).toBe("vehicles.paper.todo.upload");
    expect(paperProblem(paper("REJECTED"))).toBe("vehicles.paper.todo.replace");
    expect(paperProblem(paper("CHECKING", null))).toBe("vehicles.paper.todo.date");
    expect(paperProblem(paper("CHECKING"))).toBeNull();
  });

  it("counts the days left", () => {
    const soon = paper("EXPIRES_SOON", "2026-12-31");
    expect(paperLabel(soon, "2026-12-29", t)).toBe('vehicles.paper.expiresIn {"count":2}');
    expect(paperLabel(soon, "2026-12-31", t)).toBe("vehicles.paper.expiresToday");
  });

  it("reads a date typed as DD/MM/YYYY", () => {
    expect(typedDate("31052028")).toBe("31/05/2028");
    expect(isoFromTyped("31/05/2028")).toBe("2028-05-31");
    expect(isoFromTyped("31/02/2028")).toBeNull();
    expect(isoFromTyped("31/05/20")).toBeNull();
    expect(typedFromIso("2028-05-31")).toBe("31/05/2028");
    expect(typedFromIso(null)).toBe("");
  });
});

describe("price", () => {
  it("turns rupees into whole paise", () => {
    expect(paiseFrom("2,500")).toBe(250000);
    expect(paiseFrom("₹12.55")).toBe(1255);
    expect(paiseFrom("1.005")).toBeNull();
    expect(paiseFrom("-5")).toBeNull();
    expect(paiseFrom("")).toBeNull();
  });

  it("gives back the saved price unchanged", () => {
    const price = priceOf(creta);
    expect(price.deposit).toBe("0");
    expect(priceErrors(price)).toEqual({});
    expect(priceBody(price)).toMatchObject({
      daily_rate_paise: 250000,
      deposit_paise: 0,
      km_limit_per_day: 300,
      extra_km_paise: 1250,
      late_fee_per_hour_paise: 15000,
    });
  });

  it("needs a map pin, or customers nearby would never find it", () => {
    expect(priceErrors({ ...priceOf(creta), pin: null }).pin).toBe("vehicles.error.pin");
    expect(nextPage({ ...creta, pickup_latitude: null })).toBe("price");
  });

  it("asks for no distance when it is unlimited", () => {
    const price = { ...priceOf(creta), unlimited: true, kmPerDay: "", extraKm: "" };
    expect(priceErrors(price)).toEqual({});
    expect(priceBody(price)).toMatchObject({ km_limit_per_day: null, extra_km_paise: 0 });
  });
});

describe("the listing's next step", () => {
  it("opens the first step that needs something", () => {
    expect(nextPage({ ...creta, photos: [] })).toBe("details");
    expect(nextPage({ ...creta, papers: [paper("MISSING", null)] })).toBe("papers");
    expect(nextPage({ ...creta, daily_rate_paise: 0 })).toBe("price");
    expect(nextPage(creta)).toBe("preview");
  });

  it("sends each card to the right screen", () => {
    expect(cardPage({ ...creta, state: "CHANGES_NEEDED" })).toBe("status");
    expect(cardPage({ ...creta, state: "PAPERS_EXPIRED" })).toBe("papers");
    expect(cardPage({ ...creta, state: "LIVE" })).toBeUndefined();
  });

  it("can only be sent when the server lists nothing to do", () => {
    expect(canSubmit(creta)).toBe(true);
    expect(canSubmit({ ...creta, todo: ["PAPERS"] as unknown as Vehicle["todo"] })).toBe(false);
    expect(canSubmit({ ...creta, state: "LIVE" })).toBe(false);
  });

  it("puts drafts and expired papers under Needs action", () => {
    expect(inFilter({ state: "DRAFT" }, "NEEDS_ACTION")).toBe(true);
    expect(inFilter({ state: "PAPERS_EXPIRED" }, "NEEDS_ACTION")).toBe(true);
    expect(inFilter({ state: "LIVE" }, "NEEDS_ACTION")).toBe(false);
  });
});

it("has every message in all three languages", () => {
  const keys = Object.keys(vehicleListingCopy["en-IN"]).sort();
  expect(Object.keys(vehicleListingCopy["te-IN"]).sort()).toEqual(keys);
  expect(Object.keys(vehicleListingCopy["hi-IN"]).sort()).toEqual(keys);
});
