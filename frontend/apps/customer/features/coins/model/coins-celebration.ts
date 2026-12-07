import type { Visit } from "@/features/visit/queries";

/**
 * "Coins earned" (S9b): when it shows, and the polling that waits for the coins after a confirm
 * (S9a). Stored like the paid popup (`bookings/model/celebrations.ts`): one flag per visit.
 */

/** Re-read the visit this often while the thanks sheet waits for its coins... */
export const COINS_POLL_INTERVAL_MS = 3_000;
/** ...and give up after this long: the owner may have no earn rule switched on. */
export const COINS_POLL_LIMIT_MS = 45_000;

const CELEBRATE_WITHIN_MS = 14 * 24 * 60 * 60 * 1000;

/** True when the visit carries coins worth celebrating: earned and not cancelled. */
export function hasCelebratableCoins(visit: Visit | undefined): boolean {
  const status = visit?.coins_reward?.status;
  return status === "WAITING" || status === "READY";
}

/**
 * The next delay for the thanks sheet's visit read, or false to stop: once coins are known
 * (`coins_reward` set, whatever its status) or the time is up.
 */
export function coinsPollDelay(visit: Visit | undefined, startedAt: number, now: number): number | false {
  if (visit?.coins_reward != null) return false;
  if (now - startedAt >= COINS_POLL_LIMIT_MS) return false;
  return COINS_POLL_INTERVAL_MS;
}

/**
 * Show "Coins earned" on opening a page: the visit is done, its coins are waiting or ready, the
 * customer's answer (or the auto-confirm) is under 14 days old by the server's clock, and this
 * device has not shown it for this visit.
 */
export function shouldCelebrateCoins({ visit, celebrated }: { visit: Visit; celebrated: boolean }): boolean {
  if (celebrated || visit.status !== "COMPLETED" || !hasCelebratableCoins(visit)) return false;
  const respondedAt = visit.completion?.response?.responded_at;
  if (!respondedAt) return false;
  const age = Date.parse(visit.server_now) - Date.parse(respondedAt);
  return Number.isFinite(age) && age <= CELEBRATE_WITHIN_MS;
}

/** What the coins are worth at checkout, from the server's burn policy; null when unknown. */
export function coinsWorthPaise(coins: number, coinValuePaise: number | undefined): number | null {
  return coinValuePaise === undefined ? null : coins * coinValuePaise;
}

function celebratedKey(bookingId: string): string {
  return `vsolve.celebrated.coins.${bookingId}`;
}

/** Shown in this tab: holds even when the lasting write fails (Safari private mode). */
const shownInThisTab = new Set<string>();

export function readCoinsCelebrated(bookingId: string): boolean {
  if (shownInThisTab.has(bookingId)) return true;
  try {
    return window.localStorage.getItem(celebratedKey(bookingId)) === "1";
  } catch {
    // Unknown, so treat it as shown.
    return true;
  }
}

export function markCoinsCelebrated(bookingId: string): void {
  shownInThisTab.add(bookingId);
  try {
    window.localStorage.setItem(celebratedKey(bookingId), "1");
  } catch {
    // This tab still remembers it above.
  }
}
