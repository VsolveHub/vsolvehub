import { getPartnerChromeMode } from "./chrome";
import { dockNavFor, STAY_TAP_FIRST_NAV } from "../workspace/registry";

it("keeps Bookings in the host dock and the other Stays sections in the wide header", () => {
  expect(dockNavFor(STAY_TAP_FIRST_NAV).map((item) => item.href)).toEqual([
    "/home", "/stays", "/stays/bookings", "#notifications", "/me",
  ]);
  expect(STAY_TAP_FIRST_NAV.map((item) => item.href)).toEqual([
    "/home", "/stays", "/stays/enquiries", "/stays/visits", "/stays/bookings", "#notifications", "/me",
  ]);
});

it.each(["/stays", "/stays/properties/property/rooms", "/stays/properties/property/rooms/new"])('keeps the website header and tab navigation on %s', path => {
  expect(getPartnerChromeMode(path)).toBe("full");
});
it("keeps unrelated record screens focused", () => {
  expect(getPartnerChromeMode("/work/jobs/job")).toBe("focused");
});
