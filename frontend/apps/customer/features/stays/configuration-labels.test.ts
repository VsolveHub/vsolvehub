import { describe, expect, it } from "vitest";

import { roomConfigurationFacilities, roomConfigurationName } from "./model";

describe("guest configuration details", () => {
  it("distinguishes prices under the same room type in enquiry and visit selectors", () => {
    expect(roomConfigurationName({ name: "Single Room", configuration_name: "AC · Private balcony" })).toBe("Single Room · AC · Private balcony");
    expect(roomConfigurationName({ name: "Single Room", configuration_name: "" })).toBe("Single Room");
  });
  it("shows only declared facilities, omitting absent balconies", () => {
    expect(roomConfigurationFacilities({ ac: "Non AC", balcony: "None", bathroom: "Shared", facilities: ["Wardrobe"] })).toEqual(["Non AC", "Shared bathroom", "Wardrobe"]);
    expect(roomConfigurationFacilities({ ac: "AC", balcony: "Private" })).toEqual(["AC", "Private balcony"]);
  });
  it("handles older records without room attributes", () => {
    expect(roomConfigurationFacilities(null)).toEqual([]);
    expect(roomConfigurationFacilities("legacy")).toEqual([]);
  });
});
