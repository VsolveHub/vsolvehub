import AsyncStorage from "@react-native-async-storage/async-storage";

import { firstProblem, type JobAlertCheck } from "./checks";

/**
 * When Home asks for "Display over other apps" by itself (1.5.3: the floating offer card).
 *
 * No app can switch this setting on: Android lets only the person do it, on a settings page. So
 * the app asks, once a day at most, while it is the one thing left to fix (a broken setting that
 * matters more gets its own warning first, one thing at a time), and stops as soon as it is on.
 */
export const OVERLAY_ASKED_KEY = "vsolve.partner.jobAlerts.overlayAskedOn";

/** The phone's own calendar day, as "2026-12-29". */
export function localDay(now: Date): string {
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

/** Whether "Display over other apps" is what Home warns about now. */
export function overlayIsFirstProblem(checks: readonly JobAlertCheck[] | null): boolean {
  return checks !== null && firstProblem(checks)?.id === "overlay";
}

let claimedThisLaunch = false;

/**
 * True when Home may open the sheet now: at most once a launch (the work and the rides Home can
 * both be mounted) and once a calendar day. Claiming it counts as asking, whatever the answer.
 */
export async function claimOverlayAsk(today: string): Promise<boolean> {
  if (claimedThisLaunch) return false;
  claimedThisLaunch = true;
  let askedOn: string | null = null;
  try {
    askedOn = await AsyncStorage.getItem(OVERLAY_ASKED_KEY);
  } catch {
    // Unreadable: ask, as on a first launch.
  }
  if (askedOn === today) return false;
  try {
    await AsyncStorage.setItem(OVERLAY_ASKED_KEY, today);
  } catch {
    // Storage refused: at worst the sheet asks again on the next launch.
  }
  return true;
}
