import { EmptyState, ErrorState, PALETTE, Text, cn, formatMoney, useT, useTranslator } from "@vsolve/mobile-ui";
import { describeError } from "@vsolve/query/native";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { CalendarDays, ChevronRight, Sun } from "lucide-react-native";
import { ActivityIndicator, FlatList, Image, Pressable, RefreshControl, View } from "react-native";

import { ART_RATIO, tripArt } from "../art";
import { useCaptainHistory, useEarnings, type RideHistoryRow } from "../queries";
import { whenText } from "../when";
import { FailLine, NightPanel, Panel, Places } from "./captain-kit";
import { EARNING_STATES, LIVE_STATES, RouteSketch, StateTag, Stars, useTripName } from "./trip-parts";

/** "Today, 9:12 AM" or "27 Dec, 8:05 PM". */
export function useTripDate() {
  const t = useT();
  const { locale } = useTranslator();
  return (iso: string) => {
    const text = whenText(iso, new Date(), t, locale);
    return text.charAt(0).toUpperCase() + text.slice(1);
  };
}

/** One trip in the list (the preview's `.record`); a trip still on opens the trip screen. */
function TripRecord({ trip }: { trip: RideHistoryRow }) {
  const t = useT();
  const router = useRouter();
  const tripName = useTripName();
  const tripDate = useTripDate();
  const parcel = trip.kind === "PARCEL";
  const rental = trip.kind === "RENTAL";
  const earned = EARNING_STATES.includes(trip.state);
  const live = LIVE_STATES.includes(trip.state);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={live ? t("rides.history.openTrip") : t("rides.history.openDetails")}
      onPress={() =>
        router.push(live ? "/rides/trip" : { pathname: "/rides/trip-details", params: { id: trip.id } })
      }
      className="active:opacity-90"
    >
      <Panel className="gap-3.5">
        <View className="flex-row items-center justify-between gap-3">
          <View className="min-w-0 flex-1 flex-row items-center gap-3">
            <Image
              source={tripArt(trip)}
              resizeMode="contain"
              style={{ width: 46, height: 46 / ART_RATIO }}
              accessibilityIgnoresInvertColors
            />
            <View className="min-w-0 flex-1">
              <Text className={cn("text-base font-extrabold", parcel ? "text-signal-700" : "text-text")}>
                {tripName(trip)}
              </Text>
              <Text className="text-sm text-text-muted">{tripDate(trip.created_at)}</Text>
            </View>
          </View>
          {earned ? (
            <View className="items-end">
              <Text className="text-lg font-extrabold text-text">{formatMoney(trip.earned_paise)}</Text>
              <Text className="text-xs text-text-muted">{t("rides.home.earned")}</Text>
            </View>
          ) : null}
        </View>
        <View className="flex-row items-center gap-3">
          <View className="min-w-0 flex-1">
            <Places
              bare
              labels={false}
              pickup={trip.pickup_address}
              drop={rental ? t("rides.home.pickupOnly", { hours: trip.rental_hours ?? 0 }) : trip.drop_address}
            />
          </View>
          <RouteSketch polyline={trip.route_polyline} single={rental} />
        </View>
        <View className="flex-row items-center justify-between gap-3 border-t border-line pt-2.5">
          <StateTag trip={trip} />
          <View className="flex-row items-center gap-2">
            {trip.rider_first_name ? <Text className="text-sm text-text-secondary">{trip.rider_first_name}</Text> : null}
            {trip.rating_received != null ? <Stars count={trip.rating_received} /> : null}
            <ChevronRight size={18} color={PALETTE.warm[500]} />
          </View>
        </View>
      </Panel>
    </Pressable>
  );
}

/** Today's and this week's totals: the same numbers as the Earnings card in Wallet. */
function Totals() {
  const t = useT();
  const today = useEarnings("today");
  const week = useEarnings("week");
  const tiles = [
    { title: t("rides.home.today"), query: today, icon: Sun, night: true },
    { title: t("rides.history.week"), query: week, icon: CalendarDays, night: false },
  ];
  return (
    <View className="gap-3">
      <View className="flex-row gap-3">
        {tiles.map(({ title, query, icon: Icon, night }) => {
          const Box = night ? NightPanel : Panel;
          const data = query.data;
          return (
            <Box key={title} className="flex-1 gap-1">
              <View className="mb-1 flex-row items-center gap-1.5">
                <Icon size={17} strokeWidth={2.2} color={night ? PALETTE.signal[300] : PALETTE.signal[700]} />
                <Text className={cn("text-sm font-bold", night ? "text-white" : "text-text")}>{title}</Text>
              </View>
              <Text className={cn("text-2xl font-extrabold", night ? "text-white" : "text-text")}>
                {data ? formatMoney(data.earned_paise) : "—"}
              </Text>
              <Text className={cn("text-xs", night ? "text-navy-100" : "text-text-muted")}>
                {data ? t("rides.history.trips", { count: data.rides }) : t("rides.history.noCount")}
              </Text>
            </Box>
          );
        })}
      </View>
      {today.isError || week.isError ? <FailLine>{t("rides.history.totalsFailed")}</FailLine> : null}
    </View>
  );
}

/** The captain's trips, newest first, with the day's and week's totals above. */
export function RideHistory() {
  const t = useT();
  const history = useCaptainHistory();
  const queryClient = useQueryClient();

  if (history.isPending) {
    return (
      <View className="flex-1 items-center justify-center gap-3 bg-canvas">
        <ActivityIndicator color={PALETTE.navy[700]} />
        <Text className="text-sm font-semibold text-text-muted">{t("rides.history.loading")}</Text>
      </View>
    );
  }
  if (history.isError) {
    return (
      <ErrorState
        title={t("rides.history.loadFailed")}
        message={describeError(history.error).message}
        actionLabel={t("common.tryAgain")}
        onAction={() => void history.refetch()}
      />
    );
  }
  const trips = history.data.results;
  return (
    <FlatList
      className="flex-1 bg-canvas"
      data={trips}
      keyExtractor={(trip) => trip.id}
      renderItem={({ item }) => <TripRecord trip={item} />}
      ListHeaderComponent={
        <View className="gap-4">
          <Totals />
          {trips.length > 0 ? (
            <Text accessibilityRole="header" className="text-base font-extrabold text-text">
              {t("rides.history.recent")}
            </Text>
          ) : null}
        </View>
      }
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
      ListEmptyComponent={
        <View className="flex-1 justify-center">
          <EmptyState title={t("rides.history.empty")} description={t("rides.history.emptyHint")} />
        </View>
      }
    />
  );
}
