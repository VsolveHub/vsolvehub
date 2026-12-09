/**
 * Crew-day wording that the Customer and Partner apps, web and native, all share.
 *
 * Pure functions over what the server publishes, with no screen and no clock in
 * them: which day is "today" is decided by the backend in India time
 * (`day_state`), never by the device.
 */

/**
 * Where a crew day sits against today, as the server decided it in India time.
 *
 * Never worked out from the device clock: a phone set to the wrong day, or in
 * another time zone, would otherwise offer "They came" for a day that has not
 * started. Null on a record older than the field.
 */
export type DayState = "upcoming" | "today" | "past";

/** Narrows a wire value (which may be blank on an older record) to a day state. */
export function toDayState(value: string | null | undefined): DayState | null {
  return value === "upcoming" || value === "today" || value === "past" ? value : null;
}

/**
 * The small heading above the live day card.
 *
 * "Today" is only ever said on the day itself. A later day reads "Next", and a
 * day that has passed without being settled reads "Open" — it still needs an
 * answer, but it is not today. With no state (an older record) the day's own
 * label is used rather than a word this screen would have to guess.
 */
export function liveDayHeading(
  dayState: DayState | null,
  dateLabel: string | null,
  fallbackLabel: string,
): string {
  const date = dateLabel ?? fallbackLabel;
  if (dayState === "today") return `Today · ${date}`;
  if (dayState === "upcoming") return `Next · ${date}`;
  if (dayState === "past") return `Open · ${date}`;
  return date;
}

/**
 * Only the days the customer booked.
 *
 * Overtime and add-ons are folded into the day they were worked on, so they are
 * never a day of their own. A stage the server has cancelled — an extra that an
 * older version of the app turned into a "day" — is not a day anyone is coming
 * for, and a chip for it would read as one more day to pay for.
 */
export function realDays<T extends { status: string }>(days: readonly T[]): readonly T[] {
  return days.filter((day) => day.status !== "CANCELLED");
}

/** What the card says on a day that has not started, instead of arrival buttons. */
export function crewComesLine(dateLabel: string | null): string {
  return dateLabel === null ? "Your crew comes on the day you booked." : `Your crew comes on ${dateLabel}`;
}

/**
 * Extra hours on a crew day.
 *
 * Three quick answers cover almost every evening; anything longer is a stepper. The ceiling is the
 * server's own (`ShiftExtraRequest.hours`, `max_value=12`) — a stepper that offered 13 would only
 * offer a refusal, so the limit is stated once here and both apps read it.
 */
export const EXTRA_HOURS_QUICK: readonly number[] = [0, 1, 2, 3];
export const EXTRA_HOURS_MAX = 12;

/** The first value the "More" stepper offers — one past the quick answers. */
export const EXTRA_HOURS_MORE_FROM = 4;

/** Whole hours inside what the server accepts; anything else (NaN, negative, huge) is pulled in. */
export function clampExtraHours(hours: number): number {
  if (!Number.isFinite(hours)) return 0;
  return Math.min(EXTRA_HOURS_MAX, Math.max(0, Math.trunc(hours)));
}

/** Which chip is lit: a quick answer, or "more" once the hours go past the quick ones. */
export function extraHoursChoice(hours: number, moreOpen: boolean): "0" | "1" | "2" | "3" | "more" {
  const clamped = clampExtraHours(hours);
  if (moreOpen || clamped >= EXTRA_HOURS_MORE_FROM) return "more";
  return String(clamped) as "0" | "1" | "2" | "3";
}

/**
 * A crew member's mobile number, as typed.
 *
 * The screen shows a fixed "+91" and takes only the ten digits after it, so a lead cannot type a
 * wrong country code or a stray space. These are the rules the server holds (`^\+91[6-9]\d{9}$`),
 * kept here once so the web and native forms refuse the same numbers for the same reason.
 */
export const CREW_PHONE_DIGITS = 10;

/**
 * Reduces whatever was typed or pasted to at most ten digits.
 *
 * A pasted "+91 98765 43210", "91 98765 43210" or "098765 43210" arrives as the ten digits it
 * means rather than as a number that fails for a prefix the screen already shows.
 */
export function crewPhoneDigits(raw: string): string {
  let digits = raw.replace(/\D/g, "");
  if (digits.length > CREW_PHONE_DIGITS && digits.startsWith("91")) digits = digits.slice(2);
  if (digits.length > CREW_PHONE_DIGITS && digits.startsWith("0")) digits = digits.slice(1);
  return digits.slice(0, CREW_PHONE_DIGITS);
}

export type CrewPhoneProblem = "empty" | "too_short" | "bad_start";

/** What is wrong with the digits typed so far, or null once they are a valid Indian mobile. */
export function crewPhoneProblem(digits: string): CrewPhoneProblem | null {
  if (digits === "") return "empty";
  if (!/^[6-9]/.test(digits)) return "bad_start";
  if (digits.length < CREW_PHONE_DIGITS) return "too_short";
  return null;
}

/** The number the server takes: `+91` and the ten digits. Only call with a valid number. */
export function crewPhoneE164(digits: string): string {
  return `+91${digits}`;
}

/* ---------------------------------------------------------------------------
   "My day rates"
   --------------------------------------------------------------------------- */

export interface DayRateGroup<T> {
  readonly trade: string;
  readonly rows: readonly T[];
}

/**
 * The lead's day rates, one group per trade, in the order the server sent them.
 *
 * The list is already sorted by the server; this only draws the headings, so a lead who works two
 * trades across three areas reads two short groups instead of six near-identical rows.
 */
export function groupDayRates<T extends { readonly trade_name: string }>(
  rows: readonly T[],
): readonly DayRateGroup<T>[] {
  const groups: { trade: string; rows: T[] }[] = [];
  for (const row of rows) {
    const existing = groups.find((group) => group.trade === row.trade_name);
    if (existing) existing.rows.push(row);
    else groups.push({ trade: row.trade_name, rows: [row] });
  }
  return groups;
}
