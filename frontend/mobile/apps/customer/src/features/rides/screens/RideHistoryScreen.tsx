import { Badge, EmptyState, ErrorState, Text, formatMoney } from "@vsolve/mobile-ui";
import { describeError } from "@vsolve/query/native";
import { useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, View } from "react-native";

import { whenLabel } from "../later";
import { useBookedRides, useRideHistory, type RideHistoryRow } from "../queries";
import { FINISHED_STATES, rideStatus } from "../ride-status";
import { VEHICLES } from "../vehicles";
import { RouteThumb } from "./RouteThumb";

type Tab = "upcoming" | "past";

const TABS: { id: Tab; label: string }[] = [
  { id: "upcoming", label: "Upcoming" },
  { id: "past", label: "Past" },
];

function Row({ ride, onPress }: { ride: RideHistoryRow; onPress: () => void }) {
  const parcel = ride.kind === "PARCEL";
  const status = rideStatus(ride);
  const when =
    ride.state === "BOOKED" && ride.pickup_at
      ? whenLabel(new Date(ride.pickup_at))
      : new Date(ride.completed_at ?? ride.created_at).toLocaleString("en-IN", {
          dateStyle: "medium",
          timeStyle: "short",
        });
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className="gap-2 rounded-2xl border border-line bg-surface p-3 active:opacity-80"
    >
      <RouteThumb polyline={ride.route_polyline} />
      <View className="flex-row items-center justify-between gap-2">
        <Text className="flex-1 text-base font-bold text-text">
          {parcel ? "Pick up & Drop" : (VEHICLES[ride.vehicle_type]?.name ?? ride.vehicle_type)}
        </Text>
        <Badge tone={status.tone}>{status.label}</Badge>
      </View>
      <Text className="text-sm text-text-muted">{ride.captain ? `${when} · ${ride.captain.name}` : when}</Text>
      <View className="flex-row items-center justify-between gap-3">
        <Text className="flex-1 text-sm text-text" numberOfLines={1}>
          {ride.drop_address ? `${ride.pickup_address} → ${ride.drop_address}` : ride.pickup_address}
        </Text>
        <Text className="text-sm font-bold text-text">{formatMoney(ride.final_fare_paise ?? ride.fare_paise)}</Text>
      </View>
    </Pressable>
  );
}

/**
 * The rider's rides in two lists: Upcoming (booked for later) and Past. A finished ride opens its
 * trip detail; one still going opens the live ride screen.
 */
export function RideHistoryScreen() {
  const router = useRouter();
  const history = useRideHistory();
  const booked = useBookedRides();
  const [tab, setTab] = useState<Tab>("past");
  const open = (ride: RideHistoryRow) =>
    router.push(
      (FINISHED_STATES.includes(ride.state)
        ? { pathname: "/rides/trip/[rideId]", params: { rideId: ride.id } }
        : { pathname: "/rides/ride/[rideId]", params: { rideId: ride.id, from: "history" } }) as never,
    );

  if (history.isPending) {
    return (
      <View className="flex-1 items-center justify-center bg-canvas">
        <ActivityIndicator color="#2563EB" />
      </View>
    );
  }
  if (history.isError) {
    return (
      <ErrorState
        title="We couldn't load your rides"
        message={describeError(history.error, "read").message}
        actionLabel="Try again"
        onAction={() => void history.refetch()}
      />
    );
  }

  const upcoming = booked.data?.results ?? [];
  // A booked trip is listed under Upcoming only.
  const past = history.data.results.filter((ride) => ride.state !== "BOOKED");
  const rows = tab === "upcoming" ? upcoming : past;
  return (
    <View className="flex-1 bg-canvas">
      <View accessibilityRole="tablist" className="flex-row gap-2 px-4 pt-3">
        {TABS.map(({ id, label }) => {
          const selected = id === tab;
          return (
            <Pressable
              key={id}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              onPress={() => setTab(id)}
              className={`min-h-11 justify-center rounded-full px-4 ${selected ? "bg-selected" : "bg-surface-sunken"}`}
            >
              <Text className={`text-sm font-semibold ${selected ? "text-white" : "text-text"}`}>
                {id === "upcoming" && upcoming.length > 0 ? `${label} · ${upcoming.length}` : label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <FlatList
        data={rows}
        keyExtractor={(ride) => ride.id}
        renderItem={({ item }) => <Row ride={item} onPress={() => open(item)} />}
        contentContainerStyle={{ padding: 16, gap: 12, flexGrow: 1 }}
        refreshControl={
          <RefreshControl
            refreshing={history.isRefetching}
            onRefresh={() => {
              void history.refetch();
              void booked.refetch();
            }}
          />
        }
        ListEmptyComponent={
          tab === "upcoming" ? (
            <EmptyState title="No upcoming trips" description="Trips you book for later show up here." />
          ) : (
            <EmptyState title="No rides yet" description="Rides you take show up here." />
          )
        }
      />
    </View>
  );
}
