import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { locationRefresh, rememberLocationConsent } from "./location-refresh";

const getCurrentPosition = vi.fn();
const query = vi.fn();

function position(accuracy: number) {
  return { coords: { latitude: 17.4401234, longitude: 78.3489, accuracy } };
}

beforeEach(() => {
  rememberLocationConsent(null);
  getCurrentPosition.mockReset();
  query.mockReset();
  vi.stubGlobal("navigator", { geolocation: { getCurrentPosition }, permissions: { query } });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it("sends nothing until the panel has read the partner's location consent", async () => {
  query.mockResolvedValue({ state: "granted" });
  await expect(locationRefresh()).resolves.toEqual({});
  expect(getCurrentPosition).not.toHaveBeenCalled();
});

it("never asks the browser for a position it would have to prompt for", async () => {
  rememberLocationConsent("2026-07");
  query.mockResolvedValue({ state: "prompt" });
  await expect(locationRefresh()).resolves.toEqual({});
  expect(getCurrentPosition).not.toHaveBeenCalled();
});

it("sends a whole, accurate fix once location is granted", async () => {
  rememberLocationConsent("2026-07");
  query.mockResolvedValue({ state: "granted" });
  getCurrentPosition.mockImplementation((resolve: (value: unknown) => void) => resolve(position(20.2)));
  await expect(locationRefresh()).resolves.toEqual({
    latitude: "17.440123",
    longitude: "78.348900",
    accuracy_m: 21,
    consent_version: "2026-07",
  });
});

it("leaves out an inaccurate fix", async () => {
  rememberLocationConsent("2026-07");
  query.mockResolvedValue({ state: "granted" });
  getCurrentPosition.mockImplementation((resolve: (value: unknown) => void) => resolve(position(900)));
  await expect(locationRefresh()).resolves.toEqual({});
});
