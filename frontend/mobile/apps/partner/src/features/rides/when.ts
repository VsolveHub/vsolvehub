// Times on the captain screens, as the preview writes them: "10:30 PM", "today, 10:30 PM",
// "3 Jan, 10:30 PM", "Sun 5:45 AM", and how long the captain has been on duty.
import type { Locale } from "@vsolve/mobile-ui";

type Translate = (key: string, params?: Record<string, string | number>) => string;

/** "5:45 AM", the same in every language (the time as the phone's clock shows it). */
export function clockTime(at: Date): string {
  const hours = at.getHours();
  return `${hours % 12 || 12}:${String(at.getMinutes()).padStart(2, "0")} ${hours < 12 ? "AM" : "PM"}`;
}

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

function dayMonth(at: Date, locale: Locale): string {
  try {
    return at.toLocaleDateString(locale, { day: "numeric", month: "short" });
  } catch {
    return at.toDateString();
  }
}

/** "today, 10:30 PM", "tomorrow, 6:00 AM" or "3 Jan, 10:30 PM", measured from the server's now. */
export function whenText(iso: string, now: Date, t: Translate, locale: Locale): string {
  const at = new Date(iso);
  const time = clockTime(at);
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  if (sameDay(at, now)) return t("rides.when.today", { time });
  if (sameDay(at, tomorrow)) return t("rides.when.tomorrow", { time });
  return t("rides.when.date", { date: dayMonth(at, locale), time });
}

/** "31 Dec" for a calendar day from the server ("2026-12-31"). */
export function dayText(day: string, locale: Locale): string {
  return dayMonth(new Date(`${day}T00:00:00`), locale);
}

/** Whether a calendar day from the server is the day before now, in India, where fee days are counted. */
export function isYesterday(day: string, now: Date): boolean {
  const indiaYesterday = new Date(now.getTime() + (5.5 - 24) * 3_600_000);
  return indiaYesterday.toISOString().slice(0, 10) === day;
}

/** "Sun 5:45 AM", for a ride booked for later. */
export function weekdayTime(iso: string, locale: Locale): string {
  const at = new Date(iso);
  let day: string;
  try {
    day = at.toLocaleDateString(locale, { weekday: "short" });
  } catch {
    day = "";
  }
  return `${day} ${clockTime(at)}`.trim();
}

/** Whole minutes on duty, or null when the start is unknown or in the future. */
export function minutesOnDuty(startedAt: string | null | undefined, now: number): number | null {
  if (!startedAt) return null;
  const started = Date.parse(startedAt);
  if (Number.isNaN(started) || now < started) return null;
  return Math.floor((now - started) / 60000);
}

/** "Just started", "45 m" or "2 h 14 m". */
export function dutyLength(minutes: number, t: Translate): string {
  if (minutes < 1) return t("rides.home.justStarted");
  if (minutes < 60) return t("rides.home.dutyMinutes", { minutes });
  return t("rides.home.dutyHours", { hours: Math.floor(minutes / 60), minutes: minutes % 60 });
}
