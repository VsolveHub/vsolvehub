import {
  matchesBookingSearch,
  normalizeBookingSearch,
} from "./booking-search";

describe("normalizeBookingSearch", () => {
  it("cleans the query the same way as the text it searches", () => {
    expect(normalizeBookingSearch("  VSH-1234. ")).toBe("vsh 1234");
  });
});

describe("matchesBookingSearch", () => {
  it("finds a cleaning booking for 'cleaning.'", () => {
    expect(matchesBookingSearch("Home Deep Cleaning", "cleaning.")).toBe(true);
  });

  it("finds a booking reference however it is punctuated", () => {
    expect(matchesBookingSearch("VSH-1234", "VSH-1234")).toBe(true);
    expect(matchesBookingSearch("VSH-1234", "vsh 1234")).toBe(true);
    expect(matchesBookingSearch("vsh 1234", "VSH-1234")).toBe(true);
  });

  it("matches words in any order and does not invent a match", () => {
    expect(matchesBookingSearch("Gas Stove Repair", "stove gas")).toBe(true);
    expect(matchesBookingSearch("Gas Stove Repair", "plumbing")).toBe(false);
  });

  it("treats a blank query as matching everything", () => {
    expect(matchesBookingSearch("anything", "   ")).toBe(true);
  });
});
