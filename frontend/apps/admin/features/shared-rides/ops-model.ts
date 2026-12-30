import type { BookingStatus, DisputeStatus, ProblemKind, RefundState, ReportStatus, RideStatus, RouteWrite, SharedRoute } from "./ops-queries";

type Tone = "success" | "warning" | "danger" | "info" | "neutral";
type Shown = { label: string; tone: Tone };

export const RIDE_STATUS: Record<RideStatus, Shown> = {
  OPEN: { label: "Posted", tone: "neutral" },
  HEADING: { label: "Going to first pickup", tone: "warning" },
  AT_STOP: { label: "At a stop", tone: "warning" },
  ON_ROAD: { label: "On the road", tone: "success" },
  COMPLETED: { label: "Completed", tone: "neutral" },
  CANCELLED: { label: "Cancelled", tone: "danger" },
};

export const BOOKING_STATUS: Record<BookingStatus, Shown> = {
  REQUESTED: { label: "Waiting for the driver", tone: "warning" },
  TO_PAY: { label: "Waiting for payment", tone: "warning" },
  BOOKED: { label: "Booked", tone: "info" },
  ON_BOARD: { label: "On board", tone: "success" },
  DROPPED: { label: "Dropped off", tone: "neutral" },
  NO_SHOW: { label: "Did not come", tone: "warning" },
  CANCELLED: { label: "Cancelled", tone: "danger" },
  WITHDRAWN: { label: "Withdrawn", tone: "neutral" },
  DECLINED: { label: "Declined by the driver", tone: "neutral" },
  EXPIRED: { label: "No reply in time", tone: "neutral" },
  RELEASED: { label: "Not paid in time", tone: "neutral" },
  SOLD_OUT: { label: "Seats sold", tone: "neutral" },
};

export const DISPUTE_STATUS: Record<DisputeStatus, Shown> = {
  OPEN: { label: "Open", tone: "warning" },
  REFUNDED: { label: "Refunded", tone: "info" },
  KEPT: { label: "Charge kept", tone: "neutral" },
};

export const REPORT_STATUS: Record<ReportStatus, Shown> = {
  OPEN: { label: "Open", tone: "warning" },
  CLOSED: { label: "No action", tone: "neutral" },
  WARNED: { label: "Warned", tone: "warning" },
  BLOCKED: { label: "Person blocked", tone: "danger" },
};

export const REFUND_STATE: Record<RefundState, Shown> = {
  SENT: { label: "Sent", tone: "info" },
  RECEIVED: { label: "Received", tone: "success" },
  FAILED: { label: "Failed", tone: "danger" },
  CHECKING: { label: "Checking", tone: "warning" },
};

export const PROBLEM: Record<ProblemKind, string> = {
  SAFETY: "Safety concern",
  BEHAVIOUR: "Behaviour",
  DIFFERENT_PERSON: "Different driver or car",
  MISSED_PICKUP: "Missed pickup",
  PAYMENT: "Payment issue",
  OTHER: "Other",
};

const SIDE: Record<string, string> = {
  RIDER: "Passenger",
  DRIVER: "Driver",
  OPERATIONS: "Operations",
  SYSTEM: "System",
};
export const sideLabel = (side: string): string => SIDE[side] ?? side;

const REFUND_REASON: Record<string, string> = {
  shared_seats_cancelled: "Booking cancelled",
  shared_ride_cancelled: "Trip cancelled",
  shared_dispute_won: "Dispute decided for the passenger",
  shared_trip_paid_twice: "Paid twice",
  shared_trip_sold_out: "Seats were already sold",
};
export const refundReason = (code: string): string => REFUND_REASON[code] ?? "Other";

/** The driver has set off. */
export const isMoving = (status: RideStatus) => status === "HEADING" || status === "AT_STOP" || status === "ON_ROAD";
export const hasEnded = (status: RideStatus) => status === "COMPLETED" || status === "CANCELLED";

export const TRIP_FILTERS = [
  { key: "now", label: "Live and upcoming", status: "OPEN,HEADING,AT_STOP,ON_ROAD" },
  { key: "live", label: "Live", status: "HEADING,AT_STOP,ON_ROAD" },
  { key: "upcoming", label: "Upcoming", status: "OPEN" },
  { key: "completed", label: "Completed", status: "COMPLETED" },
  { key: "cancelled", label: "Cancelled", status: "CANCELLED" },
] as const;
export type TripFilterKey = (typeof TRIP_FILTERS)[number]["key"];

export const DAY_FILTERS = [
  { key: "all", label: "All dates" },
  { key: "today", label: "Today" },
  { key: "tomorrow", label: "Tomorrow" },
] as const;
export type DayFilterKey = (typeof DAY_FILTERS)[number]["key"];

/** The Indian calendar day a filter means, as the server reads it. */
export function dayOf(key: DayFilterKey, now = new Date()): string | undefined {
  if (key === "all") return undefined;
  const at = new Date(now.getTime() + (key === "tomorrow" ? 86_400_000 : 0));
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(at);
}

const format = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-IN", { ...options, timeZone: "Asia/Kolkata" });
const WHEN = format({ dateStyle: "medium", timeStyle: "short" });
const DAY = format({ dateStyle: "medium" });
const TIME = format({ timeStyle: "short" });
export const whenText = (iso: string) => WHEN.format(new Date(iso));
export const dayText = (iso: string) => DAY.format(new Date(iso));
export const timeText = (iso: string) => TIME.format(new Date(iso));

export const many = (count: number, one: string, more = `${one}s`) => `${count} ${count === 1 ? one : more}`;
export const metres = (value: number) => (value < 1000 ? `${value} m` : `${(value / 1000).toFixed(1)} km`);

// Routes ----------------------------------------------------------------------------------------

export type RouteStopWrite = RouteWrite["stops"][number];

/** A route as the server wants it back: always the whole of it. */
export function routeBody(route: SharedRoute): RouteWrite {
  return {
    road_name: route.road_name,
    is_active: route.is_active,
    stops: route.stops.map((stop) => ({
      town: stop.town,
      meeting_point: stop.meeting_point,
      latitude: stop.latitude.toFixed(6),
      longitude: stop.longitude.toFixed(6),
      km_from_start: stop.km_from_start,
    })),
  };
}

export const MAX_STOPS = 20;
export const MAX_ROUTE_KM = 2000;

/** "17.3457, 78.5522", as Google Maps copies it. Null when it isn't a place in India. */
export function readPlace(text: string): { latitude: string; longitude: string } | null {
  const parts = text.trim().replace(/^\(|\)$/g, "").split(/\s*,\s*|\s+/);
  if (parts.length !== 2 || parts.some((part) => !/^\d+(\.\d+)?$/.test(part))) return null;
  const [latitude, longitude] = parts.map(Number) as [number, number];
  if (latitude < 6 || latitude > 38 || longitude < 68 || longitude > 98) return null;
  return { latitude: latitude.toFixed(6), longitude: longitude.toFixed(6) };
}

export interface StopText {
  town: string;
  point: string;
  place: string;
  km: string;
}
export const EMPTY_STOP: StopText = { town: "", point: "", place: "", km: "" };

/** What is wrong with a typed stop, or the stop itself. `others` are the rest of the route. */
export function readStop(
  text: StopText,
  others: readonly RouteStopWrite[],
  limits: { min: number; max: number },
): { stop: RouteStopWrite } | { problem: string } {
  const town = text.town.trim();
  if (!town) return { problem: "Enter the town." };
  if (others.some((stop) => stop.town.toLowerCase() === town.toLowerCase())) {
    return { problem: `${town} is already on this route.` };
  }
  if (!text.point.trim()) return { problem: "Enter the meeting point." };
  const place = readPlace(text.place);
  if (!place) return { problem: "Enter the location as two numbers, for example 17.3457, 78.5522." };
  const km = Number(text.km);
  if (!text.km.trim() || !Number.isInteger(km) || km < limits.min || km > limits.max) {
    return { problem: `Enter a whole distance from ${limits.min} to ${limits.max} km.` };
  }
  if (others.some((stop) => stop.km_from_start === km)) return { problem: "Another stop is at that distance." };
  return { stop: { town, meeting_point: text.point.trim(), ...place, km_from_start: km } };
}
