// Ported from frontend/apps/partner/features/presence/model/location-refresh.ts
import { getCurrentPosition } from "@vsolve/mobile-core";
import { measuredAccuracy } from "@vsolve/query/partner-preferences";

import { clockOffset, inServerTime } from "@/features/location/clock";

/**
 * The location a heartbeat carries, shared by the presence panel and the app-wide keep-alive.
 *
 * Instant jobs need a fresh, accurate position (Django refuses one older than 30 minutes or less
 * accurate than 500 m). The panel used to be the only thing that sent one, so a partner who went
 * online and then worked elsewhere in the app kept a live session whose position quietly went
 * stale, and stopped qualifying for instant jobs without being told why.
 *
 * Foreground only, and never a prompt: these run on a timer while the app is open, not on a tap.
 * A fix is sent only whole and inside the accuracy limit; otherwise the beat carries none. A
 * cached fix (up to two minutes old) carries the time it was taken, in server time, so Django
 * never counts it as newer than it is.
 */

export type LocationRefresh =
  | {
      latitude: string;
      longitude: string;
      accuracy_m: number;
      consent_version: string;
      captured_at?: string;
    }
  | Record<string, never>;

let rememberedConsent: string | null = null;

/** The location consent the presence panel last read from the partner's application. */
export function rememberLocationConsent(version: string | null): void {
  rememberedConsent = version;
}

/** Fields to spread into a heartbeat: a whole, accurate fix, or nothing at all. */
export async function locationRefresh(
  consentVersion: string | null = rememberedConsent,
): Promise<LocationRefresh> {
  if (consentVersion === null) return {};
  const position = await getCurrentPosition({ prompt: false, maxAgeMs: 120_000 }).catch(() => null);
  const accuracy = position?.coords.accuracy ?? null;
  if (position === null || !measuredAccuracy(accuracy)) return {};
  const capturedAt = await capturedAtOf(position.timestamp);
  return {
    latitude: position.coords.latitude.toFixed(6),
    longitude: position.coords.longitude.toFixed(6),
    accuracy_m: Math.ceil(accuracy),
    consent_version: consentVersion,
    ...(capturedAt === null ? {} : { captured_at: capturedAt }),
  };
}

/** A reading's capture time in server time, or null when the reading has none. */
export async function capturedAtOf(phoneMs: number | undefined): Promise<string | null> {
  if (typeof phoneMs !== "number" || !Number.isFinite(phoneMs)) return null;
  try {
    return inServerTime(phoneMs, await clockOffset());
  } catch {
    return null;
  }
}
