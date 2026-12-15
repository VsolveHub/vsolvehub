// Ported from frontend/apps/customer/features/bookings/view/booking-format.ts
import type { Schemas } from "@vsolve/api-client";

import type { FulfilmentUnit } from "../queries";

/** Customer-facing date/time for a booking instant. */
export function formatBookingWhen(instant: string): string {
  return new Date(instant).toLocaleString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function formatBookingDate(instant: string): string {
  return new Date(instant).toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}

export function formatBookingTime(instant: string): string {
  return new Date(instant).toLocaleTimeString("en-IN", {
    hour: "numeric",
    minute: "2-digit",
  });
}

/** "2:05 pm – 3:05 pm": when the professional arrives, from the server's start and window. */
export function arrivalWindow(unit: FulfilmentUnit): string {
  const end = new Date(Date.parse(unit.starts_at) + unit.arrival_window_minutes * 60_000).toISOString();
  return `${formatBookingTime(unit.starts_at)} – ${formatBookingTime(end)}`;
}

export function linePresentationLabel(line: FulfilmentUnit["lines"][number]): string {
  const labels: Record<Schemas["QuoteLineKindEnum"], string | null> = {
    SERVICE: null,
    MINIMUM_VISIT_ADJUSTMENT: "Minimum visit charge",
    PLATFORM_FEE_ALLOCATION: "Platform fee",
    TAX: "Taxes (CGST + SGST)",
  };
  return labels[line.kind] ?? line.label;
}

export function serviceLinesOf(unit: FulfilmentUnit): FulfilmentUnit["lines"] {
  return unit.lines.filter((line) => line.kind === "SERVICE");
}

/** Strips a trailing "x {qty}" / "× {qty}" from labels that already include it (as on the web). */
export function cleanServiceLabel(label: string, quantity: number): string {
  if (!label) return "";
  return label
    .trim()
    .replace(new RegExp(`[x×]\\s*${quantity}$`, "i"), "")
    .trim();
}
