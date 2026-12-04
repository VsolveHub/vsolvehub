import { useAuthStore } from "@vsolve/mobile-core";
import { COLOR_TOKENS, EmptyState, Text } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { Clock, Package } from "lucide-react-native";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";

import { useHomeAvailability } from "../use-home-availability";
import { CabIcon, SuvIcon } from "../vehicle-icons";
import { VEHICLES, type VehicleType } from "../vehicles";

/** Every vehicle Rides offers, cheapest first. Which ones run at the pickup is told on booking. */
const TYPES: VehicleType[] = ["BIKE", "AUTO", "CAB"];

interface Option {
  label: string;
  /** What a screen reader says, e.g. "Book a ride". */
  action: string;
  detail: string;
  route: string;
  icon: ReactNode;
}

/**
 * Pick up & Drop, opened from its tile in Home's services: Ride, Parcel, Rental or Outstation,
 * like a ride app (owner decision, 4 Dec). An option the server says is not available here is not
 * shown (D21); where that is not known yet, every option stays and the next screen asks for the
 * location.
 */
export function RideOrParcelScreen() {
  const router = useRouter();
  const signedIn = useAuthStore((state) => state.status) === "signedIn";
  const available = useHomeAvailability(signedIn);

  const offered: (Option | null)[] = [
    available.rides
      ? {
          label: "Ride",
          action: "Book a ride",
          detail: TYPES.map((type) => VEHICLES[type].name).join(" · "),
          route: "/rides",
          icon: <CabIcon size={48} />,
        }
      : null,
    available.parcel
      ? {
          label: "Parcel",
          action: "Send a parcel",
          detail: "Send or get a parcel · Bike or Auto",
          route: "/rides/parcel",
          icon: <Package size={36} color={COLOR_TOKENS.action} />,
        }
      : null,
    available.rental
      ? {
          label: "Rental",
          action: "Book a rental",
          detail: "By the hour, with a driver",
          route: "/rides?tab=RENTAL",
          icon: <Clock size={36} color={COLOR_TOKENS.action} />,
        }
      : null,
    available.outstation
      ? {
          label: "Outstation",
          action: "Book an outstation trip",
          detail: "One way or round trip",
          route: "/rides?tab=OUTSTATION",
          icon: <SuvIcon size={48} />,
        }
      : null,
  ];
  const options = offered.filter((option): option is Option => option !== null);

  if (options.length === 0) {
    return (
      <View className="flex-1 bg-canvas p-4">
        <EmptyState title="Pick up & Drop isn't available here yet" description="Please check back soon." />
      </View>
    );
  }

  return (
    <View className="flex-1 flex-row flex-wrap content-start gap-3 bg-canvas p-4">
      {options.map((option) => (
        <Pressable
          key={option.label}
          accessibilityRole="button"
          accessibilityLabel={option.action}
          onPress={() => router.push(option.route as never)}
          className="min-h-touch w-[48%] items-center gap-2 rounded-card border border-line bg-surface p-4 active:bg-surface-hover"
        >
          <View className="h-16 w-16 items-center justify-center rounded-full bg-action-surface">{option.icon}</View>
          <Text className="text-lg font-extrabold text-text">{option.label}</Text>
          <Text className="text-center text-xs text-text-muted">{option.detail}</Text>
        </Pressable>
      ))}
    </View>
  );
}
