// Rental packages (Taxi brief §5.4, D10, D11). Every number comes from the server.
import { formatMoney } from "@vsolve/mobile-ui";

export interface RentalPackage {
  hours: number;
  km: number;
}

interface RentalAvailability {
  rental: readonly { packages: readonly { hours: number; km: number }[] }[];
}

/** The packages some vehicle here offers, shortest first, each once. */
export function rentalPackages(availability: RentalAvailability | undefined): RentalPackage[] {
  const kmByHours = new Map<number, number>();
  for (const vehicle of availability?.rental ?? []) {
    for (const pack of vehicle.packages) kmByHours.set(pack.hours, pack.km);
  }
  return [...kmByHours.entries()].sort(([a], [b]) => a - b).map(([hours, km]) => ({ hours, km }));
}

/** 4 h when it is on offer (the brief's default), else the shortest. */
export function defaultPackage(packages: readonly RentalPackage[]): number | null {
  return packages.some((pack) => pack.hours === 4) ? 4 : (packages[0]?.hours ?? null);
}

interface RentalQuote {
  rental_hours?: number | null;
  included_km?: number | null;
  extra_km_paise?: number | null;
  extra_minute_paise?: number | null;
}

/** "After 4 h / 40 km: ₹12/km, ₹2/min", or null for a quote that is not a rental. */
export function rentalExtraText(quote: RentalQuote): string | null {
  const { rental_hours: hours, included_km: km, extra_km_paise: perKm, extra_minute_paise: perMinute } = quote;
  if (hours == null || km == null || perKm == null || perMinute == null) return null;
  return `After ${hours} h / ${km} km: ${formatMoney(perKm)}/km, ${formatMoney(perMinute)}/min`;
}

export function durationText(minutes: number): string {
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
  return `${durationText(usage.used_minutes)} of ${usage.hours} h · ${usage.used_km} of ${usage.included_km} km`;
}
