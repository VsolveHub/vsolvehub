import { EmptyState, ErrorState, Text, formatMoney } from "@vsolve/mobile-ui";
import { describeError } from "@vsolve/query/native";
import { useQueryClient } from "@tanstack/react-query";
import { ActivityIndicator, FlatList, RefreshControl, View } from "react-native";

import { parcelStateLabel } from "../model/parcel-trip";
import { useCaptainHistory, useEarnings, type RideHistoryRow } from "../queries";
import { TripThumb } from "./trip-thumb";

const STATE_LABEL: Record<string, string> = {
  SEARCHING: "Searching",
  CAPTAIN_ASSIGNED: "On the way",
  CAPTAIN_ARRIVED: "At pickup",
  IN_TRIP: "In trip",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
  NO_CAPTAIN_FOUND: "No captain",
  RETURNING: "Returning",
  RETURNED: "Returned",
};

const EARNING_STATES = ["COMPLETED", "RETURNED"];

function Row({ ride }: { ride: RideHistoryRow }) {
  const parcel = ride.kind === "PARCEL";
  // A parcel is "Delivered" or "Returned" where a ride is "Completed".
  const label = (parcel ? parcelStateLabel(ride.state) : null) ?? STATE_LABEL[ride.state] ?? ride.state;
  const earned = EARNING_STATES.includes(ride.state);
  const who = [
    ride.rider_first_name || null,
    ride.rating_received != null ? `★ ${ride.rating_received}` : null,
  ].filter(Boolean);
  return (
    <View className="rounded-2xl bg-surface p-4 gap-2">
      <TripThumb polyline={ride.route_polyline} />
      {parcel ? <Text className="text-xs font-semibold uppercase text-[#c25600]">Pick up &amp; Drop</Text> : null}
      <View className="flex-row justify-between">
        <Text className="text-sm font-semibold text-text">{label}</Text>
        {earned ? <Text className="text-sm font-bold text-text">{formatMoney(ride.earned_paise)}</Text> : null}
      </View>
      <Text className="text-sm text-text" numberOfLines={1}>
        {ride.pickup_address} → {ride.drop_address}
      </Text>
      <Text className="text-xs text-text-muted">
        {[
          new Date(ride.created_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }),
          ...who,
        ].join(" · ")}
      </Text>
    </View>
  );
}

/** Today's and this week's totals: the same numbers as the Earnings card in Wallet. */
function Totals() {
  const today = useEarnings("today");
  const week = useEarnings("week");
  return (
    <View className="gap-2">
      <View className="flex-row gap-3">
        {[
          ["Today", today],
          ["This week", week],
        ].map(([title, query]) => {
          const earnings = (query as typeof today).data;
          return (
            <View key={title as string} className="flex-1 rounded-2xl bg-surface p-4">
              <Text className="text-xs font-semibold uppercase text-text-muted">{title as string}</Text>
              <Text className="text-xl font-extrabold text-text">
                {earnings ? formatMoney(earnings.earned_paise) : "—"}
              </Text>
              <Text className="text-xs text-text-muted">{earnings ? `${earnings.rides} trips` : " "}</Text>
            </View>
          );
        })}
      </View>
      {today.isError || week.isError ? (
        <Text className="text-xs text-danger">{"Couldn't load your totals. Pull to refresh."}</Text>
      ) : null}
    </View>
  );
}

/** The captain's trips, newest first, with the day's and week's totals above. */
export function RideHistory() {
  const history = useCaptainHistory();
  const queryClient = useQueryClient();

  if (history.isPending) {
    return (
      <View className="flex-1 items-center justify-center">
        <ActivityIndicator />
      </View>
    );
  }
  if (history.isError) {
    return (
      <ErrorState
        title="We couldn't load your trips"
        message={describeError(history.error).message}
        actionLabel="Try again"
        onAction={() => void history.refetch()}
      />
    );
  }
  return (
    <FlatList
      data={history.data.results}
      keyExtractor={(ride) => ride.id}
      renderItem={({ item }) => <Row ride={item} />}
      ListHeaderComponent={<Totals />}
      contentContainerStyle={{ padding: 16, gap: 12, flexGrow: 1 }}
      refreshControl={
        <RefreshControl
          refreshing={history.isRefetching}
          onRefresh={() => {
            void history.refetch();
            void queryClient.invalidateQueries({ queryKey: ["rides", "earnings"] });
          }}
        />
      }
      ListEmptyComponent={<EmptyState title="No trips yet" description="Trips you drive show up here." />}
    />
  );
}
