import { describe, expect, it } from "vitest";

import { nudgeAllowedOn } from "./nudge-route";

describe("nudgeAllowedOn", () => {
  it("stays off account pages and listings", () => {
    for (const path of ["/account", "/account/privacy", "/listings", "/listings/abc"]) {
      expect(nudgeAllowedOn(path)).toBe(false);
    }
  });

  it("still shows where someone may be about to book", () => {
    for (const path of ["/", "/services", "/activity", "/accounting"]) {
      expect(nudgeAllowedOn(path)).toBe(true);
    }
  });
});
