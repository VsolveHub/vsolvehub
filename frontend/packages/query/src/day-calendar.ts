/**
 * Month calendars over plain `YYYY-MM-DD` days, for the partner's vehicle calendar and the
 * customer's rental dates. A day here is a day in India; no clock or time zone can shift it.
 */

export type IsoDay = string;
/** `YYYY-MM`. */
export type IsoMonth = string;

const utc = (iso: IsoDay) => new Date(`${iso}T00:00:00Z`);

export function addDays(day: IsoDay, count: number): IsoDay {
  const date = utc(day);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}

export const monthOf = (day: IsoDay): IsoMonth => day.slice(0, 7);

export function addMonths(month: IsoMonth, count: number): IsoMonth {
  const date = utc(`${month}-01`);
  date.setUTCMonth(date.getUTCMonth() + count);
  return date.toISOString().slice(0, 7);
}

/** The month as whole weeks, Sunday first, with null before its first day and after its last. */
export function monthCells(month: IsoMonth): (IsoDay | null)[] {
  const first = `${month}-01`;
  const cells: (IsoDay | null)[] = Array.from({ length: utc(first).getUTCDay() }, () => null);
  for (let day = first; monthOf(day) === month; day = addDays(day, 1)) cells.push(day);
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

const inLocale = (day: IsoDay, locale: string, parts: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(locale, { ...parts, timeZone: "UTC" }).format(utc(day));

/** "January 2027" */
export const monthTitle = (month: IsoMonth, locale = "en-IN"): string =>
  inLocale(`${month}-01`, locale, { month: "long", year: "numeric" });

/** "14 Jan" */
export const shortDay = (day: IsoDay, locale = "en-IN"): string =>
  inLocale(day, locale, { day: "numeric", month: "short" });

export const dayNumber = (day: IsoDay): number => Number(day.slice(8));

/** Monday 0 to Sunday 6, as the server counts. */
export const weekdayOf = (day: IsoDay): number => (utc(day).getUTCDay() + 6) % 7;

/** Every half hour of a day, "00:00" to "23:30": the times the server takes. */
export const HALF_HOURS: readonly string[] = Array.from({ length: 48 }, (_, index) => {
  const hour = String(Math.floor(index / 2)).padStart(2, "0");
  return `${hour}:${index % 2 ? "30" : "00"}`;
});

/** "14:30" -> "2:30 PM" */
export function clockLabel(time: string): string {
  const [hour = 0, minute = 0] = time.split(":").map(Number);
  return `${hour % 12 || 12}:${String(minute).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`;
}
