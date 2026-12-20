import { describe, expect, it } from "vitest";

import { floorChoices, standardFloor } from "./room-management-model";

describe("one spelling per floor, as the server saves it", () => {
  it.each([
    ["floor 1", "1st floor"],
    ["1 floor", "1st floor"],
    ["1ST FLR", "1st floor"],
    ["First floor", "1st floor"],
    ["Floor no. 1", "1st floor"],
    ["level 1", "1st floor"],
    ["second", "2nd floor"],
    ["11", "11th floor"],
    ["21", "21st floor"],
    ["G", "Ground floor"],
    ["0", "Ground floor"],
    ["B1", "Basement"],
    ["basement 2", "Basement 2"],
    ["roof top", "Terrace"],
    ["LG", "Lower ground floor"],
    ["  mezzanine  ", "Mezzanine"],
    ["", ""],
  ])("%s → %s", (typed, saved) => {
    expect(standardFloor(typed)).toBe(saved);
  });

  it("offers each floor once, however the property spelled it before", () => {
    const choices = floorChoices(["Floor 1", "terrace", "Annexe"]);
    expect(choices.filter((floor) => floor === "1st floor")).toHaveLength(1);
    expect(choices).toContain("Terrace");
    expect(choices).toContain("Annexe");
    expect(choices).not.toContain("Floor 1");
  });
});
