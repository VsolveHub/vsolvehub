// Book for later (Taxi brief §5.2, D6). The limits come from `availability.book_ahead`; the
// server checks them again when it prices the trip.
import type { Schemas } from "@vsolve/api-client";

export type BookAhead = Schemas["BookAhead"];

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/** The first pickup time on offer: the lead time from now, rounded up to a step. */
function earliest(now: Date, limits: BookAhead): number {
  const step = limits.step_minutes * MINUTE_MS;
  return Math.ceil((now.getTime() + limits.min_minutes * MINUTE_MS) / step) * step;
}

function latest(now: Date, limits: BookAhead): number {
  return now.getTime() + limits.max_days * DAY_MS;
}

/** The pickup times that can be booked on `day`, in order. */
export function bookableTimes(day: Date, now: Date, limits: BookAhead): Date[] {
  const step = limits.step_minutes * MINUTE_MS;
  const dayStart = startOfDay(day);
  const nextDay = new Date(dayStart.getFullYear(), dayStart.getMonth(), dayStart.getDate() + 1).getTime();
  const first = Math.max(earliest(now, limits), Math.ceil(dayStart.getTime() / step) * step);
  const times: Date[] = [];
  for (let time = first; time < nextDay && time <= latest(now, limits); time += step) {
    times.push(new Date(time));
  }
  return times;
}

/** The days with at least one time to book, today first. */
export function bookableDays(now: Date, limits: BookAhead): Date[] {
  const today = startOfDay(now);
  return Array.from({ length: limits.max_days + 1 }, (_, i) =>
    new Date(today.getFullYear(), today.getMonth(), today.getDate() + i),
  ).filter((day) => bookableTimes(day, now, limits).length > 0);
}

/** "Today", "Tomorrow", else "Sat 28". */
export function dayLabel(day: Date, now: Date): string {
  const apart = Math.round((startOfDay(day).getTime() - startOfDay(now).getTime()) / DAY_MS);
  if (apart === 0) return "Today";
  if (apart === 1) return "Tomorrow";
  return `${WEEKDAYS[day.getDay()]} ${day.getDate()}`;
}

/** The day card's top line in the preview: "Today", else "Sat". */
export function weekdayLabel(day: Date, now: Date): string {
  return startOfDay(day).getTime() === startOfDay(now).getTime() ? "Today" : (WEEKDAYS[day.getDay()] ?? "");
}

/**
 * The time to show on a newly chosen day: the same clock time as before when that day offers it,
 * else the day's first time, as the preview's day cards do.
 */
export function timeOnDay(day: Date, previous: Date | null, now: Date, limits: BookAhead): Date | null {
  const times = bookableTimes(day, now, limits);
  const same = previous
    ? times.find((t) => t.getHours() === previous.getHours() && t.getMinutes() === previous.getMinutes())
    : undefined;
  return same ?? times[0] ?? null;
}

function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** "Available every 15 minutes, from 1 hour to 7 days ahead.", from the server's limits. */
export function aheadText(limits: BookAhead): string {
  const lead =
    limits.min_minutes % 60 === 0
      ? count(limits.min_minutes / 60, "hour", "hours")
      : count(limits.min_minutes, "minute", "minutes");
  return `Available every ${count(limits.step_minutes, "minute", "minutes")}, from ${lead} to ${count(
    limits.max_days,
    "day",
    "days",
  )} ahead.`;
}

/** "5:45 AM". */
export function timeLabel(time: Date): string {
  const hours = time.getHours();
  const minutes = String(time.getMinutes()).padStart(2, "0");
  return `${hours % 12 || 12}:${minutes} ${hours < 12 ? "AM" : "PM"}`;
}

/** "Sun 29 · 5:45 AM". */
export function whenLabel(time: Date): string {
  return `${WEEKDAYS[time.getDay()]} ${time.getDate()} · ${timeLabel(time)}`;
}

/**
 * When a trip was booked, began or ended, as the V3 preview writes it: "11 Nov, 3:30 PM". A trip
 * from another year also gets its year ("20 Dec 2025, 3:30 PM"), so an old trip is never mistaken
 * for this year's.
 */
export function tripTime(time: Date, now: Date): string {
  const year = time.getFullYear() === now.getFullYear() ? "" : ` ${time.getFullYear()}`;
  return `${time.getDate()} ${MONTHS[time.getMonth()]}${year}, ${timeLabel(time)}`;
}
