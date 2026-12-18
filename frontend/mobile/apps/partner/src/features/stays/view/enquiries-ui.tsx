// Ported from frontend/apps/partner/features/stays/view/stay-record-sheets.tsx.
import { useQuery } from "@tanstack/react-query";
import { Text, useT } from "@vsolve/mobile-ui";
import { View } from "react-native";
import { fetchRoomProperties, roomsKey } from "../room-management-queries";
import type { PortalEnquiry } from "../stay-enquiries-queries";
import { Select } from "./stays-controls";

export const OPEN_ENQUIRIES = new Set(["SUBMITTED", "RESPONDED"]);
export function enquiryTone(status?: string) {
  return status === "SUBMITTED" ? "info" : status === "CONFIRMED" ? "success" : status === "DECLINED" || status === "CANCELLED" ? "danger" : "neutral";
}
export function enquiryStatus(status: string | undefined, t: ReturnType<typeof useT>) {
  const keys: Record<string, string> = { COMPLETED:"completed", NO_SHOW:"noShow", SUBMITTED: "submitted", RESPONDED: "responded", CONFIRMED: "confirmed", DECLINED: "declined", CANCELLED: "cancelled", WITHDRAWN: "withdrawn", EXPIRED: "expired" };
  return status ? keys[status] ? t(`stays.enquiryStatus.${keys[status]}`) : status : t("stays.status.unknown");
}
export function enquiryGuests(enquiry: PortalEnquiry, t: ReturnType<typeof useT>) {
  // Older servers omit party breakdown; the website falls back to the total.
  if ("adult_count" in enquiry && typeof enquiry.adult_count === "number") {
    const children = "child_count" in enquiry && typeof enquiry.child_count === "number" ? enquiry.child_count : 0;
    return `${t("stays.guests.adults", { count: enquiry.adult_count })}${children ? `, ${t("stays.guests.children", { count: children })}` : ""}`;
  }
  return t("stays.guests.count", { count: enquiry.guest_count ?? 1 });
}
export function enquiryLength(enquiry: PortalEnquiry, t: ReturnType<typeof useT>) {
  const count = enquiry.stay_length;
  return count ? t(enquiry.price_period === "NIGHT" ? "stays.length.nights" : "stays.length.months", { count }) : t("stays.enquiry.nightsFallback", { n: enquiry.nights ?? 0 });
}
export function enquiryDate(value: string) {
  const date = new Date(value.length === 10 ? `${value}T12:00:00` : value);
  return Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "2-digit", year: "numeric" }).format(date);
}
export function enquiryDateTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "2-digit", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true }).format(date);
}
/** Dates decide availability. A booked room may be free later, a switched-off room cannot be sold. */
export function useBookingInventory(propertyId?: string, unitId?: string | null) {
  const t = useT();
  const query = useQuery({ queryKey: roomsKey, queryFn: fetchRoomProperties, enabled: Boolean(propertyId) });
  const property = query.data?.find(row => row.id === propertyId);
  const units = [...(property?.units ?? [])].sort((a, b) =>
    a.id === unitId ? -1 : b.id === unitId ? 1 : 0,
  );
  const rooms = units.flatMap(unit => [...(unit.rooms ?? [])]
    .filter(room => room.status !== "UNAVAILABLE")
    .sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true }))
    .map(room => ({
      id: room.id,
      bedCount: room.bed_count ?? unit.sharing_count ?? 1,
      label: room.status === "BOOKED"
        ? t("stays.roomChoice.optionBookedNow", { number: room.number, name: unit.name })
        : room.number + " \u00b7 " + unit.name,
    })));
  return {
    rooms, property,
    unnumbered: !!property && units.every(unit => !unit.rooms?.length),
    loading: query.isLoading, error: query.error,
  };
}
export function EnquiryRoomChoice({ rooms, value, onChange }: { rooms: { id: string; label: string }[]; value: string; onChange: (id: string) => void }) {
  const t = useT();
  return rooms.length ? <View className="gap-1.5"><Text className="text-sm font-semibold text-navy-900">{t("stays.roomChoice.label")}</Text><Select placeholder={t("stays.roomChoice.label")} className="h-11 text-sm" value={value} options={rooms.map(room => ({ value: room.id, label: room.label }))} onChange={event => onChange(event.target.value)} /></View> : <Text className="text-xs text-text-secondary">{t("stays.reservation.noBookableRooms")}</Text>;
}
