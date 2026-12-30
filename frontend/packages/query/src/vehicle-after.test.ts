import { describe, expect, it } from "vitest";

import { fineMoment, typedTime } from "./vehicle-after";

describe("typedTime", () => {
  it.each([
    ["", ""],
    ["1", "1"],
    ["14", "14"],
    ["142", "14:2"],
    ["1420", "14:20"],
    ["14:20", "14:20"],
    ["920", "09:20"],
    ["9", "09"],
    ["14205", "14:20"],
    ["ab", ""],
  ])("shows %j as %j", (typed, shown) => {
    expect(typedTime(typed)).toBe(shown);
  });

  it("can be deleted one key at a time", () => {
    expect(typedTime("14:2")).toBe("14:2");
    expect(typedTime("14:")).toBe("14");
  });

  it("leaves a time that does not exist to be refused by the form", () => {
    expect(fineMoment({ date: "2027-01-15", time: typedTime("1475") })).toBeNull();
    expect(fineMoment({ date: "2027-01-15", time: typedTime("1420") })).not.toBeNull();
  });
});
