import { whereToPropsFrom } from "./home-params";

test("carries the home's pickup, field, time, vehicle and microphone to the search", () => {
  expect(
    whereToPropsFrom({
      focus: "pickup",
      pickupLat: "17.4483",
      pickupLng: "78.3915",
      pickupLabel: "Madhapur, Hyderabad",
      pickupAt: "2026-12-24T05:45:00.000Z",
      vehicle: "AUTO",
      voice: "1",
    }),
  ).toEqual({
    initialPickup: { latitude: 17.4483, longitude: 78.3915, label: "Madhapur, Hyderabad" },
    focus: "pickup",
    initialPickupAt: new Date("2026-12-24T05:45:00.000Z"),
    vehicle: "AUTO",
    startVoice: true,
  });
});

test("leaves out anything missing or broken, so the search finds the pickup itself", () => {
  expect(whereToPropsFrom({ pickupLat: "x", pickupLng: "78", pickupLabel: "A", pickupAt: "soon", focus: "map" })).toEqual({
    initialPickup: null,
    focus: undefined,
    initialPickupAt: null,
    vehicle: undefined,
    startVoice: false,
  });
});
