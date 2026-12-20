import { measuredAccuracy } from "@vsolve/query/partner-preferences";

/**
 * The location a heartbeat carries, shared by the presence panel and the app-wide keep-alive.
 *
 * Instant jobs need a fresh, accurate position (Django refuses one older than 30 minutes or less
 * accurate than 500 m). The panel used to be the only thing that sent one, so a partner who went
 * online and then worked elsewhere in the app kept a live session whose position quietly went
 * stale, and stopped qualifying for instant jobs without being told why.
 *
 * Never a prompt: these run on a timer, not on a tap. The browser is asked only when it already
 * says location is granted, and a fix is sent only whole and inside the accuracy limit.
 */

const LOCATION_OPTIONS: PositionOptions = {
  enableHighAccuracy: true,
  maximumAge: 30_000,
  timeout: 15_000,
};

export type LocationRefresh =
  | {
      latitude: string;
      longitude: string;
      accuracy_m: number;
      consent_version: string;
    }
  | Record<string, never>;

let rememberedConsent: string | null = null;

/** The location consent the presence panel last read from the partner's application. */
export function rememberLocationConsent(version: string | null): void {
  rememberedConsent = version;
}

async function locationGranted(): Promise<boolean> {
  if (typeof navigator === "undefined" || !navigator.geolocation) return false;
  if (!navigator.permissions?.query) return false;
  try {
    const status = await navigator.permissions.query({ name: "geolocation" });
    return status.state === "granted";
  } catch {
    return false;
  }
}

function currentPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, LOCATION_OPTIONS);
  });
}

/** Fields to spread into a heartbeat: a whole, accurate fix, or nothing at all. */
export async function locationRefresh(
  consentVersion: string | null = rememberedConsent,
): Promise<LocationRefresh> {
  if (consentVersion === null || !(await locationGranted())) return {};
  const position = await currentPosition().catch(() => null);
  if (position === null || !measuredAccuracy(position.coords.accuracy)) return {};
  return {
    latitude: position.coords.latitude.toFixed(6),
    longitude: position.coords.longitude.toFixed(6),
    accuracy_m: Math.ceil(position.coords.accuracy),
    consent_version: consentVersion,
  };
}
