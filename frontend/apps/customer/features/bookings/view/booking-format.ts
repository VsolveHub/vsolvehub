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

/**
 * How a fulfilment line is named on a payment summary.
 *
 * Amounts stay the server's. Only the customer-facing label is chosen here so a
 * SERVICE row can keep its real name while fee rows read as charges, not visits.
 */
export function linePresentationLabel(line: FulfilmentUnit["lines"][number]): string {
  const labels: Record<Schemas["QuoteLineKindEnum"], string | null> = {
    SERVICE: null,
    MINIMUM_VISIT_ADJUSTMENT: "Minimum visit charge",
    PLATFORM_FEE_ALLOCATION: "Platform fee",
    // Two tax lines per visit: each keeps the server's own name (contract 1.140.0).
    TAX: null,
  };
  return labels[line.kind] ?? line.label;
}

export function serviceLinesOf(unit: FulfilmentUnit): FulfilmentUnit["lines"] {
  return unit.lines.filter((line) => line.kind === "SERVICE");
}

/** Strips duplicate trailing "x {qty}" or "× {qty}" from labels that already included it in database */
export function cleanServiceLabel(label: string, quantity: number): string {
  if (!label) return "";
  let cleaned = label.trim();
  const regex = new RegExp(`[x×]\\s*${quantity}$`, "i");
  cleaned = cleaned.replace(regex, "").trim();
  return cleaned;
}
