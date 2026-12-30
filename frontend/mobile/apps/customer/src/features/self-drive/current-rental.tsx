// C1, under the two choices: the rental that is out or coming up, and where to search.
import { getApiClient, useAuthStore } from "@vsolve/mobile-core";
import { COLOR_TOKENS, Text } from "@vsolve/mobile-ui";
import { updateSearch, useVehicleSearch } from "@vsolve/query/self-drive-api";
import { useSheets } from "@vsolve/query/self-drive-dates";
import { BOOKINGS_PATH, bookingPath, periodOf, type VehicleRental } from "@vsolve/query/vehicle-booking";
import { useMyVehicleRentals } from "@vsolve/query/vehicle-booking-api";
import { useRouter } from "expo-router";
import { ChevronRight, MapPin } from "lucide-react-native";
import { Pressable, View } from "react-native";

import { LinkButton, Panel } from "./kit";
import { PlaceSheet } from "./place-sheet";
import { VehicleLine } from "./rental-parts";

/** The one to show: a vehicle that is out, else the next one confirmed. */
export function currentRental(
  active: readonly VehicleRental[],
  upcoming: readonly VehicleRental[],
): { title: string; rental: VehicleRental } | null {
  if (active[0]) return { title: "Active rental", rental: active[0] };
  const next = upcoming
    .filter((rental) => rental.status === "CONFIRMED")
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))[0];
  return next ? { title: "Upcoming rental", rental: next } : null;
}

export function CurrentRental() {
  const router = useRouter();
  const signedIn = useAuthStore((state) => state.status) === "signedIn";
  const active = useMyVehicleRentals(getApiClient(), "active", signedIn);
  const upcoming = useMyVehicleRentals(getApiClient(), "upcoming", signedIn);
  const { place } = useVehicleSearch();
  const sheets = useSheets<"place">();
  const current = currentRental(
    active.data?.pages.flatMap((page) => page.results) ?? [],
    upcoming.data?.pages.flatMap((page) => page.results) ?? [],
  );
  return (
    <View className="gap-3.5 px-4 pb-6">
      {current ? (
        <>
          <View className="flex-row items-center justify-between gap-3">
            <Text accessibilityRole="header" className="text-lg font-bold text-text">
              {current.title}
            </Text>
            <LinkButton label="See all" onPress={() => router.push(BOOKINGS_PATH as never)} />
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push(bookingPath(current.rental.id) as never)}
            className="active:opacity-80"
          >
            <Panel className="flex-row items-center">
              <View className="min-w-0 flex-1">
                <VehicleLine
                  title={current.rental.vehicle.title}
                  coverUrl={current.rental.vehicle.cover_url}
                  period={periodOf(current.rental)}
                />
              </View>
              <ChevronRight size={20} strokeWidth={1.85} color={COLOR_TOKENS.textLink} />
            </Panel>
          </Pressable>
        </>
      ) : null}
      <LinkButton label={place?.name ?? "Choose location"} icon={MapPin} onPress={() => sheets.show("place")} />
      <PlaceSheet
        key={sheets.opened}
        open={sheets.isOpen("place")}
        place={place}
        onClose={sheets.close}
        onChoose={(next) => {
          updateSearch({ place: next });
          sheets.close();
        }}
      />
    </View>
  );
}
