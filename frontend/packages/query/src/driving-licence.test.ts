import { describe, expect, it } from "vitest";

import {
  LICENCE_STATUS_PATH,
  changeLicencePath,
  licencePath,
  licenceResult,
  licenceStatusPath,
  missingDetails,
  photoProblem,
  rentalFor,
  rentalFromQuery,
  rentalOf,
  timesOf,
  type LicenceStatus,
} from "./driving-licence";

const times = { day: "2027-01-14", time: "10:00", days: 2 };
const rental = rentalFor("creta", times);
const status = (change: Partial<LicenceStatus>): LicenceStatus => ({
  state: "MISSING",
  problem: null,
  message: "",
  needed_class: "LMV",
  minimum_age: 21,
  expires_on: null,
  vehicle: null,
  starts_at: null,
  days: null,
  ...change,
});

describe("the rental in the address", () => {
  it("survives the way through sign-in", () => {
    const query = new URLSearchParams(licencePath(rental).split("?")[1]);
    expect(
      rentalFromQuery({ vehicle: query.get("vehicle"), from: query.get("from"), days: query.get("days") }),
    ).toEqual(rental);
    expect(timesOf(rental)).toEqual(times);
    expect(changeLicencePath(rental)).toBe(`${licencePath(rental)}&change=1`);
  });

  it("is refused when it is broken", () => {
    expect(rentalFromQuery({})).toBeNull();
    expect(rentalFromQuery({ vehicle: "creta", from: "soon", days: "2" })).toBeNull();
    expect(rentalFromQuery({ vehicle: "creta", from: rental.startsAt, days: "0" })).toBeNull();
  });

  it("is left out for the last licence sent", () => {
    expect(licenceStatusPath()).toBe(LICENCE_STATUS_PATH);
    expect(rentalOf(status({ starts_at: rental.startsAt, days: 2 }))).toBeNull();
  });
});

describe("what is missing", () => {
  it("names every part, then nothing", () => {
    expect(
      Object.keys(missingDetails({}, { number: " ", expiresOn: null, dateOfBirth: null })).sort(),
    ).toEqual(["BACK", "FRONT", "dateOfBirth", "expiresOn", "number"]);
    expect(
      missingDetails(
        { FRONT: "a", BACK: "b" },
        { number: "TS0920180002481", expiresOn: "2032-05-31", dateOfBirth: "1997-03-02" },
      ),
    ).toEqual({});
  });

  it("takes only photos the partner can look at", () => {
    expect(photoProblem({ type: "application/pdf", size: 10 })).toBe("Choose a JPEG or PNG photo.");
    expect(photoProblem({ type: "image/jpeg", size: 11 * 1024 * 1024 })).toBe(
      "The photo must be 10 MB or smaller.",
    );
    expect(photoProblem({ type: "image/png", size: 10 })).toBeNull();
  });
});

describe("the result", () => {
  it("gives the reason and asks again when it cannot be used", () => {
    const message = "Your licence does not cover this vehicle class.";
    expect(licenceResult(status({ state: "NOT_VALID", message }))).toMatchObject({
      tone: "bad",
      detail: message,
      action: "Add licence",
    });
    expect(licenceResult(status({ state: "ADDED" })).action).toBe("Continue booking");
  });
});
