import { appChromeLayout, CUSTOMER_VIEWPORT_WIDTH_CLASS, isRidesHubPath, showFixedBackButton } from "./app-chrome-layout";

describe("appChromeLayout", () => {
  it("binds static chrome to the same visual viewport as fixed navigation", () => {
    const classes = CUSTOMER_VIEWPORT_WIDTH_CLASS.split(" ");
    expect(classes).toEqual(expect.arrayContaining(["w-dvw", "max-w-none", "overflow-x-clip"]));
    expect(classes).not.toContain("w-fit");
    expect(classes).not.toContain("max-w-lg");
  });

  it("gives the cart one viewport calculation and no mobile marketing footer", () => {
    const layout = appChromeLayout("/cart");
    expect(layout.hideMobileFooter).toBe(true);
    expect(layout.contentMinHeightClass).toContain("100dvh-7.5rem");
    expect(layout.mobileBackHref).toBe("/catalog");
    expect(layout.hideMobileChrome).toBe(true);
  });

  it("gives checkout the same focused mobile frame as the cart", () => {
    const layout = appChromeLayout("/checkout");
    expect(layout.hideMobileChrome).toBe(true);
    expect(layout.mobileBackHref).toBe("/cart");
  });

  it("gives the notifications page a full-screen mobile frame", () => {
    const layout = appChromeLayout("/notifications");
    expect(layout.hideMobileChrome).toBe(true);
    expect(layout.hideMobileFooter).toBe(true);
  });

  it("keeps the bottom bar on the Pick up & Drop home and Rides history only (rides V3, V9)", () => {
    for (const path of ["/rides/start", "/(tabs)/rides/start", "/rides/history/"]) {
      expect(isRidesHubPath(path)).toBe(true);
      expect(appChromeLayout(path).hideMobileFooter).toBe(false);
      expect(appChromeLayout(path).hideMobileChrome).toBeUndefined();
    }
    for (const path of ["/rides", "/rides/choose-ride", "/rides/parcel/review", "/rides/ride/abc"]) {
      expect(isRidesHubPath(path)).toBe(false);
      expect(appChromeLayout(path).hideMobileChrome).toBe(true);
    }
  });

  it("keeps the existing site footer and page height on non-cart routes", () => {
    expect(appChromeLayout("/catalog")).toEqual({
      contentMinHeightClass: "min-h-screen",
      hideMobileFooter: false,
    });
  });

  it("does not stack a circular back button on a claimed booking screen", () => {
    expect(showFixedBackButton("/requests/book/event-staff-by-the-day", true)).toBe(false);
    expect(showFixedBackButton("/book/crew", true)).toBe(false);
  });

  it("still shows the floating back on design artboards", () => {
    expect(showFixedBackButton("/design/m2/choose-visits", false)).toBe(true);
  });
});

it("reserves the footer for property actions only on stay detail routes", () => {
  expect(appChromeLayout("/(tabs)/stays/demo-pg").hideMobileFooter).toBe(true);
  expect(appChromeLayout("/stays").hideMobileFooter).toBe(false);
  expect(appChromeLayout("/stays/mine").hideMobileFooter).toBe(false);
});
