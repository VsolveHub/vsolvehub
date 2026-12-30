// How the car owner's screens read what the server sends. Times are India's on any phone.
import type { Schemas } from "@vsolve/api-client";

export type Person = Schemas["SharedPerson"];
export type Stop = Schemas["SharedStop"];

// Days and times ------------------------------------------------------------------------------
// Every trip starts and ends in India, so its times are India's on any phone.

const IST_MS = 330 * 60_000;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

type When = string | number | Date;

/** The moment, shifted so its UTC parts read as India's clock. */
const inIndia = (at: When) => new Date(new Date(at).getTime() + IST_MS);

/** "2027-01-14", India's day at this moment. */
export const dayOf = (at: When): string => inIndia(at).toISOString().slice(0, 10);

/** The moment India's clock shows `minutes` past midnight on a day. */
export const atMinutes = (day: string, minutes: number): Date =>
  new Date(new Date(`${day}T00:00:00Z`).getTime() - IST_MS + minutes * 60_000);

export const minutesOf = (at: When): number => {
  const local = inIndia(at);
  return local.getUTCHours() * 60 + local.getUTCMinutes();
};

/** "6:30 AM" */
export function clock(at: When): string {
  const minutes = minutesOf(at);
  const hour = Math.floor(minutes / 60);
  return `${hour % 12 || 12}:${String(minutes % 60).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`;
}

const utcDay = (day: string) => new Date(`${day}T00:00:00Z`);

/** "14 Jan", with the year when it is not this one. */
export function dayText(day: string, today: string = dayOf(Date.now())): string {
  const date = utcDay(day);
  const year = day.slice(0, 4) === today.slice(0, 4) ? "" : ` ${day.slice(0, 4)}`;
  return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}${year}`;
}

export const weekday = (day: string): string => WEEKDAYS[utcDay(day).getUTCDay()] ?? "";

/** "Thu, 14 Jan" */
export const longDay = (day: string): string => `${weekday(day)}, ${dayText(day)}`;

/** "Thu, 14 Jan · 6:30 AM" */
export const moment = (at: When): string => `${longDay(dayOf(at))} · ${clock(at)}`;

/** "4 h 30 min" */
export function hoursText(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [hours ? `${hours} h` : "", rest ? `${rest} min` : ""].filter(Boolean).join(" ");
}

/** "6 min", or "1 h 20 min" for a longer one. Never "0 min". */
export const awayText = (seconds: number): string => hoursText(Math.max(60, seconds));

/** "04:59", counting down. */
export function countdownText(ms: number): string {
  const left = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(left / 3600);
  const text = [Math.floor((left % 3600) / 60), left % 60].map((n) => String(n).padStart(2, "0")).join(":");
  return hours ? `${hours}:${text}` : text;
}

// Counts --------------------------------------------------------------------------------------

export const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
export const seatsText = (n: number): string => count(n, "seat");

/** "2.1 km from you" */
export const awayFromYou = (metres: number): string =>
  metres < 950 ? `${Math.max(50, Math.round(metres / 50) * 50)} m from you` : `${(metres / 1000).toFixed(1)} km from you`;

/** "2 adults · 1 child" */
export function groupText(people: readonly { is_child: boolean }[]): string {
  const children = people.filter((person) => person.is_child).length;
  const adults = people.length - children;
  return [count(adults, "adult"), ...(children ? [count(children, "child", "children")] : [])].join(" · ");
}

/** Operations paused this owner, or Shared rides is closed: nothing new can be posted. */
export const postingClosed = (home: { is_suspended: boolean; open: boolean } | undefined): boolean =>
  home !== undefined && (home.is_suspended || !home.open);

export const routeTitle = (from: string, to: string): string => `${from} → ${to}`;

/** Days from first to last, both included. */
export function daysBetween(first: string, last: string): string[] {
  const days: string[] = [];
  for (let at = utcDay(first).getTime(); at <= utcDay(last).getTime(); at += 86_400_000) {
    days.push(new Date(at).toISOString().slice(0, 10));
  }
  return days;
}

/** "TS09EF3401" as it is on the plate: "TS 09 EF 3401". Anything else is shown as it was sent. */
export function plateText(plate: string): string {
  const letters = plate.replace(/[\s-]/g, "").toUpperCase();
  const parts = /^([A-Z]{2})(\d{1,2})([A-Z]{0,3})(\d{1,4})$/.exec(letters) ?? /^(\d{2})(BH)(\d{4})([A-Z]{1,2})$/.exec(letters);
  return parts ? parts.slice(1).filter(Boolean).join(" ") : plate;
}

/** "18 Jan 2027", for a date that must say its year. */
export const fullDate = (day: string): string => dayText(day, "");

/** Whole days from today to `day`, both as India's "2027-01-14". */
export const daysUntil = (day: string, today: string = dayOf(Date.now())): number =>
  Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);

const PAPER: Record<string, string> = { VEHICLE_INSURANCE: "owner.v3.paperInsurance", DRIVING_LICENCE: "owner.v3.paperLicence" };

/** The paper that runs out first, within 30 days: its kind, its last day and its name's key. */
export function expiring(
  papers: readonly { kind: string; expires_on: string | null }[],
): { kind: string; on: string; days: number; label: string } | null {
  const due = papers
    .flatMap(({ kind, expires_on }) => (expires_on ? [{ kind, on: expires_on, days: daysUntil(expires_on), label: PAPER[kind] ?? "owner.v3.paperOther" }] : []))
    .filter(({ days }) => days <= 30)
    .sort((a, b) => a.days - b.days);
  return due[0] ?? null;
}
