// Ported from frontend/apps/customer/features/visit/dispute-report.ts
/**
 * "Something is not right": what the customer can tap, and how it becomes the one
 * `dispute_reason` string the server takes.
 *
 * The server caps `dispute_reason` at 240 characters (`fulfilment/serializers.py`), so the note
 * is limited to whatever room the picked problems leave, and the text is cut to fit as a last
 * guard rather than letting the server refuse the report.
 */

export const DISPUTE_REASON_MAX = 240;

export const DISPUTE_PROBLEMS = [
  "Not finished",
  "Not working",
  "Damage at home",
  "Poor quality",
  "Asked for extra cash",
  "Something else",
] as const;

export type DisputeProblem = (typeof DISPUTE_PROBLEMS)[number];

const NOTE_SEPARATOR = " — ";

function problemsText(problems: readonly DisputeProblem[]): string {
  // In the list's order, whatever order they were tapped in.
  return DISPUTE_PROBLEMS.filter((problem) => problems.includes(problem)).join(", ");
}

/** How many characters the optional note may have with these problems picked. */
export function noteRoom(problems: readonly DisputeProblem[]): number {
  return Math.max(0, DISPUTE_REASON_MAX - problemsText(problems).length - NOTE_SEPARATOR.length);
}

/**
 * At most `max` characters as the server counts them (whole code points, not UTF-16 halves), and
 * never ending in half an emoji: a lone surrogate cannot be saved and would fail the report.
 */
export function clipText(text: string, max: number): string {
  const chars = Array.from(text);
  const clipped = chars.length > max ? chars.slice(0, max).join("") : text;
  return clipped.replace(/[\uD800-\uDBFF]$/, "");
}

/** The picked problems joined with ", ", then " — " and the note when there is one. */
export function disputeReason(problems: readonly DisputeProblem[], note: string): string {
  const head = problemsText(problems);
  const trimmed = note.trim();
  const text = trimmed ? `${head}${NOTE_SEPARATOR}${trimmed}` : head;
  return clipText(text, DISPUTE_REASON_MAX);
}
