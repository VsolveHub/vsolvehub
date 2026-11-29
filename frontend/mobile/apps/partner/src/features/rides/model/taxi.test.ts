import { pickupAtText, rentalUsageText, tripKindLine } from "./taxi";

const SAT_6_AM = new Date(2026, 10, 28, 6, 0).toISOString();

describe("the trip kind line", () => {
  it("names each kind", () => {
    expect(tripKindLine({ kind: "RIDE" })).toBe("RIDE");
    expect(tripKindLine({ kind: "RENTAL", rental_hours: 4 })).toBe("RENTAL 4 h");
    expect(tripKindLine({ kind: "OUTSTATION", round_trip: false })).toBe("OUTSTATION · ONE WAY");
    expect(tripKindLine({ kind: "OUTSTATION", round_trip: true })).toBe("OUTSTATION · ROUND TRIP");
  });

  it("adds the day and time of a trip booked for later", () => {
    expect(tripKindLine({ kind: "OUTSTATION", round_trip: false, pickup_at: SAT_6_AM })).toBe(
      "OUTSTATION · ONE WAY · Sat 6:00 AM",
    );
    expect(pickupAtText(SAT_6_AM)).toBe("Pickup at Sat 6:00 AM");
    expect(pickupAtText(null)).toBeNull();
  });

  it("leaves a parcel to its own label", () => {
    expect(tripKindLine({ kind: "PARCEL" })).toBeNull();
  });
});

describe("rental use", () => {
  it("says the time and km used against the package", () => {
    expect(rentalUsageText({ hours: 4, included_km: 40, used_minutes: 90, used_km: 12 })).toBe(
      "1 h 30 m of 4 h · 12 of 40 km",
    );
    expect(rentalUsageText({ hours: 2, included_km: 20, used_minutes: 35, used_km: 3 })).toBe(
      "35 m of 2 h · 3 of 20 km",
    );
  });
});
