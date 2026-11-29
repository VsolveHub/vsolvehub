import { getCurrentPosition } from "@vsolve/mobile-core";

import { LOCATE_DENIED, LOCATE_FAILED, getDevicePosition, locateErrorMessage } from "./locate-device";

/**
 * "Use my location" on the crew and request address picker. It used to read `navigator.geolocation`,
 * which React Native does not have, so every press failed; it now asks the app's location reader.
 */

jest.mock("@vsolve/mobile-core", () => ({ getCurrentPosition: jest.fn() }));

const currentPosition = getCurrentPosition as jest.Mock;

beforeEach(() => currentPosition.mockReset());

test("asks for a fresh fix, prompting for permission, within ten seconds", async () => {
  currentPosition.mockResolvedValue({ coords: { latitude: 17.41, longitude: 78.49, accuracy: 12 }, timestamp: 1 });

  await expect(getDevicePosition()).resolves.toMatchObject({ coords: { latitude: 17.41, longitude: 78.49 } });
  expect(currentPosition).toHaveBeenCalledWith({ prompt: true, maxAgeMs: 0, timeoutMs: 10_000 });
});

test("a refused permission (code 1) reads as 'denied'; every other failure as the general one", () => {
  expect(locateErrorMessage({ code: 1, message: "denied" })).toBe(LOCATE_DENIED);
  expect(locateErrorMessage({ code: 2, message: "unavailable" })).toBe(LOCATE_FAILED);
  expect(locateErrorMessage({ code: 3, message: "timeout" })).toBe(LOCATE_FAILED);
  expect(locateErrorMessage({ code: 4, message: "location off" })).toBe(LOCATE_FAILED);
  expect(locateErrorMessage(new Error("anything"))).toBe(LOCATE_FAILED);
});
