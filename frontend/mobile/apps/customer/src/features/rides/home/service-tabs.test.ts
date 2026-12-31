import { serviceTabs, shownTab, tabFromParam } from "./service-tabs";

const ALL = { rides: true, parcel: true, rental: true, outstation: true };

test("lists the four services in the preview's order", () => {
  expect(serviceTabs(ALL)).toEqual(["RIDE", "PARCEL", "OUTSTATION", "RENTAL"]);
});

test("shows only what can be booked at the pickup (V3)", () => {
  expect(serviceTabs({ ...ALL, parcel: false, rental: false })).toEqual(["RIDE", "OUTSTATION"]);
  expect(serviceTabs({ rides: false, parcel: false, rental: false, outstation: false })).toEqual([]);
});

test("reads the tab from a link, and anything else opens Rides", () => {
  expect(tabFromParam("PARCEL")).toBe("PARCEL");
  expect(tabFromParam(["RENTAL"])).toBe("RENTAL");
  expect(tabFromParam("OUTSTATION")).toBe("OUTSTATION");
  expect(tabFromParam("rental")).toBe("RIDE");
  expect(tabFromParam(undefined)).toBe("RIDE");
});

test("falls back to the first tab that runs here, or none", () => {
  expect(shownTab("PARCEL", ["RIDE", "PARCEL"])).toBe("PARCEL");
  expect(shownTab("RENTAL", ["RIDE", "PARCEL"])).toBe("RIDE");
  expect(shownTab("RIDE", ["PARCEL"])).toBe("PARCEL");
  expect(shownTab("RIDE", [])).toBeNull();
});
