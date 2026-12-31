// Ported from frontend/apps/customer/features/self-drive/vehicle-booking-card.tsx
import { Badge, COLOR_TOKENS, Text } from "@vsolve/mobile-ui";
import { bookingPath, periodOf } from "@vsolve/query/vehicle-booking";
import { useRouter } from "expo-router";
import { ChevronRight } from "lucide-react-native";
import { Pressable, View } from "react-native";

import { getRentalStatusBadge, type RentalBooking } from "@/features/rentals/model";

import { VehicleLine } from "./rental-parts";

/** A self-drive rental among the other bookings. Everything about it is on its own page. */
export function VehicleBookingCard({
  booking,
  vehicle,
}: {
  booking: RentalBooking;
  vehicle: NonNullable<RentalBooking["vehicle"]>;
}) {
  const router = useRouter();
  const badge = getRentalStatusBadge(booking.status);
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push(bookingPath(booking.id) as never)}
      className="gap-3 rounded-[20px] border border-line bg-surface p-4 active:bg-surface-hover"
    >
      <Badge tone={badge.tone} className="self-start">
        {badge.label}
      </Badge>
      <VehicleLine
        title={booking.asset?.title ?? ""}
        coverUrl={booking.asset?.media?.[0]?.url ?? ""}
        period={periodOf(vehicle)}
      />
      <View className="flex-row items-center gap-0.5 self-end">
        <Text className="text-sm font-bold text-text-link">View rental</Text>
        <ChevronRight size={16} strokeWidth={1.85} color={COLOR_TOKENS.textLink} />
      </View>
    </Pressable>
  );
}
