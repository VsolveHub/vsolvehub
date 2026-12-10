/**
 * Customer account deletion, in the words the website and the app both use.
 *
 * The date is always Django's `scheduled_for`. It is the earliest the account can go: money owed
 * either way, open work or an Operations hold can push it later, so every sentence says "on or
 * after".
 */

/** "18 Dec 2026", in India's time zone. */
export function deletionDate(value: string): string {
  return new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" }).format(
    new Date(value),
  );
}

/** Shown once the request is filed, just before sign-out. */
export function accountClosedMessage(scheduledFor: string): string {
  return `We will delete it on or after ${deletionDate(scheduledFor)}. Unsettled money can delay this. Changed your mind? Sign in again before then and your account stays.`;
}

/** Beside the disabled button while a deletion is still open. */
export function pendingDeletionMessage(request: {
  status: string;
  scheduled_for?: string | null;
}): string {
  if (request.status === "RECEIVED" && request.scheduled_for) {
    return `Your account will be deleted on or after ${deletionDate(request.scheduled_for)}.`;
  }
  return "Your deletion is on hold until something is settled. Contact support if you need help.";
}

export const DELETION_CANCELLED_MESSAGE = "This request was cancelled. Your account was kept.";

export const DELETION_BEFORE_CONFIRM_MESSAGE =
  "Bookings and projects that are still open must be finished or cancelled first. Wallet money left over is settled before deletion.";

/** For the `account_deletion_open_work` refusal. */
export const DELETION_OPEN_WORK_MESSAGE =
  "You have bookings or projects that are still open. Finish or cancel them first, then delete your account. If you cannot cancel one, contact support.";
