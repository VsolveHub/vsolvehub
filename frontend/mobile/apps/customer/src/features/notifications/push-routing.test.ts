import { resolveCustomerPush, resolveCustomerPushData } from "./push-routing";

describe("resolveCustomerPush", () => {
  it("routes a requirement notice to the request", () => {
    expect(resolveCustomerPush({ kind: "REQUIREMENT", id: "req-9" })).toEqual({
      type: "route",
      href: "/requests/req-9",
    });
  });

  it("opens the customer's coins for a coins-ready notice", () => {
    expect(resolveCustomerPush({ kind: "COINS", id: "grant-1" })).toEqual({
      type: "route",
      href: "/account/coins",
    });
  });

  it("opens a self-drive rental on its own page, and any other rental in Bookings", () => {
    expect(resolveCustomerPush({ kind: "RENTAL_VEHICLE_BOOKING", id: "b1" })).toEqual({
      type: "route",
      href: "/rentals/self-drive/bookings/b1",
    });
    expect(resolveCustomerPush({ kind: "RENTAL_BOOKING", id: "b2" })).toEqual({
      type: "route",
      href: "/activity?type=rentals",
    });
  });

  it("opens the ride for a ride notice", () => {
    expect(resolveCustomerPushData({ target: { kind: "RIDE", id: "ride-1" } })).toEqual({
      type: "route",
      href: "/rides/ride/ride-1",
    });
  });

  it("opens notifications when the kind is unknown", () => {
    expect(resolveCustomerPush({ kind: "PAYOUT_BATCH", id: "x" })).toEqual({ type: "notifications" });
    expect(resolveCustomerPush(null)).toEqual({ type: "notifications" });
  });
});

describe("resolveCustomerPushData (OneSignal)", () => {
  it("prefers the notification's own target", () => {
    expect(resolveCustomerPushData({ target: { kind: "REQUIREMENT", id: "req-9" } })).toEqual({
      type: "route",
      href: "/requests/req-9",
    });
  });

  it("opens the app screen a web link points at, when the app has it", () => {
    expect(resolveCustomerPushData({ url: "https://www.vsolvehub.com/bookings/b-1" })).toEqual({
      type: "route",
      href: "/bookings/b-1",
    });
  });

  it("opens a Rides page from a web link", () => {
    expect(resolveCustomerPushData({ url: "https://www.vsolvehub.com/rides/history" })).toEqual({
      type: "route",
      href: "/rides/history",
    });
  });

  it("opens notifications for a page the app does not have, or no link at all", () => {
    expect(resolveCustomerPushData({ url: "https://www.vsolvehub.com/about" })).toEqual({ type: "notifications" });
    expect(resolveCustomerPushData({})).toEqual({ type: "notifications" });
  });
});
