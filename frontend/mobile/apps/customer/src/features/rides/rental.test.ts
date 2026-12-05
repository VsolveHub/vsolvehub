import { defaultPackage, rentalExtraText, rentalPackages } from "./rental";

const pack = (hours: number) => ({ hours, km: hours * 10, price_paise: hours * 20000 });

describe("the rental packages", () => {
  it("lists each package some vehicle offers once, shortest first", () => {
    const availability = {
      rental: [
        { vehicle_type: "TEMPO", packages: [pack(8), pack(4)] }, // no 2 h
        { vehicle_type: "CAB", packages: [pack(2), pack(4), pack(8)] },
      ],
    };

    expect(rentalPackages(availability)).toEqual([
      { hours: 2, km: 20 },
      { hours: 4, km: 40 },
      { hours: 8, km: 80 },
    ]);
  });

  it("is empty where no rental runs, or before the answer", () => {
    expect(rentalPackages({ rental: [] })).toEqual([]);
    expect(rentalPackages(undefined)).toEqual([]);
  });

  it("starts on 4 h when offered, else on the shortest", () => {
    expect(defaultPackage([{ hours: 2, km: 20 }, { hours: 4, km: 40 }])).toBe(4);
    expect(defaultPackage([{ hours: 8, km: 80 }])).toBe(8);
    expect(defaultPackage([])).toBeNull();
  });
});

describe("the line about going over the package", () => {
  it("uses the quote's own rates", () => {
    const quote = { rental_hours: 4, included_km: 40, extra_km_paise: 1200, extra_minute_paise: 200 };

    expect(rentalExtraText(quote)).toBe("After 4 h / 40 km: ₹12/km, ₹2/min");
  });

  it("says nothing for a quote that is not a rental", () => {
    expect(rentalExtraText({ rental_hours: null, included_km: null })).toBeNull();
    expect(rentalExtraText({})).toBeNull();
  });
});
