"use client";

import { Text, useT } from "@vsolve/mobile-ui";
import { View } from "react-native";
import { enquiryDate as formatDate } from "./enquiries-ui";

import type { StayRoom } from "@/features/stays/room-management-queries";

const day = (iso: string) => formatDate(`${iso}T12:00:00`);

/** A room's current and upcoming stays: "21/12/2026 to 21/01/2027 · Ravi · Bed A". */
export function RoomBookingLines({ room, limit = 3 }: { room: StayRoom; limit?: number }) {
  const t = useT();
  const bookings = room.bookings ?? [];
  if (bookings.length === 0) return null;
  return (
    <View className="flex-col gap-0.5">
      {bookings.slice(0, limit).map((booking) => (
        <Text className="text-xs text-text-secondary" key={booking.id}>
          {booking.check_out
            ? t("stays.booking.dates", { from: day(booking.check_in), to: day(booking.check_out) })
            : t("stays.booking.datesOpen", { from: day(booking.check_in) })}
          {booking.guest_name ? ` · ${booking.guest_name}` : ""}
          {booking.bed_label ? ` · ${booking.bed_label}` : ""}
          {booking.needs_dates ? ` · ${t("stays.booking.needsDatesShort")}` : ""}
        </Text>
      ))}
      {bookings.length > limit ? (
        <Text className="text-xs text-text-secondary">
          {t("stays.booking.more", { count: bookings.length - limit })}
        </Text>
      ) : null}
    </View>
  );
}
