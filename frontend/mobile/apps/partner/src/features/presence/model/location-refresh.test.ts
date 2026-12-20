import { getCurrentPosition } from "@vsolve/mobile-core";

import { locationRefresh, rememberLocationConsent } from "./location-refresh";

jest.mock("@vsolve/mobile-core", () => ({ getCurrentPosition: jest.fn() }));
// The server's clock is 30 s ahead of the phone's.
jest.mock("@/features/location/clock", () => ({
  clockOffset: async () => 30_000,
  inServerTime: (phoneMs: number, offsetMs: number) => new Date(phoneMs + offsetMs).toISOString(),
}));
const mockPosition = getCurrentPosition as jest.Mock;

const fix = (accuracy: number) => ({ coords: { latitude: 17.4401234, longitude: 78.3489, accuracy } });

beforeEach(() => {
  mockPosition.mockReset();
  rememberLocationConsent(null);
});

it("sends nothing until the panel has read the partner's location consent", async () => {
  mockPosition.mockResolvedValue(fix(20));
  await expect(locationRefresh()).resolves.toEqual({});
  expect(mockPosition).not.toHaveBeenCalled();
});

it("sends a whole, accurate fix and never prompts", async () => {
  rememberLocationConsent("2026-07");
  mockPosition.mockResolvedValue(fix(20.2));
  await expect(locationRefresh()).resolves.toEqual({
    latitude: "17.440123",
    longitude: "78.348900",
    accuracy_m: 21,
    consent_version: "2026-07",
  });
  expect(mockPosition).toHaveBeenCalledWith(expect.objectContaining({ prompt: false }));
});

it("leaves out an inaccurate fix and a failed lookup", async () => {
  rememberLocationConsent("2026-07");
  mockPosition.mockResolvedValue(fix(900));
  await expect(locationRefresh()).resolves.toEqual({});
  mockPosition.mockRejectedValue(new Error("denied"));
  await expect(locationRefresh()).resolves.toEqual({});
});

it("dates a cached fix by when it was taken, in server time, so it never counts as newer", async () => {
  rememberLocationConsent("2026-07");
  const taken = Date.parse("2026-12-18T09:00:00Z");
  mockPosition.mockResolvedValue({ ...fix(20), timestamp: taken });
  await expect(locationRefresh()).resolves.toEqual({
    latitude: "17.440123",
    longitude: "78.348900",
    accuracy_m: 20,
    consent_version: "2026-07",
    captured_at: "2026-12-18T09:00:30.000Z",
  });
});

it("sends a fix without a capture time as before when the reading has none", async () => {
  rememberLocationConsent("2026-07");
  mockPosition.mockResolvedValue(fix(20));
  await expect(locationRefresh()).resolves.not.toHaveProperty("captured_at");
});
