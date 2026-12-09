// What kind of trip a captain is offered or doing (Taxi brief §6). Every fact is the server's.

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

interface TaxiTrip {
  kind?: string;
  rental_hours?: number | null;
  round_trip?: boolean;
  pickup_at?: string | null;
}

/** "Sat 6:00 AM". */
export function dayTime(iso: string): string {
  const at = new Date(iso);
  const hours = at.getHours();
  const minutes = String(at.getMinutes()).padStart(2, "0");
  return `${WEEKDAYS[at.getDay()]} ${hours % 12 || 12}:${minutes} ${hours < 12 ? "AM" : "PM"}`;
}

/**
 * "RIDE", "RENTAL 4 h", "OUTSTATION · ONE WAY" or "OUTSTATION · ROUND TRIP", then " · Sat 6:00 AM"
 * for a trip booked for later. Null for a parcel, which has its own label.
 */
export function tripKindLine(trip: TaxiTrip): string | null {
  let line: string;
  if (trip.kind === "PARCEL") return null;
  if (trip.kind === "RENTAL") line = `RENTAL ${trip.rental_hours} h`;
  else if (trip.kind === "OUTSTATION") line = `OUTSTATION · ${trip.round_trip ? "ROUND TRIP" : "ONE WAY"}`;
  else line = "RIDE";
  return trip.pickup_at ? `${line} · ${dayTime(trip.pickup_at)}` : line;
}

/** "Pickup at Sat 6:00 AM" for a trip booked for later, else null. */
export function pickupAtText(pickupAt: string | null | undefined): string | null {
  return pickupAt ? `Pickup at ${dayTime(pickupAt)}` : null;
}

function duration(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} m`;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} m`;
}

/** "1 h 30 m of 4 h · 12 of 40 km", from the server's `rental` block while in trip. */
export function rentalUsageText(usage: {
  hours: number;
  included_km: number;
  used_minutes: number;
  used_km: number;
}): string {
  return `${duration(usage.used_minutes)} of ${usage.hours} h · ${usage.used_km} of ${usage.included_km} km`;
}
