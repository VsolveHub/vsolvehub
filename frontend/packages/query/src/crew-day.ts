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
