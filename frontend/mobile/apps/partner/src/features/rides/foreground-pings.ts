/**
 * The captain's location while on duty off Android: in a browser or in Expo Go on an iPhone, in
 * the development preview only (`RIDES_ALL_PLATFORMS`, `model/shell.ts`). Neither can run
 * Android's location service, so this reads the position every 5 seconds while the app is open
 * and sends it the same way the service does (`sendNewestPing`). It asks for location "while
 * using the app" only, never in the background; with the app closed the pings stop, and the
 * server's 2-minute rule ends duty.
 */
import * as Location from "expo-location";

import { sendNewestPing } from "./location-task";

/** The brief's 5-second ping, as on Android (`LOCATION_OPTIONS`). */
const PING_EVERY_MS = 5000;

let timer: ReturnType<typeof setInterval> | null = null;
let reading = false;

/** Whether the foreground pings are running. */
export function foregroundPingsRunning(): boolean {
  return timer !== null;
}

async function pingOnce(): Promise<void> {
  // A slow reading (a first fix can take seconds) is not doubled up by the next tick.
  if (reading) return;
  reading = true;
  try {
    const location = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
    // The server ended duty, or the session ended: stop, as the Android service does.
    if ((await sendNewestPing([location])) === "stopped") stopForegroundPings();
  } catch {
    // No fix this time: the next tick tries again, and the server's 2-minute rule is the backstop.
  } finally {
    reading = false;
  }
}

/**
 * Start the pings, asking for location while using the app first. Throws when it is refused, so
 * going on duty can stop the server again at once.
 */
export async function startForegroundPings(): Promise<"started" | "unchanged"> {
  if (timer !== null) return "unchanged";
  const permission = await Location.requestForegroundPermissionsAsync();
  if (!permission.granted) throw new Error("Location is not allowed.");
  timer = setInterval(() => void pingOnce(), PING_EVERY_MS);
  void pingOnce();
  return "started";
}

/** Stop the pings. Never throws. */
export function stopForegroundPings(): void {
  if (timer !== null) clearInterval(timer);
  timer = null;
}
