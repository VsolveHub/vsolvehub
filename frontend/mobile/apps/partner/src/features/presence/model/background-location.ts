/**
 * Services presence with the screen off (Android only).
 *
 * An online home-service Partner's phone keeps sending the online session's heartbeat, with its
 * newest location, from the app's shared location service (`features/location/tracking`). That
 * keeps them in the instant-job pool while the phone is locked or another app is open: Django
 * renews the session with every heartbeat and needs a fix no older than 30 minutes and no worse
 * than 500 m (`PARTNER_LOCATION_STALE_SECONDS`, `PARTNER_LOCATION_MAX_ACCURACY_METERS`).
 *
 * Services is one consumer of that service; Rides duty is another. Going online here never puts
 * anyone on Rides duty, and nothing here reads or sends Rides data. Runs without React: it can be
 * called after Android restarted the app's JavaScript with no screen.
 *
 * ## How often
 *
 * A low-power reading about every 5 minutes, and a heartbeat about every 10, sooner when the
 * Partner has moved 1 km. A distance filter cannot do "every 10 minutes, or sooner when moved":
 * on Android it means time *and* distance, so a Partner waiting at home would get no readings and
 * turn stale. Readings are not taken more often than that, and the device's accuracy is used as
 * it comes: a reading worse than 500 m is not sent as a location, only as a heartbeat.
 */
import { isApiRequestError, request } from "@vsolve/api-client";
import { getApiClient, kvGet, kvSet } from "@vsolve/mobile-core";
import { createTranslator } from "@vsolve/mobile-ui";
import { measuredAccuracy } from "@vsolve/query/partner-preferences";
import * as Location from "expo-location";
import { Platform } from "react-native";

import { clockOffset, inServerTime, saveClockOffset } from "@/features/location/clock";
import {
  BRAND_NOTIFICATION_COLOR,
  attachLocationConsumer,
  detachLocationConsumer,
  newestLocation,
  registerLocationConsumer,
  type AttachResult,
} from "@/features/location/tracking";
import { catalogs } from "@/i18n/catalogs";
import { useLocaleStore } from "@/i18n/locale-store";

import { clearStoredSession, readPersistedSession } from "./stored-session";

export const SERVICES_READING_INTERVAL_MS = 5 * 60_000;
export const SERVICES_REFRESH_MS = 10 * 60_000;
export const SERVICES_MOVED_METERS = 1000;

const CONSENT_KEY = "presence.locationConsent";
const LAST_BEAT_KEY = "presence.lastBackgroundBeat";

/** Answers that mean the session is over, whatever the phone thinks. */
const ENDED_CODES = new Set([
  "partner_presence_ended",
  "partner_not_operationally_eligible",
  "not_authenticated",
  "session_expired",
]);

/** Background presence is Android's foreground location service; nothing else has one. */
export function backgroundPresenceSupported(): boolean {
  return Platform.OS === "android";
}

function notificationText(): { title: string; body: string } {
  const locale = useLocaleStore.getState().locale;
  const { t } = createTranslator(locale, catalogs[locale] ?? catalogs["en-IN"], catalogs["en-IN"]);
  return { title: t("presence.background.notificationTitle"), body: t("presence.background.notificationBody") };
}

/** The shared service's settings while Services is the only consumer. */
export function servicesLocationOptions(): Location.LocationTaskOptions {
  const text = notificationText();
  return {
    accuracy: Location.Accuracy.Balanced,
    timeInterval: SERVICES_READING_INTERVAL_MS,
    distanceInterval: 0,
    deferredUpdatesInterval: 0,
    foregroundService: {
      notificationTitle: text.title,
      notificationBody: text.body,
      notificationColor: BRAND_NOTIFICATION_COLOR,
      killServiceOnDestroy: false,
    },
  };
}

interface LastBeat {
  readonly at: number;
  readonly latitude?: number;
  readonly longitude?: number;
}

async function readLastBeat(): Promise<LastBeat | null> {
  const raw = await kvGet(LAST_BEAT_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<LastBeat>;
    return typeof parsed.at === "number" ? (parsed as LastBeat) : null;
  } catch {
    return null;
  }
}

async function writeLastBeat(beat: LastBeat | null): Promise<void> {
  await kvSet(LAST_BEAT_KEY, beat === null ? "" : JSON.stringify(beat));
}

function metersBetween(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = radians(b.latitude - a.latitude);
  const dLon = radians(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(radians(a.latitude)) * Math.cos(radians(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

/**
 * Whether a reading taken now should go out. Half a reading interval of slack, so a reading that
 * arrives a few seconds early does not push the next heartbeat out by a whole interval.
 */
export function beatIsDue(
  last: LastBeat | null,
  now: number,
  fix: { latitude: number; longitude: number } | null,
): boolean {
  if (last === null || now < last.at) return true;
  if (now - last.at >= SERVICES_REFRESH_MS - SERVICES_READING_INTERVAL_MS / 2) return true;
  if (fix === null || last.latitude === undefined || last.longitude === undefined) return false;
  return metersBetween({ latitude: last.latitude, longitude: last.longitude }, fix) >= SERVICES_MOVED_METERS;
}

/** The server's reason for ending the session, from `details.end_reason`, when it gave one. */
export function endReasonOf(error: unknown): string | null {
  if (!isApiRequestError(error)) return null;
  const details = error.details;
  if (typeof details !== "object" || details === null || !("end_reason" in details)) return null;
  const reason = (details as { end_reason?: unknown }).end_reason;
  return typeof reason === "string" && reason ? reason : null;
}

function sessionEnded(error: unknown): boolean {
  if (!isApiRequestError(error)) return false;
  return error.status === 401 || error.status === 403 || ENDED_CODES.has(error.code);
}

async function endBackgroundPresence(reason: string | null): Promise<void> {
  // Any ended session gets a reason, so the panel says "go online again" rather than nothing.
  clearStoredSession({ endReason: reason ?? "ENDED" });
  await writeLastBeat(null);
  await detachLocationConsumer("services");
}

export type BeatOutcome = "sent" | "skipped" | "ended" | "dropped";

/**
 * One batch of readings from the shared service. Sends at most one heartbeat; no queue and no
 * retry loop: a heartbeat that does not get through is tried again at the next reading.
 */
export async function sendServicesBeat(locations: readonly Location.LocationObject[]): Promise<BeatOutcome> {
  const sessionId = await readPersistedSession();
  if (sessionId === null) {
    // Offline already (another screen, another path): nothing to report for.
    await detachLocationConsumer("services");
    return "ended";
  }
  const reading = newestLocation(locations);
  const accuracy = reading?.coords.accuracy ?? null;
  const consent = await kvGet(CONSENT_KEY);
  const fix = reading !== null && measuredAccuracy(accuracy) && consent ? reading : null;
  const now = Date.now();
  const last = await readLastBeat();
  if (!beatIsDue(last, now, fix?.coords ?? null)) return "skipped";

  const body =
    fix !== null && consent
      ? {
          session_id: sessionId,
          latitude: fix.coords.latitude.toFixed(6),
          longitude: fix.coords.longitude.toFixed(6),
          accuracy_m: Math.ceil(fix.coords.accuracy ?? 0),
          consent_version: consent,
          captured_at: inServerTime(fix.timestamp, await clockOffset()),
        }
      : // No usable reading (indoors, location off): the session stays alive, the location does
        // not freshen. Django never counts a heartbeat without coordinates as a location.
        { session_id: sessionId };
  try {
    const session = await request(() => getApiClient().POST("/api/v1/partner/presence/heartbeat/", { body }));
    await saveClockOffset(session.server_now);
    await writeLastBeat(
      fix !== null
        ? { at: now, latitude: fix.coords.latitude, longitude: fix.coords.longitude }
        : { at: now, latitude: last?.latitude, longitude: last?.longitude },
    );
    return "sent";
  } catch (error) {
    if (sessionEnded(error)) {
      await endBackgroundPresence(endReasonOf(error));
      return "ended";
    }
    return "dropped"; // no signal, a server fault, a refused reading: the next reading tries again
  }
}

/**
 * Keep the online session reporting with the screen off. Call while the app is on screen: after
 * Go Online, and when the app returns to the front with a session the server confirmed.
 * `sent` is the location Go Online just sent, so the first background heartbeat is not a repeat.
 */
export async function startBackgroundPresence(input: {
  readonly consentVersion: string;
  readonly sent?: { readonly latitude: number; readonly longitude: number };
}): Promise<AttachResult | "unsupported"> {
  if (!backgroundPresenceSupported()) return "unsupported";
  await kvSet(CONSENT_KEY, input.consentVersion);
  if (input.sent) await writeLastBeat({ at: Date.now(), ...input.sent });
  return attachLocationConsumer("services");
}

/** Keep an already-started background presence running; starts nothing new without a consent. */
export async function resumeBackgroundPresence(): Promise<AttachResult | "unsupported" | "no_consent"> {
  if (!backgroundPresenceSupported()) return "unsupported";
  if (!(await kvGet(CONSENT_KEY))) return "no_consent";
  return attachLocationConsumer("services");
}

/** Stop reporting in the background (offline, or the server ended the session). Never throws. */
export async function stopBackgroundPresence(): Promise<void> {
  if (!backgroundPresenceSupported()) return;
  try {
    await writeLastBeat(null);
    await detachLocationConsumer("services");
  } catch {
    // The service stops at its next reading, which finds no session.
  }
}

registerLocationConsumer("services", {
  rank: 1,
  options: servicesLocationOptions,
  deliver: sendServicesBeat,
  async beforeSignOut() {
    const sessionId = await readPersistedSession();
    if (sessionId !== null) {
      try {
        await request(() =>
          getApiClient().POST("/api/v1/partner/presence/offline/", { body: { session_id: sessionId } }),
        );
      } catch {
        // No signal: the phone stops reporting, so the session ends within two hours, and its
        // location stops counting for instant jobs after 30 minutes.
      }
    }
    clearStoredSession();
    await writeLastBeat(null);
  },
  signedOut() {
    clearStoredSession();
    return writeLastBeat(null);
  },
});
