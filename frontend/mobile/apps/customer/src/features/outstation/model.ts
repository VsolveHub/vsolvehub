// Outstation: the words, dates and places the shared-trip and private-trip screens share. No calls
// to the server and no React here, so every rule can be tested on its own.
import type { Schemas } from "@vsolve/api-client";

import { placeParts } from "../rides/place-parts";

export type SharedHome = Schemas["SharedHome"];
export type SharedRideMatch = Schemas["SharedRideMatch"];
export type SharedRideView = Schemas["SharedRideView"];
export type SharedBooking = Schemas["SharedBooking"];
export type SharedBookingRow = Schemas["SharedBookingRow"];
export type SharedStop = Schemas["SharedStop"];
export type SharedPerson = Schemas["SharedPerson"];
export type SharedCar = Schemas["SharedCarView"];
export type SharedPolicy = Schemas["SharedRefundPolicy"];
export type SharedRefund = Schemas["SharedRefundState"];
export type SharedAlert = Schemas["SharedRideAlert"];
export type SavedRoute = Schemas["SharedSavedRoute"];
export type Luggage = Schemas["SharedLuggageEnum"];
export type ProblemKind = Schemas["SharedProblemKindEnum"];

/** A place chosen for either end of a trip, or for a stop. */
export interface Place {
  /** Short, for a title: "LB Nagar, Hyderabad". */
  name: string;
  /** In full, for the captain. */
  address: string;
  latitude: number;
  longitude: number;
}

export const samePlace = (a: Place, b: Place) =>
  a.latitude.toFixed(5) === b.latitude.toFixed(5) && a.longitude.toFixed(5) === b.longitude.toFixed(5);

/** The first words of an address: what a route title has room for. */
export const townOf = (address: string): string => placeParts(address).name;

export const routeTitle = (from: string, to: string): string => `${from} → ${to}`;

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

export const LUGGAGE: readonly { value: Luggage; label: string }[] = [
  { value: "NONE", label: "No bag" },
  { value: "CABIN", label: "Cabin bag" },
  { value: "LARGE", label: "Large bag" },
];

/** "128 trips · Verified ID" */
export const personText = (person: SharedPerson): string =>
  `${person.trips ? count(person.trips, "trip") : "New driver"} · Verified ID`;

/** "AC · 1 large bag each" */
export const comfortText = (ride: { car: { has_ac: boolean }; large_bags: boolean }): string =>
  `${ride.car.has_ac ? "AC" : "No AC"} · ${ride.large_bags ? "Large bags allowed" : "Cabin bags only"}`;

// Money back ----------------------------------------------------------------------------------

export interface PolicyRow {
  label: string;
  value: string;
}

/** The three steps of the cancellation policy, in the rules this trip was booked under. */
export function policyRows(policy: SharedPolicy): PolicyRow[] {
  const { full_refund_hours: full, no_refund_hours: none, partial_refund_percent: part } = policy;
  return [
    { label: `Over ${count(full, "hour")}`, value: "100% of fare" },
    { label: `${none}–${full} hours`, value: part ? `${part}% of fare` : "No refund" },
    { label: `Under ${count(none, "hour")}`, value: "No refund" },
  ];
}

export function windowText(window: Schemas["SharedRefundWindowEnum"], policy: SharedPolicy): string {
  const [full, part, none] = policyRows(policy);
  return { FULL: full, PART: part, NONE: none }[window]?.label ?? "";
}

// Where a shared booking stands ------------------------------------------------------------------

/**
 * The page a booking opens on.
 * - `waiting`: the driver has not replied. `pay`: the seats are held until paid for.
 * - `missed_out`: a request that came to nothing, and nothing was charged.
 */
export type BookingStage =
  | "waiting"
  | "pay"
  | "missed_out"
  | "sold"
  | "booked"
  | "meeting"
  | "arrived"
  | "travelling"
  | "finished"
  | "no_show"
  | "cancelled_by_driver"
  | "cancelled";

type StageFacts = Pick<SharedBooking, "status" | "ride_status" | "cancelled_by"> & {
  start: Pick<SharedStop, "arrived_at" | "left_at">;
};

export function bookingStage(booking: StageFacts): BookingStage {
  switch (booking.status) {
    case "REQUESTED":
      return "waiting";
    case "TO_PAY":
      return "pay";
    case "WITHDRAWN":
    case "DECLINED":
    case "EXPIRED":
    case "RELEASED":
      return "missed_out";
    case "SOLD_OUT":
      return "sold";
    case "ON_BOARD":
      return "travelling";
    case "DROPPED":
      return "finished";
    case "NO_SHOW":
      return "no_show";
    case "CANCELLED":
      return booking.cancelled_by === "RIDER" ? "cancelled" : "cancelled_by_driver";
    default:
      if (booking.start.arrived_at) return "arrived";
      return booking.ride_status === "OPEN" ? "booked" : "meeting";
  }
}

/** Stages in which something can change at any moment, so the page keeps asking. */
export function pollEvery(booking: SharedBooking | undefined): number | false {
  if (!booking) return false;
  switch (bookingStage(booking)) {
    case "waiting":
    case "pay":
      return 5000;
    case "meeting":
    case "arrived":
    case "travelling":
      return 5000;
    case "booked":
      return 30_000;
    default:
      return booking.refund && booking.refund.step !== "RECEIVED" ? 60_000 : false;
  }
}

/** What a request that came to nothing says. No charge was made in any of them. */
export function missedOutText(status: string): { title: string; detail: string } {
  switch (status) {
    case "DECLINED":
      return {
        title: "Request declined",
        detail: "The driver couldn’t accept your request. No charge was made.",
      };
    case "EXPIRED":
      return { title: "Request expired", detail: "The driver didn’t reply in time. You weren’t charged." };
    case "WITHDRAWN":
      return { title: "Request withdrawn", detail: "You weren’t charged." };
    default:
      return { title: "Seats released", detail: "The time to pay ended. No charge was made." };
  }
}

/** A stop on a route Operations runs, as a place to leave from or go to. */
export const stopPlace = (stop: { town: string; meeting_point: string; latitude: number; longitude: number }): Place => ({
  name: stop.town,
  address: [stop.meeting_point, stop.town].filter(Boolean).join(", "),
  latitude: stop.latitude,
  longitude: stop.longitude,
});

/** Where to stand and what to look for. */
export const meetingText = ({ car, start }: Pick<SharedBooking, "car" | "start">): string =>
  `Look for the ${[car.colour, car.name].filter(Boolean).join(" ")} at ${start.meeting_point}. Please arrive 5 minutes early.`;

/** "1 hour to 7 days", from the server's own limits. */
export const aheadText = ({ min_minutes: least, max_days: most }: Schemas["BookAhead"]): string =>
  `${least % 60 === 0 ? count(least / 60, "hour") : `${least} minutes`} to ${count(most, "day")}`;

/** The line under a booking in Your bookings. */
export function rowStatus(row: SharedBookingRow): { label: string; tone: "good" | "info" | "warn" | "bad" } {
  switch (row.status) {
    case "REQUESTED":
      return { label: "Request pending", tone: "info" };
    case "TO_PAY":
      return { label: "Pay to confirm", tone: "warn" };
    case "BOOKED":
      if (row.has_change) return { label: "Ride changed", tone: "warn" };
      return row.ride_status === "OPEN"
        ? { label: "Confirmed", tone: "good" }
        : { label: "Driver on the way", tone: "good" };
    case "ON_BOARD":
      return { label: "On the road", tone: "good" };
    case "DROPPED":
      return { label: "Completed", tone: "good" };
    case "NO_SHOW":
      return { label: "Missed pickup", tone: "warn" };
    case "SOLD_OUT":
      return { label: "Seats sold", tone: "warn" };
    case "CANCELLED":
      return { label: row.refund ? "Refunded" : "Cancelled", tone: "bad" };
    case "DECLINED":
      return { label: "Declined", tone: "warn" };
    case "EXPIRED":
      return { label: "Expired", tone: "warn" };
    case "RELEASED":
      return { label: "Seats released", tone: "warn" };
    default:
      return { label: "Withdrawn", tone: "info" };
  }
}

export const REFUND_STEPS = ["Refund started", "Sent to bank", "Received"] as const;

/** How many steps of a refund are done: 1, 2 or 3. */
export const refundDone = (refund: SharedRefund): number =>
  ({ STARTED: 1, SENT: 2, RECEIVED: 3 })[refund.step];

// Passengers ----------------------------------------------------------------------------------

export interface PassengerDraft {
  name: string;
  isChild: boolean;
  luggage: Luggage;
  /** Ticked on a women-only ride. */
  isWoman: boolean;
}

export const newPassenger = (): PassengerDraft => ({ name: "", isChild: false, luggage: "CABIN", isWoman: false });

/** An Indian mobile number as ten digits, or null. */
export function mobileDigits(typed: string): string | null {
  const digits = typed.replace(/\D/g, "").replace(/^(?:91|0)(?=\d{10}$)/, "");
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
}

export interface PassengerProblems {
  /** By passenger, in order; empty text when that one is fine. */
  names: string[];
  women: string[];
  phone: string;
  adult: string;
}

/** What still has to be fixed before the seats can be asked for. */
export function passengerProblems(
  people: readonly PassengerDraft[],
  { womenOnly, forSomeoneElse, phone }: { womenOnly: boolean; forSomeoneElse: boolean; phone: string },
): PassengerProblems & { any: boolean } {
  const names = people.map((person) =>
    person.name.trim().length < 2 ? "Enter their full name." : "",
  );
  const women = people.map((person) =>
    womenOnly && !person.isWoman ? "This ride is for women and girls only." : "",
  );
  const phoneProblem = forSomeoneElse && mobileDigits(phone) === null ? "Enter a 10-digit mobile number." : "";
  const adult = people.every((person) => person.isChild)
    ? "Under-18s must travel with an adult. Add an adult to continue."
    : "";
  return {
    names,
    women,
    phone: phoneProblem,
    adult,
    any: [...names, ...women, phoneProblem, adult].some(Boolean),
  };
}

// Help ----------------------------------------------------------------------------------------

export const PROBLEMS: readonly { value: ProblemKind; label: string }[] = [
  { value: "MISSED_PICKUP", label: "Missed pickup" },
  { value: "SAFETY", label: "Safety concern" },
  { value: "BEHAVIOUR", label: "Driver behaviour" },
  { value: "DIFFERENT_PERSON", label: "Different driver or car" },
  { value: "PAYMENT", label: "Payment issue" },
  { value: "OTHER", label: "Other" },
];

/** The trip as text, to send to family. The boarding PIN is never in it. */
export function shareText(booking: SharedBooking): string {
  return [
    `I’m sharing a ride with VSolve: ${routeTitle(booking.start.town, booking.end.town)}`,
    `Pickup: ${booking.start.meeting_point}, ${moment(booking.start.planned_at)}`,
    `Driver: ${booking.driver.name}`,
    `Car: ${[booking.car.colour, booking.car.name].filter(Boolean).join(" ")}${booking.car.registration ? ` · ${booking.car.registration}` : ""}`,
    `Trip ID: ${booking.code}`,
  ].join("\n");
}

/** Google Maps with the way to a place, or the whole route. */
export function directionsUrl(to: LatLngLike, from?: LatLngLike): string {
  const at = (p: LatLngLike) => encodeURIComponent(`${p.latitude},${p.longitude}`);
  return `https://www.google.com/maps/dir/?api=1${from ? `&origin=${at(from)}` : ""}&destination=${at(to)}&travelmode=driving`;
}

interface LatLngLike {
  latitude: number | string;
  longitude: number | string;
}

// Private trips ---------------------------------------------------------------------------------

export const MAX_PRIVATE_STOPS = 5;
export const PRIVATE_RETURN_DAYS = 7;
export const TIME_STEP_MINUTES = 15;

export interface TimeLimits {
  /** The first and last moments that can be chosen. */
  from: number;
  to: number;
}

/** Leaving later: from the lead time to the last day, on the quarter hour (`availability.book_ahead`). */
export function leaveLimits(now: number, ahead: Schemas["BookAhead"]): TimeLimits {
  const step = ahead.step_minutes * 60_000;
  return {
    from: Math.ceil((now + ahead.min_minutes * 60_000) / step) * step,
    to: now + ahead.max_days * 86_400_000,
  };
}

/** Coming back: after leaving, within 7 days. */
export function returnLimits(leaveAt: number): TimeLimits {
  const step = TIME_STEP_MINUTES * 60_000;
  return {
    from: Math.ceil((leaveAt + 60 * 60_000) / step) * step,
    to: leaveAt + PRIVATE_RETURN_DAYS * 86_400_000,
  };
}

/** Days from first to last, both included. */
export function daysBetween(first: string, last: string): string[] {
  const days: string[] = [];
  for (let at = utcDay(first).getTime(); at <= utcDay(last).getTime(); at += 86_400_000) {
    days.push(new Date(at).toISOString().slice(0, 10));
  }
  return days;
}

/** The quarter hours of a day inside the limits, as minutes past midnight. */
export function timesOn(day: string, limits: TimeLimits, step = TIME_STEP_MINUTES): number[] {
  const times: number[] = [];
  for (let minutes = 0; minutes < 1440; minutes += step) {
    const at = atMinutes(day, minutes).getTime();
    if (at >= limits.from && at <= limits.to) times.push(minutes);
  }
  return times;
}

/** The same clock time on another day, or the nearest one that day still offers. */
export function keepTime(day: string, minutes: number, limits: TimeLimits): Date | null {
  const times = timesOn(day, limits);
  if (times.length === 0) return null;
  const nearest = times.reduce((best, time) => (Math.abs(time - minutes) < Math.abs(best - minutes) ? time : best));
  return atMinutes(day, nearest);
}
