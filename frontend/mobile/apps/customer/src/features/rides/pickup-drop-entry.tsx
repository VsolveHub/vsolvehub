import { useAuthStore } from "@vsolve/mobile-core";
import { Text } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { Pressable, View } from "react-native";

import { useRidesAccess } from "./queries";
import { useHomeAvailability } from "./use-home-availability";
import { useLandOnOpenRide } from "./use-land-on-open-ride";
import { CabIcon } from "./vehicle-icons";

const ROUTE = "/rides/start";

/**
 * Whether Home's services show the Pick up & Drop tile. Only while Rides is open to this customer
 * (`RIDES_ACCESS`: before the launch, listed testers), and then where the server says a ride,
 * parcel, rental or outstation trip can be booked (D21), and while that is not known yet. It also
 * runs the open-ride check (signed in, Rides open), so a ride still going is found even when the
 * tile is hidden.
 */
export function usePickupDropOnHome(): boolean {
  const open = useRidesAccess().data?.open === true;
  useLandOnOpenRide(open);
  const { rides, parcel, rental, outstation } = useHomeAvailability(open);
  return open && (rides || parcel || rental || outstation);
}

/**
 * Pick up & Drop as one service among Home's categories, like Construction or Beautician (owner
 * decision, 4 Dec). It opens the page where the customer picks Ride, Parcel, Rental or Outstation.
 * Everyone sees it; a signed-out tap signs in first, then lands there (the same `/login?next=` as
 * the bottom bar's Activity). Looks like Home's `CategoryTile`.
 */
export function PickupDropTile() {
  const router = useRouter();
  const signedIn = useAuthStore((state) => state.status) === "signedIn";

  const open = () => {
    router.push((signedIn ? ROUTE : `/login?next=${encodeURIComponent(ROUTE)}`) as never);
  };

  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel="Pick up & Drop"
      onPress={open}
      className="w-full items-center gap-1.5 active:opacity-80"
    >
      <View className="aspect-square w-full items-center justify-center overflow-hidden rounded-2xl border border-line/80 bg-action-surface shadow-2xs">
        <CabIcon size={56} />
      </View>
      <Text className="w-full px-0.5 text-center text-xs font-bold leading-tight text-navy-900">
        Pick up &amp; Drop
      </Text>
    </Pressable>
  );
}
