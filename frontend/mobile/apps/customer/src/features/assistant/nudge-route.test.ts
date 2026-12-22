import { nudgeAllowedOn } from "./nudge-route";

describe("nudgeAllowedOn", () => {
  it("stays off account pages and listings", () => {
    for (const path of ["/account", "/account/privacy", "/listings", "/listings/abc"]) {
      expect(nudgeAllowedOn(path)).toBe(false);
    }
  });

  it("stays off the Rides pages, where it covered the button at their foot", () => {
    for (const path of ["/rides", "/rides/start", "/rides/choose-ride", "/rides/ride/abc"]) {
      expect(nudgeAllowedOn(path)).toBe(false);
    }
  });

  it("still shows where someone may be about to book", () => {
    for (const path of ["/", "/services", "/activity", "/accounting"]) {
      expect(nudgeAllowedOn(path)).toBe(true);
    }
  });
});
