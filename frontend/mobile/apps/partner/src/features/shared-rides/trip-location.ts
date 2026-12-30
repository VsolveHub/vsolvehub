/**
 * Where the car is during a shared trip, sent to the passengers about every 10 seconds.
 *
 * It belongs to the trip, not to a screen: the driver reads messages, opens Google Maps or locks
 * the phone, and passengers still see the car. On Android it is one consumer of the app's shared
 * location service (`features/location/tracking`), registered at start-up from `app/_layout.tsx`.
 * Elsewhere the app watches the position itself while it is open.
 *
 * Runs without React. It stops when the server says the trip is no longer under way.
 */
import { isApiRequestError } from "@vsolve/api-client";
import { kvGet, kvSet } from "@vsolve/mobile-core";
import { createTranslator } from "@vsolve/mobile-ui";
import * as Location from "expo-location";
import { Platform } from "react-native";

import {
  BRAND_NOTIFICATION_COLOR,
  attachLocationConsumer,
  detachLocationConsumer,
  newestLocation,
  registerLocationConsumer,
} from "@/features/location/tracking";
import { catalogs } from "@/i18n/catalogs";
import { useLocaleStore } from "@/i18n/locale-store";

import { sendPosition } from "./api";

const RIDE_KEY = "sharedTrip.tracking";
export const SEND_EVERY_MS = 10_000;
/** Readings come a little early or late; without slack every second one would be skipped. */
const SLACK_MS = 1_000;

let lastSent = 0;
let watch: Location.LocationSubscription | null = null;

export const asSent = (coords: Location.LocationObjectCoords) => ({
  latitude: coords.latitude.toFixed(6),
  longitude: coords.longitude.toFixed(6),
  heading: coords.heading === null || coords.heading < 0 ? null : Math.round(coords.heading) % 360,
});

function options(): Location.LocationTaskOptions {
  const { locale } = useLocaleStore.getState();
  const { t } = createTranslator(locale, catalogs[locale] ?? catalogs["en-IN"], catalogs["en-IN"]);
  return {
    accuracy: Location.Accuracy.High,
    timeInterval: SEND_EVERY_MS,
    distanceInterval: 0,
    deferredUpdatesInterval: 0,
    foregroundService: {
      notificationTitle: t("owner.track.title"),
      notificationBody: t("owner.track.body"),
      notificationColor: BRAND_NOTIFICATION_COLOR,
      killServiceOnDestroy: false,
    },
  };
}

/** Send the newest reading. A missed one is replaced by the next, so nothing is retried. */
export async function sendTripReading(locations: readonly Location.LocationObject[]): Promise<void> {
  const rideId = await kvGet(RIDE_KEY);
  if (!rideId) return stopTripLocation();
  const reading = newestLocation(locations);
  const now = Date.now();
  if (reading === null || (now >= lastSent && now - lastSent < SEND_EVERY_MS - SLACK_MS)) return;
  lastSent = now;
  try {
    await sendPosition(rideId, asSent(reading.coords));
  } catch (error) {
    // The trip ended, or it is not this person's: nothing may go on tracking them.
    if (isApiRequestError(error) && [401, 403, 404, 409].includes(error.status)) await stopTripLocation();
  }
}

/** Start with the app on screen. False when the phone doesn't let us see where it is. */
export async function startTripLocation(rideId: string): Promise<boolean> {
  try {
    if (!(await Location.getForegroundPermissionsAsync()).granted) return false;
    if ((await kvGet(RIDE_KEY)) !== rideId) lastSent = 0;
    await kvSet(RIDE_KEY, rideId);
    if (Platform.OS === "android") {
      await attachLocationConsumer("shared-trip");
    } else if (watch === null) {
      watch = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.High, timeInterval: SEND_EVERY_MS, distanceInterval: 50 },
        (location) => void sendTripReading([location]),
      );
    }
    return true;
  } catch {
    return false; // location is switched off, or Android refused: the screen offers to try again
  }
}

/** Stop for this trip, or for whichever one it is. Never throws. */
export async function stopTripLocation(rideId?: string): Promise<void> {
  try {
    if (rideId && (await kvGet(RIDE_KEY)) !== rideId) return;
    watch?.remove();
    watch = null;
    await kvSet(RIDE_KEY, "");
    if (Platform.OS === "android") await detachLocationConsumer("shared-trip");
  } catch {
    // The next reading finds no trip and stops the service.
  }
}

// Below Rides duty, whose captains need a reading every 5 seconds, and above Services presence.
registerLocationConsumer("shared-trip", {
  rank: 1.5,
  options,
  deliver: sendTripReading,
  signedOut: () => stopTripLocation(),
});
