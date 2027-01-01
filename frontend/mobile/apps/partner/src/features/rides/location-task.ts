/**
 * The captain's live location, sent every 5 seconds while on duty (Rides brief §5.13).
 *
 * Rides is one consumer of the app's shared location service (`features/location/tracking`),
 * which defines the task at module top level; this file is imported once from `app/_layout.tsx`,
 * so its consumer is registered even when Android starts the app's JavaScript without a screen.
 * It runs without React: no hooks, no navigation. It never restarts itself (Android
 * forbids starting a location service from the background); the screens start it, and stop it on
 * the answers below.
 */
import { isApiRequestError, request } from "@vsolve/api-client";
import { getApiClient, getMobileQueryClient } from "@vsolve/mobile-core";
import * as Location from "expo-location";

import { clockOffset, inServerTime, saveClockOffset } from "@/features/location/clock";
import {
  BRAND_NOTIFICATION_COLOR,
  LOCATION_TASK,
  detachLocationConsumer,
  newestLocation,
  registerLocationConsumer,
  signedIn,
  stopAllLocationTracking,
} from "@/features/location/tracking";
import { captainStatusKey } from "./queries";

/** The shared service's task: the Rides V1 name, so a phone on duty keeps it across updates. */
export const RIDES_LOCATION_TASK = LOCATION_TASK;

/** The exact options from the brief. `distanceInterval: 0` keeps a parked captain pinging. */
export const LOCATION_OPTIONS: Location.LocationTaskOptions = {
  accuracy: Location.Accuracy.High,
  timeInterval: 5000,
  distanceInterval: 0,
  deferredUpdatesInterval: 0,
  foregroundService: {
    notificationTitle: "You're on duty",
    notificationBody: "VSolve Rides is using your location to send you ride requests. Tap to open.",
    notificationColor: BRAND_NOTIFICATION_COLOR,
    killServiceOnDestroy: false,
  },
};

export type PingOutcome = "sent" | "stopped" | "dropped" | "clock_refreshed";

/** At most one clock refresh a minute, however many stale answers arrive. */
const CLOCK_REFRESH_GAP_MS = 60_000;
let lastClockRefresh = 0;

/**
 * Rides no longer needs the location service. It stops, unless Services is still using it, in
 * which case it carries on with Services' settings. Never throws.
 */
export async function stopLocationTask(): Promise<void> {
  try {
    await detachLocationConsumer("rides");
  } catch {
    // Storage unreadable: the service stops when the next reading finds no consumer.
  }
}

export { newestLocation };

async function refreshClock(): Promise<void> {
  const now = Date.now();
  if (now - lastClockRefresh < CLOCK_REFRESH_GAP_MS) return;
  lastClockRefresh = now;
  const me = await request(() => getApiClient().GET("/api/v1/partner/rides/me/"));
  await saveClockOffset(me.server_now);
}

/**
 * Send the newest reading. No queue and no retry: a dropped ping is replaced 5 seconds later,
 * and a ping older than 30 s is useless anyway.
 */
export async function sendNewestPing(locations: readonly Location.LocationObject[]): Promise<PingOutcome> {
  // A request without a token answers "not signed in", and the client then signs the captain
  // out. So the token is read first, and without one nothing may track: the service stops.
  if (!(await signedIn())) {
    await stopAllLocationTracking();
    return "stopped";
  }

  const location = newestLocation(locations);
  const accuracy = location?.coords.accuracy ?? 0;
  if (location === null || !(accuracy > 0)) return "dropped";
  const heading = location.coords.heading;
  const capturedAt = inServerTime(location.timestamp, await clockOffset());

  try {
    await request(() =>
      getApiClient().POST("/api/v1/partner/rides/location/", {
        body: {
          latitude: location.coords.latitude,
          longitude: location.coords.longitude,
          accuracy_m: accuracy,
          heading: heading !== null && heading >= 0 && heading <= 360 ? heading : null,
          captured_at: capturedAt,
        },
      }),
    );
    return "sent";
  } catch (error) {
    if (!isApiRequestError(error)) return "dropped"; // no signal: the next ping comes in 5 s
    if (error.code === "not_on_duty" || error.code === "not_authenticated" || error.code === "session_expired" || error.status === 401) {
      // The server ended duty (daily fee, no pings, Operations), or the session really ended.
      await stopLocationTask();
      // An open Home would go on saying "on duty": nothing else reads the status again.
      if (error.code === "not_on_duty") {
        void getMobileQueryClient().invalidateQueries({ queryKey: captainStatusKey });
      }
      return "stopped";
    }
    if (error.code === "location_stale") {
      try {
        await refreshClock();
        return "clock_refreshed";
      } catch {
        return "dropped";
      }
    }
    return "dropped"; // location_unavailable (Redis down) and anything else: carry on
  }
}

/** Tests only. */
export function resetLocationTaskForTests(): void {
  lastClockRefresh = 0;
}

// Ranked above Services: while both are active, the service runs at Rides' 5-second settings and
// Services still sends at its own pace from the same readings.
registerLocationConsumer("rides", {
  rank: 2,
  options: () => LOCATION_OPTIONS,
  deliver: sendNewestPing,
});
