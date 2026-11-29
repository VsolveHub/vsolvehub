// Ported from frontend/apps/customer/features/addresses/locate-device.ts
import { getCurrentPosition, type CurrentPosition } from "@vsolve/mobile-core";

/**
 * Device geolocation for the address picker.
 *
 * Shared by the crew booking form and the request flow so the permission prompt, the timeout and
 * the copy a Customer reads when it fails are the same in both places. The pin is requested on a
 * button press, never on mount.
 *
 * The web reads `navigator.geolocation`. React Native has no `navigator.geolocation` unless
 * something installs it, and nothing in this app does — so the straight port rejected every
 * press as "unsupported" and "Use my location" never worked on a phone. It now asks the app's one
 * location reader, `getCurrentPosition` from `@vsolve/mobile-core` (expo-location), which answers
 * in the browser API's shape: a position with `coords`, or an error carrying the same numeric
 * `code` (1 denied, 2 unavailable, 3 timeout, plus 4 when the phone's location switch is off).
 *
 * A fresh fix every press (`maxAgeMs: 0`), as the web's `maximumAge: 0`.
 */

export const LOCATE_DENIED =
  "Location access was denied. Allow it in your phone's settings, or add the address manually.";

export const LOCATE_FAILED =
  "Couldn't get your location. Add the address manually instead.";

const GEO_TIMEOUT_MS = 10_000;

export function locateErrorMessage(error: unknown): string {
  if (typeof error === "object" && error !== null && "code" in error) {
    if ((error as { code: unknown }).code === 1) return LOCATE_DENIED;
  }
  return LOCATE_FAILED;
}

export function getDevicePosition(): Promise<CurrentPosition> {
  return getCurrentPosition({ prompt: true, maxAgeMs: 0, timeoutMs: GEO_TIMEOUT_MS });
}

/** Coordinates with empty address text, used when reverse geocoding fails. */
export function coordsOnlyAddress(
  latitude: string,
  longitude: string,
): {
  formatted_address: string;
  line1: string;
  locality: string;
  city: string;
  state: string;
  postal_code: string;
  country_code: string;
  latitude: string;
  longitude: string;
  provider: string;
} {
  return {
    formatted_address: "",
    line1: "",
    locality: "",
    city: "",
    state: "",
    postal_code: "",
    country_code: "IN",
    latitude,
    longitude,
    provider: "device",
  };
}
