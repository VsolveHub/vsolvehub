/**
 * Going on and off duty, in the order the brief sets (§5.13), so the server is never left on
 * duty while the phone sends nothing.
 */
import { request } from "@vsolve/api-client";
import { getApiClient } from "@vsolve/mobile-core";
import { Platform } from "react-native";

import { saveClockOffset } from "@/features/location/clock";
import { attachLocationConsumer, detachLocationConsumer } from "@/features/location/tracking";

import { foregroundPingsRunning, startForegroundPings, stopForegroundPings } from "./foreground-pings";
import { stopLocationTask } from "./location-task";

// The location switch helpers are shared with Services; the Rides screens keep importing them here.
export { locationSwitchOn, turnOnLocation } from "@/features/location/device";

export const START_FAILED_MESSAGE = "Couldn't start location. Try again.";

/**
 * Only Android runs the location service. Elsewhere Rides opens only in the development preview
 * (`RIDES_ALL_PLATFORMS`), and duty sends the location while the app is open (`foreground-pings`).
 */
function hasLocationService(): boolean {
  return Platform.OS === "android";
}

/** Start sending the location: "unchanged" when it already was. */
async function startSending(): Promise<"started" | "reconfigured" | "unchanged"> {
  if (!hasLocationService()) return startForegroundPings();
  // The shared location service, at Rides' 5-second settings (`location-task.ts`).
  return attachLocationConsumer("rides");
}

async function serverStop(): Promise<void> {
  try {
    await request(() => getApiClient().POST("/api/v1/partner/rides/duty/stop/"));
  } catch {
    // The 2-minute no-ping rule on the server ends duty anyway.
  }
}

/**
 * 1. The server puts the captain on duty (or refuses, with the reason).
 * 2. The clock offset is saved from its `server_now`.
 * 3. The location service starts. If it cannot, duty is stopped again at once.
 * Must run while the app is on screen: Android forbids starting the service from the background.
 */
export async function goOnDuty(): Promise<void> {
  const status = await request(() => getApiClient().POST("/api/v1/partner/rides/duty/start/"));
  await saveClockOffset(status.server_now);
  try {
    await startSending();
  } catch {
    await serverStop();
    throw new Error(START_FAILED_MESSAGE);
  }
}

/** Stop the phone first, then the server; if the server call fails, its no-ping rule finishes it. */
export async function goOffDuty(): Promise<void> {
  stopForegroundPings();
  await stopLocationTask();
  await request(() => getApiClient().POST("/api/v1/partner/rides/duty/stop/"));
}

export type ReconcileResult = "in_sync" | "restarted" | "stopped";

/**
 * Run whenever the app opens or comes to the front: make the phone match the server.
 * - Server on duty, phone not sending (phone restarted, service killed): start it again, since
 *   the app is on screen. If that fails, take the server off duty rather than leave it silent.
 * - Server off duty, phone still sending: stop the phone. The app then says why, from
 *   `last_duty_end`.
 */
export async function reconcileDuty(serverOnDuty: boolean): Promise<ReconcileResult> {
  if (serverOnDuty) {
    try {
      // Restarts only when the service is off or not at Rides' settings; otherwise in sync.
      return (await startSending()) === "unchanged" ? "in_sync" : "restarted";
    } catch {
      await serverStop();
      return "stopped";
    }
  }
  if (!hasLocationService()) {
    const wasSending = foregroundPingsRunning();
    stopForegroundPings();
    return wasSending ? "stopped" : "in_sync";
  }
  try {
    return (await detachLocationConsumer("rides")) ? "stopped" : "in_sync";
  } catch {
    return "in_sync";
  }
}
