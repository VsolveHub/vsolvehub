// Ported from frontend/apps/customer/features/bookings/view/group-status.tsx
import type { Schemas } from "@vsolve/api-client";
import { Badge } from "@vsolve/mobile-ui";

import type { Visit, VisitStatus } from "@/features/visit/queries";
import { isVisitLate } from "@/features/visit/view/visit-status";

import type { BookingGroup, FulfilmentUnit, GroupStatus, RecoveryAction } from "../queries";

export const GROUP_STATUS_LABELS: Record<GroupStatus, string> = {
  CONFIRMED: "Confirmed",
  MATCHING: "Finding professionals",
  PARTIALLY_HELD: "Still finding professionals",
  ALL_UNITS_HELD: "All professionals held",
  PAYMENT_PENDING: "Ready for payment",
  BOOKED: "Booked",
  COMPLETED: "Completed",
  REPLAN_REQUIRED: "Needs a new time",
  CANCELLED: "Cancelled",
  EXPIRED: "Expired",
  FAILED: "Could not be completed",
};

export const GROUP_STATUS_MEANING: Record<GroupStatus, string> = {
  CONFIRMED: "We have your booking and are about to start looking.",
  MATCHING: "We are offering your visits to professionals now.",
  PARTIALLY_HELD:
    "Some visits have someone held and others do not yet. Everything in this booking goes ahead together, so nothing is confirmed until every visit has a professional.",
  ALL_UNITS_HELD: "Every visit has a professional held. Nothing has been charged yet.",
  PAYMENT_PENDING: "Every visit has a professional. Payment is the last step.",
  BOOKED: "Everything is confirmed.",
  COMPLETED: "Every visit in this booking is finished.",
  REPLAN_REQUIRED:
    "We could not fill every visit, so nothing was booked and any holds have been released. Choosing a new arrangement starts a fresh search.",
  CANCELLED: "This booking was cancelled. If any payment was taken, it will be returned.",
  EXPIRED: "This booking was not confirmed in time. If any payment was taken, it will be returned.",
  FAILED: "We could not complete this booking. If any payment was taken, it will be returned.",
};

const GROUP_TONES: Record<GroupStatus, "neutral" | "success" | "warning" | "danger"> = {
  CONFIRMED: "neutral",
  MATCHING: "neutral",
  PARTIALLY_HELD: "neutral",
  ALL_UNITS_HELD: "success",
  PAYMENT_PENDING: "warning",
  BOOKED: "success",
  COMPLETED: "success",
  REPLAN_REQUIRED: "warning",
  CANCELLED: "neutral",
  EXPIRED: "neutral",
  FAILED: "danger",
};

export const UNIT_STATUS_LABELS: Record<Schemas["FulfilmentUnitStatusEnum"], string> = {
  PLANNED: "Not started yet",
  MATCHING: "Finding a professional",
  HELD: "Professional held",
  PAYMENT_PENDING: "Awaiting payment",
  BOOKED: "Booked",
  RECOVERY_REQUIRED: "Assigning a new professional",
  CANCELLED: "Cancelled",
  FAILED: "No professional found",
  COMPLETED: "Completed",
  PARTIALLY_COMPLETED: "Partly done",
  DISPUTED: "Being looked into",
};

const UNIT_TONES: Record<
  Schemas["FulfilmentUnitStatusEnum"],
  "neutral" | "success" | "warning" | "danger"
> = {
  PLANNED: "neutral",
  MATCHING: "neutral",
  HELD: "success",
  PAYMENT_PENDING: "warning",
  BOOKED: "success",
  RECOVERY_REQUIRED: "warning",
  CANCELLED: "neutral",
  FAILED: "danger",
  COMPLETED: "success",
  PARTIALLY_COMPLETED: "warning",
  DISPUTED: "warning",
};

export const RECOVERY_LABELS: Record<RecoveryAction, string | null> = {
  WAIT: "Nothing to do — we will keep going and let you know.",
  PAYMENT_REQUIRED: "Payment is needed to confirm this booking.",
  REPLAN: "Choose a new arrangement to try again.",
  NONE: null,
};

export function GroupStatusBadge({ group }: { group: BookingGroup }) {
  return <Badge tone={GROUP_TONES[group.status]}>{GROUP_STATUS_LABELS[group.status]}</Badge>;
}

export function UnitStatusBadge({ unit }: { unit: FulfilmentUnit }) {
  return <Badge tone={UNIT_TONES[unit.status]}>{UNIT_STATUS_LABELS[unit.status]}</Badge>;
}

type ChipTone = "neutral" | "success" | "warning" | "danger" | "info";

/** The chip beside a paid visit's service name, from the visit's own status. */
const VISIT_CHIPS: Record<VisitStatus, { label: string; tone: ChipTone }> = {
  CONFIRMED: { label: "Booked", tone: "success" },
  EN_ROUTE: { label: "On the way", tone: "info" },
  ARRIVED: { label: "At your door", tone: "info" },
  IN_PROGRESS: { label: "Work started", tone: "info" },
  COMPLETION_SUBMITTED: { label: "Check work", tone: "warning" },
  COMPLETED: { label: "Completed", tone: "success" },
  PARTIALLY_COMPLETED: { label: "Partly done", tone: "warning" },
  DISPUTED: { label: "Under review", tone: "warning" },
  RECOVERY_REQUIRED: { label: "Finding new pro", tone: "warning" },
  // The group reads an aborted visit as needing a new professional too.
  ABORTED: { label: "Finding new pro", tone: "warning" },
  CANCELLED: { label: "Cancelled", tone: "neutral" },
};

/**
 * Where one visit is, in a word or two. `bookingStatus` is the newer of the group and visit reads
 * (`newestBookingStatus`); `visit` adds what only the visit read knows (late, the hand-back
 * choice). Before payment there is no visit yet, so the unit's own label is used.
 */
export function visitChip(
  unit: FulfilmentUnit,
  bookingStatus: VisitStatus | null,
  visit: Visit | undefined,
): { label: string; tone: ChipTone } {
  if (bookingStatus === null) return { label: UNIT_STATUS_LABELS[unit.status], tone: UNIT_TONES[unit.status] };
  if (isVisitLate({ status: bookingStatus, late_declared_at: visit?.late_declared_at })) {
    return { label: "Running late", tone: "danger" };
  }
  if (bookingStatus === "RECOVERY_REQUIRED" && visit?.customer_choice_until != null) {
    return { label: "Choose new time", tone: "warning" };
  }
  return VISIT_CHIPS[bookingStatus];
}

export function VisitChip(props: {
  unit: FulfilmentUnit;
  bookingStatus: VisitStatus | null;
  visit: Visit | undefined;
}) {
  const chip = visitChip(props.unit, props.bookingStatus, props.visit);
  return <Badge tone={chip.tone}>{chip.label}</Badge>;
}

export function heldUnitCount(group: BookingGroup): number {
  return group.units.filter((unit) => unit.status === "HELD" || unit.status === "BOOKED").length;
}
