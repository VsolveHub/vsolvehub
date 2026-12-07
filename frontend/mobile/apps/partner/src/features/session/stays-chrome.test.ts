import { getPartnerChromeMode } from "./chrome";

it.each(["/stays", "/stays/properties/property/rooms", "/stays/properties/property/rooms/new"])('keeps the website header and tab navigation on %s', path => {
  expect(getPartnerChromeMode(path)).toBe("full");
});
it("keeps unrelated record screens focused", () => {
  expect(getPartnerChromeMode("/work/jobs/job")).toBe("focused");
});
