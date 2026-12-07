// Ported from frontend/apps/customer/features/bookings/model/celebrations.ts
import { kvGet, kvSet, sessionGet, sessionRemove, sessionSet } from "@vsolve/mobile-core/storage";

import type { BookingGroup } from "../queries";
import { bookingPhase, isPaidGroup } from "./booking-phase";

/**
 * The "Booking confirmed" popup (S8): when it shows, and the two flags behind it.
 *
 * - `vsolve.pay-started.{groupId}` (session, gone when the app closes): this app pressed Pay for
 *   this group. Without it an old paid booking, or one paid on another device, never celebrates.
 * - `vsolve.celebrated.paid.{groupId}` (kv, kept on the phone): already shown, so never twice.
 *
 * If storage fails it counts as "shown": a missed celebration is fine, a repeated one is not.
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
  sessionSet(payStartedKey(groupId), "1");
}

export function readPayStarted(groupId: string): boolean {
  return sessionGet(payStartedKey(groupId)) === "1";
}

export async function readPaidCelebrated(groupId: string): Promise<boolean> {
  try {
    return (await kvGet(paidCelebratedKey(groupId))) === "1";
  } catch {
    // Unknown, so treat it as shown.
    return true;
  }
}

/** Called when the popup opens: remember it, and drop the session flag it answered. */
export async function markPaidCelebrated(groupId: string): Promise<void> {
  sessionRemove(payStartedKey(groupId));
  try {
    await kvSet(paidCelebratedKey(groupId), "1");
  } catch {
    // The session flag is already gone, so it cannot show again in this app session.
  }
}
