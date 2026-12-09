// Ported from frontend/apps/customer/features/bookings/view/group-list.tsx (groupListLine)
import type { BookingGroup } from "@/features/bookings/queries";
import { formatBookingWhen } from "@/features/bookings/view/booking-format";

function professionalName(unit: BookingGroup["units"][number]): string | null {
  const name = unit.professional?.display_name?.trim();
  return name ? name : null;
}

/**
 * The one line under the title. Something the Customer must do now wins over the visit time, in
 * the next-step bar's order. Only the group read: no visit read and no live countdown per row.
 */
export function groupListLine(group: BookingGroup): { text: string; action: boolean } | null {
  const arrived = group.units.find((candidate) => candidate.booking_status === "ARRIVED");
  if (arrived !== undefined) {
    return { text: `${professionalName(arrived) ?? "Your professional"} is at your door. Share code`, action: true };
  }
  const check = group.units.find((candidate) => candidate.booking_status === "COMPLETION_SUBMITTED");
  if (check !== undefined) {
    const name = professionalName(check);
    return { text: name !== null ? `Check ${name}'s work` : "Check the work", action: true };
  }
  if (group.recovery_action === "REPLAN") {
    return { text: "Choose a new arrangement", action: true };
  }
  if (group.recovery_action === "PAYMENT_REQUIRED") {
    return { text: "Payment is needed to confirm", action: true };
  }
  const first = group.units[0];
  if (first === undefined) return null;
  return { text: formatBookingWhen(first.starts_at), action: false };
}
