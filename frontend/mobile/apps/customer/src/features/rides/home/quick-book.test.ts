import { laterLimits, parcelTiles, rideTiles, weightText } from "./quick-book";

const BOOK_AHEAD = { min_minutes: 60, max_days: 7, step_minutes: 15 };
const availability = (over: Record<string, unknown> = {}) =>
  ({
    vehicle_types: ["BIKE", "AUTO", "CAB", "EV_CAB"],
    parcel: [
      { vehicle_type: "BIKE", max_weight_grams: 10000, size_label: "40 x 30 x 20 cm" },
      { vehicle_type: "AUTO", max_weight_grams: 2500, size_label: "1.3 x 3.5 x 3.3 ft" },
    ],
    parcel_rules: { value_cap_paise: 500000, prohibited_items: [] },
    rental: [],
    outstation: [],
    book_ahead: BOOK_AHEAD,
    ...over,
  }) as never;

test("weights read as whole or one-decimal kilograms", () => {
  expect(weightText(10000)).toBe("Up to 10 kg");
  expect(weightText(2500)).toBe("Up to 2.5 kg");
});

test("ride tiles are the server's first three vehicles", () => {
  expect(rideTiles(availability()).map((tile) => tile.type)).toEqual(["BIKE", "AUTO", "CAB"]);
  expect(rideTiles(availability({ vehicle_types: ["CAB"] })).map((tile) => tile.type)).toEqual(["CAB"]);
});

test("before the place is known, Bike, Auto and Cab show without limits", () => {
  expect(rideTiles(undefined)).toEqual([
    { type: "BIKE", limit: null },
    { type: "AUTO", limit: null },
    { type: "CAB", limit: null },
  ]);
  expect(parcelTiles(undefined)).toEqual([
    { type: "BIKE", limit: null },
    { type: "AUTO", limit: null },
  ]);
});

test("parcel tiles carry the weight from each parcel card", () => {
  expect(parcelTiles(availability())).toEqual([
    { type: "BIKE", limit: "Up to 10 kg" },
    { type: "AUTO", limit: "Up to 2.5 kg" },
  ]);
});

test("Later is offered only where Rides runs", () => {
  expect(laterLimits(availability())).toEqual(BOOK_AHEAD);
  expect(laterLimits(availability({ vehicle_types: [] }))).toBeNull();
  expect(laterLimits(undefined)).toBeNull();
});
