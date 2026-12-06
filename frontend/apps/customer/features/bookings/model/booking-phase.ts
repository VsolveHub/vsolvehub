import type { BookingGroup, FulfilmentUnit } from "../queries";

/**
 * Where a booking is, from the customer's side, in one word.
 *
 * The booking screen is one layout whose top card and bottom bar follow this.
 * It is read from the server's `status`, `recovery_action`, `order_id` and each visit's
 * `booking_status`, with the same rules the screen used before; nothing here is inferred that
 * the server does not say.
 */
export type BookingPhase =
  | { kind: "searching" }
  | { kind: "pay" }
  | { kind: "booked" }
  | { kind: "live"; unit: FulfilmentUnit }
  /** The professional reported the work done and the customer has to answer. */
  | { kind: "check"; unit: FulfilmentUnit }
  /** The customer reported a problem and it is being looked into. */
  | { kind: "review"; unit: FulfilmentUnit }
  | { kind: "completed" }
  | { kind: "replan" }
  | { kind: "closed"; status: "CANCELLED" | "EXPIRED" | "FAILED" };

const LIVE_VISIT_STATUSES: readonly string[] = ["EN_ROUTE", "ARRIVED", "IN_PROGRESS"];

export function isPaidGroup(group: BookingGroup): boolean {
  return group.order_id !== null || group.status === "BOOKED" || group.status === "COMPLETED";
}

export function isAwaitingPayment(group: BookingGroup): boolean {
  return (
    !isPaidGroup(group) &&
    (group.recovery_action === "PAYMENT_REQUIRED" ||
      group.status === "PAYMENT_PENDING" ||
      group.status === "ALL_UNITS_HELD")
  );
}

/**
 * Whether to offer Pay: only when the server asks for payment and there is a checkout to pay
 * against. Inferring it from `status` would be a second copy of a Django rule, and the first time
 * the two disagreed the customer would be offered a payment the server refuses.
 */
export function canPay(group: BookingGroup): boolean {
  return group.recovery_action === "PAYMENT_REQUIRED" && group.checkout_id !== null;
}

export function bookingPhase(group: BookingGroup): BookingPhase {
  if (group.status === "CANCELLED" || group.status === "EXPIRED" || group.status === "FAILED") {
    return { kind: "closed", status: group.status };
  }
  if (isPaidGroup(group)) {
    // Before "completed": the server keeps the unit at BOOKED while the work waits for an answer,
    // and a group can complete while one of its visits is still disputed.
    const check = group.units.find((unit) => unit.booking_status === "COMPLETION_SUBMITTED");
    if (check) return { kind: "check", unit: check };
    const review = group.units.find((unit) => unit.booking_status === "DISPUTED");
    if (review) return { kind: "review", unit: review };
  }
  if (group.status === "COMPLETED") return { kind: "completed" };
  if (isPaidGroup(group)) {
    const live = group.units.find(
      (unit) => unit.booking_status !== null && LIVE_VISIT_STATUSES.includes(unit.booking_status),
    );
    return live ? { kind: "live", unit: live } : { kind: "booked" };
  }
  // The server's published next step wins over what the status alone would suggest.
  if (group.status === "REPLAN_REQUIRED" || group.recovery_action === "REPLAN") return { kind: "replan" };
  if (isAwaitingPayment(group)) return { kind: "pay" };
  return { kind: "searching" };
}

/** The booking's name (or one visit's, given `{ units: [unit] }`): its first service, and how many more. */
export function bookingTitle(group: Pick<BookingGroup, "units">): string {
  const names = [
    ...new Set(
      group.units.flatMap((unit) =>
        unit.lines
          .filter((line) => line.kind === "SERVICE")
          // Some labels already end in "x 1"; the quantity is not part of the booking's name.
          .map((line) => line.label.trim().replace(new RegExp(`\\s*[x×]\\s*${line.quantity}$`, "i"), "")),
      ),
    ),
  ];
  if (names.length === 0) return "Your booking";
  return names.length === 1 ? names[0]! : `${names[0]} + ${names.length - 1} more`;
}

/**
 * When the professionals held for this booking are released if it is not paid: the earliest
 * visit deadline the server published, or `null` when none is published.
 *
 * Never the booking's own `expires_at`: that is the search window, which can end minutes before
 * a hold does, and the server expires a booking waiting for payment on the hold alone. Falling
 * back to it would end the hold on screen (and remove Pay) while the server still holds it.
 */
export function holdDeadline(group: BookingGroup): string | null {
  const deadlines = group.units
    .map((unit) => unit.state_deadline)
    .filter((value): value is string => value !== null)
    .sort((a, b) => Date.parse(a) - Date.parse(b));
  return deadlines[0] ?? null;
}
