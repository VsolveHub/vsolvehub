import { Badge, Button, COLOR_TOKENS, ErrorState, SegmentedTrack, Text, formatMoney, segmentStyles } from "@vsolve/mobile-ui";
import { describeError } from "@vsolve/query/native";
import { Image } from "expo-image";
import { Stack, useRouter } from "expo-router";
import { CalendarDays, ChevronRight, RotateCw } from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, View } from "react-native";

import { ART_RATIO, PARCEL_ART, VEHICLE_ART } from "../art";
import { tripTime, whenLabel } from "../later";
import { LineClamp } from "../line-clamp";
import { isOpenRide, useBookedRides, useRideHistory, type RideHistoryRow } from "../queries";
import { FINISHED_STATES, rideStatus } from "../ride-status";
import { VEHICLES } from "../vehicles";
import { RouteThumb } from "./RouteThumb";

type Tab = "upcoming" | "past";

const TABS: { id: Tab; label: string }[] = [
  { id: "upcoming", label: "Upcoming" },
  { id: "past", label: "Past" },
];

function vehicleName(ride: RideHistoryRow): string {
  return VEHICLES[ride.vehicle_type]?.name ?? ride.vehicle_type;
}

/**
 * The pickup and the drop, one under the other with their marks joined by a dashed line, as the
 * preview's route; one line each (V25). A rental has no drop.
 */
function RouteLines({ ride }: { ride: RideHistoryRow }) {
  const drop = ride.kind === "RENTAL" ? `Pickup only · ${ride.rental_hours} h package` : ride.drop_address;
  return (
    <View className="flex-1">
      <View className="flex-row items-center gap-2.5">
        <View className="w-3 items-center">
          <View className="h-3 w-3 rounded-full border-2 border-success bg-success-surface" />
        </View>
        <LineClamp className="flex-1 text-sm text-text">{ride.pickup_address}</LineClamp>
      </View>
      {drop ? (
        <>
          <View className="ml-[5px] h-2.5 border-l border-dashed border-line-strong" />
          <View className="flex-row items-center gap-2.5">
            <View className="w-3 items-center">
              <View className="h-3 w-3 rounded-sm bg-action" />
            </View>
            <LineClamp className="flex-1 text-sm text-text">{drop}</LineClamp>
          </View>
        </>
      ) : null}
    </View>
  );
}

/**
 * The preview's history card: the vehicle (or the parcel box), when and who drove, the fare, the
 * route beside a small map, and the trip's state. The whole card opens the trip.
 */
function TripCard({ ride, onPress }: { ride: RideHistoryRow; onPress: () => void }) {
  const parcel = ride.kind === "PARCEL";
  const status = rideStatus(ride);
  const Icon = VEHICLES[ride.vehicle_type]?.icon;
  const when =
    ride.state === "BOOKED" && ride.pickup_at
      ? whenLabel(new Date(ride.pickup_at))
      : tripTime(new Date(ride.completed_at ?? ride.created_at), new Date());
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className="gap-3.5 rounded-[20px] border border-line bg-surface p-4 shadow-sm active:opacity-80"
    >
      <View className="flex-row items-center gap-2.5">
        {/* No Tempo Traveller picture yet (art.ts): it keeps its drawn icon (V16). */}
        {ride.vehicle_type === "TEMPO" && !parcel && Icon ? (
          <View className="h-10 w-[46px] items-center justify-center">
            <Icon size={28} />
          </View>
        ) : (
          <Image
            source={parcel ? PARCEL_ART : VEHICLE_ART[ride.vehicle_type]}
            contentFit="contain"
            style={{ width: 46, aspectRatio: ART_RATIO }}
          />
        )}
        <View className="flex-1 gap-0.5">
          <Text className="text-base font-bold text-text">{parcel ? `Parcel · ${vehicleName(ride)}` : vehicleName(ride)}</Text>
          {/* Two lines at most: on a narrow phone the captain's name goes under the time, not into "…". */}
          <LineClamp lines={2} className="text-xs text-text-muted">
            {ride.captain ? `${when} · ${ride.captain.name}` : when}
          </LineClamp>
        </View>
        <Text className="text-base font-extrabold text-text">{formatMoney(ride.final_fare_paise ?? ride.fare_paise)}</Text>
      </View>
      <View className="flex-row items-center gap-3">
        <RouteLines ride={ride} />
        {ride.route_polyline ? (
          <View className="w-[24%]">
            <RouteThumb polyline={ride.route_polyline} height={60} />
          </View>
        ) : null}
      </View>
      <View className="flex-row items-center justify-between gap-2">
        <Badge tone={status.tone}>{status.label}</Badge>
        <ChevronRight size={18} color={COLOR_TOKENS.textMuted} />
      </View>
    </Pressable>
  );
}

/** The pinned card while a trip is going (V8): what it is and where it is now; it opens the trip. */
function ActiveCard({ ride, onPress }: { ride: RideHistoryRow; onPress: () => void }) {
  const what = ride.kind === "PARCEL" ? "Parcel" : vehicleName(ride);
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className="min-h-touch flex-row items-center gap-3 rounded-2xl bg-success-surface px-3.5 py-3 active:opacity-80"
    >
      <View className="flex-1 gap-0.5">
        <Text className="text-xs font-semibold text-success">{`Active · ${what}`}</Text>
        <Text className="text-base font-bold text-success">{rideStatus(ride).label}</Text>
      </View>
      <ChevronRight size={18} color={COLOR_TOKENS.success} />
    </Pressable>
  );
}

/**
 * Your bookings (V3 preview, V8): a pinned Active card while a trip is going, then Upcoming (booked
 * for later, with their count) and Past (finished trips). A finished trip opens its trip detail;
 * one still going opens the live ride screen.
 */
export function RideHistoryScreen() {
  const router = useRouter();
  const history = useRideHistory();
  const booked = useBookedRides();
  const [tab, setTab] = useState<Tab>("past");
  const refresh = () => {
    void history.refetch();
    void booked.refetch();
  };
  const open = (ride: RideHistoryRow) =>
    router.push(
      (FINISHED_STATES.includes(ride.state)
        ? { pathname: "/rides/trip/[rideId]", params: { rideId: ride.id } }
        : { pathname: "/rides/ride/[rideId]", params: { rideId: ride.id, from: "history" } }) as never,
    );
  const header = (
    <Stack.Screen
      options={{
        headerRight: () => (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Refresh bookings"
            onPress={refresh}
            className="min-h-touch min-w-touch items-center justify-center active:opacity-70"
          >
            <RotateCw size={21} color={COLOR_TOKENS.text} />
          </Pressable>
        ),
      }}
    />
  );

  if (history.isPending) {
    return (
      <View className="flex-1 items-center justify-center bg-canvas">
        {header}
        <ActivityIndicator color={COLOR_TOKENS.action} />
      </View>
    );
  }
  if (history.isError) {
    return (
      <>
        {header}
        <ErrorState
          title="We couldn't load your rides"
          message={describeError(history.error, "read").message}
          actionLabel="Try again"
          onAction={() => void history.refetch()}
        />
      </>
    );
  }

  const upcoming = booked.data?.results ?? [];
  const upcomingCount = booked.data ? upcoming.length : null;
  // The trip going now is pinned on top; Past holds finished trips only, and a booked trip is
  // listed under Upcoming until its captain search starts.
  const active = history.data.results.find((ride) => isOpenRide(ride.state)) ?? null;
  const past = history.data.results.filter((ride) => FINISHED_STATES.includes(ride.state));
  const rows = tab === "upcoming" ? upcoming : past;

  return (
    <View className="flex-1 bg-canvas">
      {header}
      <FlatList
        data={rows}
        keyExtractor={(ride) => ride.id}
        renderItem={({ item }) => <TripCard ride={item} onPress={() => open(item)} />}
        contentContainerStyle={{ padding: 16, gap: 12, flexGrow: 1 }}
        refreshControl={<RefreshControl refreshing={history.isRefetching} onRefresh={refresh} />}
        ListHeaderComponent={
          <View className="gap-3">
            {active ? <ActiveCard ride={active} onPress={() => open(active)} /> : null}
            <SegmentedTrack label="Bookings">
              {TABS.map(({ id, label }) => {
                const selected = id === tab;
                const count = id === "upcoming" ? upcomingCount : null;
                return (
                  <Pressable
                    key={id}
                    accessibilityRole="tab"
                    accessibilityLabel={count === null ? label : `${label}, ${count}`}
                    accessibilityState={{ selected }}
                    onPress={() => setTab(id)}
                    // The track's own padding: a 46-point target for a 38-point option.
                    hitSlop={{ top: 4, bottom: 4 }}
                    className={segmentStyles({ selected })}
                  >
                    <View className="flex-row items-center justify-center gap-1.5">
                      <Text className={selected ? "text-sm font-bold text-text" : "text-sm font-medium text-text-muted"}>
                        {label}
                      </Text>
                      {count !== null ? (
                        <View className="min-h-5 min-w-5 items-center justify-center rounded-full bg-navy-900 px-1.5">
                          <Text className="text-xs font-bold text-text-inverse">{count}</Text>
                        </View>
                      ) : null}
                    </View>
                  </Pressable>
                );
              })}
            </SegmentedTrack>
          </View>
        }
        ListEmptyComponent={
          <View className="items-center gap-2.5 px-1 py-4">
            <View className="rounded-full bg-surface p-[7px]">
              <View className="h-[70px] w-[70px] items-center justify-center rounded-full bg-info-surface">
                <CalendarDays size={28} color={COLOR_TOKENS.textLink} />
              </View>
            </View>
            <Text accessibilityRole="header" className="text-center text-2xl font-extrabold text-text">
              {tab === "past" ? "No past trips" : "No upcoming trips"}
            </Text>
            <Text className="max-w-[300px] text-center text-sm text-text-muted">
              {tab === "past" ? "Your finished trips will appear here." : "Schedule a ride to see it here."}
            </Text>
            <Button
              variant="secondary"
              size="lg"
              block
              className="mt-2 rounded-2xl"
              // Back to the Pick up & Drop home (`/rides/start`) on its Rides tab, as the preview's home(0).
              onPress={() => router.dismissTo({ pathname: "/rides/start", params: { tab: "RIDE" } } as never)}
            >
              Plan a ride
            </Button>
          </View>
        }
      />
    </View>
  );
}
