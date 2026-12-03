import { useAuthStore } from "@vsolve/mobile-core";
import { COLOR_TOKENS, Text } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { Clock, Package } from "lucide-react-native";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";

import { useHomeAvailability } from "./use-home-availability";
import { useLandOnOpenRide } from "./use-land-on-open-ride";
import { CabIcon, SuvIcon } from "./vehicle-icons";

interface Tile {
  label: string;
  route: string;
  icon: ReactNode;
}

/**
 * Ride, Parcel, Rental and Outstation tiles at the top of Home, for a signed-in customer: one tap
 * opens that booking, like a ride app. They replace the single Pick up & Drop card.
 *
 * Each tile shows where the server says it can be booked (D21). Where that is not known yet, every
 * tile stays; location is asked for on the next screen. The open-ride check runs either way, so a
 * ride still going is found.
 */
export function PickupDropEntry() {
  const router = useRouter();
  const signedIn = useAuthStore((state) => state.status) === "signedIn";
  useLandOnOpenRide();
  const available = useHomeAvailability(signedIn);
  if (!signedIn) return null;

  const offered: (Tile | null)[] = [
    available.rides ? { label: "Ride", route: "/rides", icon: <CabIcon size={40} /> } : null,
    available.parcel ? { label: "Parcel", route: "/rides/parcel", icon: <Package size={30} color={COLOR_TOKENS.action} /> } : null,
    available.rental ? { label: "Rental", route: "/rides?tab=RENTAL", icon: <Clock size={30} color={COLOR_TOKENS.action} /> } : null,
    available.outstation
      ? { label: "Outstation", route: "/rides?tab=OUTSTATION", icon: <SuvIcon size={40} /> }
      : null,
  ];
  const tiles = offered.filter((tile): tile is Tile => tile !== null);
  if (tiles.length === 0) return null;

  return (
    <View className="flex-row gap-3">
      {tiles.map((tile) => (
        <Pressable
          key={tile.label}
          accessibilityRole="button"
          accessibilityLabel={tile.label}
          onPress={() => router.push(tile.route as never)}
          className="min-h-touch flex-1 items-center gap-1.5 rounded-card border border-line bg-surface py-3 active:bg-surface-hover"
        >
          <View className="h-12 w-12 items-center justify-center rounded-full bg-action-surface">{tile.icon}</View>
          <Text className="text-sm font-bold text-text">{tile.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}
