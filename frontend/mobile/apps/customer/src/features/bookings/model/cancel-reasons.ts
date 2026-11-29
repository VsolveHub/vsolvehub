import type { CancelReason } from "../queries";

/** The reasons offered when cancelling a booking, in the order shown (codes from contract 1.120.0). */
export const CANCEL_REASONS: readonly { code: CancelReason; label: string }[] = [
  { code: "WAIT_OR_SCHEDULE", label: "Wait time is too long / Schedule conflict" },
  { code: "BOOKED_BY_MISTAKE", label: "Booked by mistake" },
  { code: "FOUND_ALTERNATIVE", label: "Found an alternative service provider" },
  { code: "PRICE", label: "Pricing or budget concerns" },
  { code: "CHANGE_DETAILS", label: "Need to change service details or address" },
  { code: "OTHER", label: "Other reason" },
];

/** The server keeps at most this much feedback. */
export const CANCEL_FEEDBACK_MAX = 500;
