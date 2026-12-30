import { currentHref, isCustomerTabActive, requiresCustomerSignIn } from "./navigation";

describe("customer navigation", () => {
  it("gates the signed-in trees and leaves home and services public", () => {
    expect(requiresCustomerSignIn("/account")).toBe(true);
    expect(requiresCustomerSignIn("/account/privacy")).toBe(true);
    expect(requiresCustomerSignIn("/notifications")).toBe(true);
    expect(requiresCustomerSignIn("/bookings/abc")).toBe(true);
    expect(requiresCustomerSignIn("/requests")).toBe(true);
    expect(requiresCustomerSignIn("/rentals/self-drive/licence/status")).toBe(true);
    expect(requiresCustomerSignIn("/rentals/self-drive")).toBe(false);
    expect(requiresCustomerSignIn("/")).toBe(false);
    expect(requiresCustomerSignIn("/catalog")).toBe(false);
    expect(requiresCustomerSignIn("/login")).toBe(false);
  });

  it("keeps the Bookings tab active on activity and bookings", () => {
    expect(isCustomerTabActive("/activity", "/activity")).toBe(true);
    expect(isCustomerTabActive("/activity", "/bookings/group")).toBe(true);
    expect(isCustomerTabActive("/activity", "/catalog")).toBe(false);
    expect(isCustomerTabActive("/", "/")).toBe(true);
    expect(isCustomerTabActive("/", "/catalog")).toBe(false);
    expect(isCustomerTabActive("/catalog", "/catalog/cleaning")).toBe(true);
  });

  it("gates the crew and quote flows a service tile opens", () => {
    expect(requiresCustomerSignIn("/requests/book/housekeeping-staff")).toBe(true);
    expect(requiresCustomerSignIn("/requests/new/full-home-rewiring")).toBe(true);
    expect(requiresCustomerSignIn("/catalog/manpower")).toBe(false);
  });

  it("rebuilds the current screen with its query so a sign-in detour returns to it", () => {
    expect(
      currentHref("/catalog/manpower", ["(tabs)", "catalog", "[category]"], {
        category: "manpower",
        tile: "housekeeping",
      }),
    ).toBe("/catalog/manpower?tile=housekeeping");
    expect(
      currentHref("/requests/book/housekeeping-staff", ["(tabs)", "requests", "book", "[service]"], {
        service: "housekeeping-staff",
      }),
    ).toBe("/requests/book/housekeeping-staff");
    expect(currentHref("/catalog", ["(tabs)", "catalog"], { q: "deep clean", tag: ["a", "b"] })).toBe(
      "/catalog?q=deep%20clean&tag=a&tag=b",
    );
  });
});
