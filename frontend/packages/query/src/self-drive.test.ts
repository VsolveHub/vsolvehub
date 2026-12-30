import { describe, expect, it } from "vitest";

import {
  cancelPoints,
  cancelText,
  defaultTimes,
  extraCosts,
  filterGroups,
  included,
  newSearch,
  problemText,
  rangeTaken,
  rentalDay,
  rupees,
  searchQuery,
  tapDay,
  timeSlots,
  timesProblem,
  toggleFilter,
  whereabouts,
  withKind,
  withPriceLimit,
  type VehicleDiary,
} from "./self-drive";

// Sunday 10 January 2027, 3:00 PM in India.
const NOW = Date.parse("2027-01-10T15:00:00+05:30");
const times = (day: string, time = "10:00", days = 2) => ({ day, time, days });

/** Open 8 AM to 7 PM, closed on Sundays and on 26 January. */
const diary: VehicleDiary = {
  hours: {
    is_set: true,
    summary: "Mon-Sat 8 AM-7 PM",
    closed_dates: ["2027-01-26"],
    days: Array.from({ length: 7 }, (_, weekday) => ({
      weekday,
      day_name: "",
      is_open: weekday !== 6,
      opens_at: weekday === 6 ? null : "08:00",
      closes_at: weekday === 6 ? null : "19:00",
    })),
  },
  // Booked 13 Jan 11 AM to 15 Jan 11 AM, with the gap already added.
  busy: [{ starts_at: "2027-01-13T11:00:00+05:30", ends_at: "2027-01-15T11:00:00+05:30" }],
  blocked_days: ["2027-01-20"],
};

describe("rental times", () => {
  it("starts tomorrow in India, also late in the evening", () => {
    expect(defaultTimes(Date.parse("2027-01-10T23:30:00+05:30")).day).toBe("2027-01-11");
    expect(defaultTimes(Date.parse("2027-01-11T00:30:00+05:30")).day).toBe("2027-01-12");
  });

  it("refuses what the server refuses for any vehicle", () => {
    expect(timesProblem(times("2027-01-10", "15:00"), null, NOW)).toBe("passed");
    expect(timesProblem(times("2027-01-10", "15:30"), null, NOW)).toBeNull();
    expect(timesProblem(times("2027-07-20"), null, NOW)).toBe("tooFar");
    expect(timesProblem(times("2027-01-11", "10:00", 31), null, NOW)).toBe("tooLong");
  });

  it("lets a vehicle go out again the day it comes back", () => {
    expect(timesProblem(times("2027-01-15", "10:00", 1), diary, NOW)).toBe("booked");
    expect(timesProblem(times("2027-01-15", "11:00", 1), diary, NOW)).toBeNull();
    // Back at 11 AM exactly when the next one starts.
    expect(timesProblem(times("2027-01-12", "11:00", 1), diary, NOW)).toBeNull();
    expect(timesProblem(times("2027-01-12", "12:00", 1), diary, NOW)).toBe("booked");
  });

  it("refuses blocked days and closed collection or return times", () => {
    expect(timesProblem(times("2027-01-19", "10:00", 2), diary, NOW)).toBe("booked");
    expect(timesProblem(times("2027-01-18", "07:00", 1), diary, NOW)).toBe("closed");
    const returnsOnSunday = times("2027-01-16", "10:00", 1);
    expect(timesProblem(returnsOnSunday, diary, NOW)).toBe("returnClosed");
    expect(problemText("returnClosed", returnsOnSunday)).toContain("17 Jan");
    expect(timesProblem(times("2027-01-25", "10:00", 1), diary, NOW)).toBe("returnClosed");
  });

  it("offers the partner's hours, and nothing on a closed day", () => {
    const parts = timeSlots("2027-01-18", 1, diary, NOW);
    expect(parts.map((part) => part.title)).toEqual(["Morning", "Afternoon", "Evening"]);
    expect(parts[0]?.slots[0]?.label).toBe("8:00 AM");
    expect(parts[2]?.slots.at(-1)?.label).toBe("7:00 PM");
    expect(timeSlots("2027-01-17", 1, diary, NOW)).toEqual([]);
  });

  it("marks a day taken only when no time of it is left", () => {
    expect(rentalDay("2027-01-14", diary, NOW)).toBe("taken");
    expect(rentalDay("2027-01-13", diary, NOW)).toBe("free");
    expect(rentalDay("2027-01-20", diary, NOW)).toBe("taken");
    expect(rentalDay("2027-01-17", diary, NOW)).toBe("closed");
    expect(rentalDay("2027-01-09", diary, NOW)).toBe("past");
    expect(rangeTaken({ start: "2027-01-19", end: "2027-01-21" }, diary, NOW)).toBe(true);
  });

  it("picks a start, then a return day after it", () => {
    const start = tapDay({ start: "2027-01-11", end: "2027-01-12" }, "2027-01-18").range;
    expect(start).toEqual({ start: "2027-01-18", end: null });
    expect(tapDay(start, "2027-01-18").problem).toBe("oneDay");
    expect(tapDay(start, "2027-03-01").problem).toBe("tooLong");
    expect(tapDay(start, "2027-01-20").range).toEqual({ start: "2027-01-18", end: "2027-01-20" });
    expect(tapDay(start, "2027-01-12").range).toEqual({ start: "2027-01-12", end: null });
  });
});

describe("the search", () => {
  it("sends only what was chosen", () => {
    const search = { ...newSearch(NOW), times: times("2027-01-14") };
    expect(searchQuery(search)).toEqual({
      starts_at: "2027-01-14T10:00:00+05:30",
      days: 2,
      kind: "CAR",
      sort: "recommended",
    });
  });

  it("sends every filter by the server's names", () => {
    const query = searchQuery({
      ...newSearch(NOW),
      place: { name: "Madhapur", latitude: 17.44, longitude: 78.39 },
      text: " creta ",
      filters: { gearbox: "AUTOMATIC", body: "SUV", fuel: "PETROL", seats: "5", km: "unlimited", delivery: "yes", price: "2500" },
    });
    expect(query).toMatchObject({
      q: "creta",
      lat: 17.44,
      lng: 78.39,
      gearbox: "AUTOMATIC",
      body_type: "SUV",
      seats: 5,
      unlimited_km: true,
      delivery: true,
      max_price: 250_000,
    });
    const bikes = searchQuery({ ...newSearch(NOW), kind: "BIKE", filters: { engine: "large", helmet: "yes" } });
    expect(bikes).toMatchObject({ min_engine_cc: 126, helmet: true });
    expect(bikes).not.toHaveProperty("max_engine_cc");
  });

  it("clears a filter chosen twice, and all of them with another kind", () => {
    const filters = toggleFilter({}, "fuel", "DIESEL");
    expect(toggleFilter(filters, "fuel", "DIESEL")).toEqual({});
    expect(withKind({ ...newSearch(NOW), filters }, "BIKE").filters).toEqual({});
    expect(filterGroups("BIKE").map((group) => group.key)).not.toContain("seats");
  });

  it("treats the far end of the price slider as any price", () => {
    expect(withPriceLimit({ price: "2000" }, "CAR", 10_000)).toEqual({});
    expect(withPriceLimit({}, "CAR", 2_130)).toEqual({ price: "2250" });
    expect(withPriceLimit({}, "CAR", -50)).toEqual({ price: "500" });
  });
});

describe("words", () => {
  it("shows money in whole rupees unless there are paise", () => {
    expect(rupees(500_000)).toBe("₹5,000");
    expect(rupees(12_550)).toBe("₹125.50");
    expect(extraCosts({ platform_fee_paise: 25_000, deposit_paise: 300_000 })).toBe(
      "+ ₹250 fee · ₹3,000 refundable deposit",
    );
  });

  it("gives the area when no place was searched", () => {
    const vehicle = { area: "Madhapur", city: "Hyderabad", distance_km: null };
    expect(whereabouts(vehicle)).toBe("Madhapur");
    expect(whereabouts({ ...vehicle, distance_km: 1.24 })).toBe("1.2 km away");
  });

  it("says when a two-wheeler has no helmet", () => {
    expect(included({ kind: "BIKE", features: [], helmet_count: 0, helmet_sizes: "" })).toContain("No helmet");
    expect(included({ kind: "BIKE", features: [], helmet_count: 2, helmet_sizes: "M and L" })).toBe("2 helmets · M and L");
  });

  it("states the refund rule in force, and none before there is one", () => {
    const terms = { grace_minutes: 60, free_cancel_hours: 0, late_cancel_refund_percent: 50, minimum_age: 21 };
    expect(cancelText(terms)).toBe("Free cancellation until you get the vehicle.");
    expect(cancelText({ ...terms, free_cancel_hours: 24 })).toBe(
      "Full refund up to 24 hours before collection. 50% of the rent after that.",
    );
    expect(cancelText(null)).toBeNull();
  });

  it("explains the refund before and after the customer gets the vehicle", () => {
    const terms = { grace_minutes: 60, free_cancel_hours: 0, late_cancel_refund_percent: 50, minimum_age: 21 };
    const said = (...asked: Parameters<typeof cancelPoints>) => cancelPoints(...asked).map((point) => point.text);
    expect(said(terms, true)).toEqual([
      "Cancel and get all your money back.",
      "Only your deposit comes back, minus any charges.",
    ]);
    expect(said(terms, false)[1]).toBe("No refund.");
    expect(said({ ...terms, free_cancel_hours: 24 }, true)[0]).toBe(
      "Full refund up to 24 hours before collection. 50% of the rent after that.",
    );
    expect(cancelPoints(null, true)).toEqual([]);
  });
});
