import type { BookingGroup } from "../queries";
import { bookingPhase, isPaidGroup } from "./booking-phase";

/**
 * The "Booking confirmed" popup (S8): when it shows, and the two flags behind it.
 *
 * - `vsolve.pay-started.{groupId}` (sessionStorage): this tab pressed Pay for this group. Without
 *   it an old paid booking, or one paid on another device, never celebrates.
 * - `vsolve.celebrated.paid.{groupId}` (localStorage): already shown on this device, so never twice.
 *
 * Storage can be off (private browsing). Then nothing is read or written, so it never shows: a
 * missed celebration is fine, a repeated one is not.
 */

function payStartedKey(groupId: string): string {
  return `vsolve.pay-started.${groupId}`;
}

function paidCelebratedKey(groupId: string): string {
  return `vsolve.celebrated.paid.${groupId}`;
}

/** Shows once: Pay was pressed here, the server now says paid, and it has not been shown before. */
export function shouldCelebratePaid({
  group,
  payStarted,
  celebrated,
}: {
  group: BookingGroup;
  payStarted: boolean;
  celebrated: boolean;
}): boolean {
  if (!payStarted || celebrated || !isPaidGroup(group)) return false;
  const kind = bookingPhase(group).kind;
  return kind === "booked" || kind === "live";
}

/** Called when the Customer presses Pay for this group. */
export function markPayStarted(groupId: string): void {
  try {
    window.sessionStorage.setItem(payStartedKey(groupId), "1");
  } catch {
    // Storage off: the popup does not show for this payment.
  }
}

export function readPayStarted(groupId: string): boolean {
  try {
    return window.sessionStorage.getItem(payStartedKey(groupId)) === "1";
  } catch {
    return false;
  }
}

export function readPaidCelebrated(groupId: string): boolean {
  try {
    return window.localStorage.getItem(paidCelebratedKey(groupId)) === "1";
  } catch {
    // Unknown, so treat it as shown.
    return true;
  }
}

/** Called when the popup opens: remember it, and drop the session flag it answered. */
export function markPaidCelebrated(groupId: string): void {
  // Drop the session flag first, on its own: if the lasting write below fails (Safari private
  // mode), the popup must still not open again on this tab.
  try {
    window.sessionStorage.removeItem(payStartedKey(groupId));
  } catch {
    // Storage off: readPayStarted already says "not started".
  }
  try {
    window.localStorage.setItem(paidCelebratedKey(groupId), "1");
  } catch {
    // The flag above is gone, so this tab will not show it again.
  }
}
