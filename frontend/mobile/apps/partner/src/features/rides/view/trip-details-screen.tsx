import { ActionBar, AppHeader, Button, EmptyState, ErrorState, PALETTE, Screen, Text, formatMoney, useT } from "@vsolve/mobile-ui";
import { describeError } from "@vsolve/query/native";
import { useRouter } from "expo-router";
import { MapPin } from "lucide-react-native";
import { useMemo, type ReactNode } from "react";
import { ActivityIndicator, Image, View, useWindowDimensions } from "react-native";
import MapView, { Marker, Polyline } from "react-native-maps";

import { isInAppMapAvailable } from "@/features/work/route";

import { ART_RATIO, tripArt } from "../art";
import mapStyle from "../map-style.json";
import { decodePolyline, routeRegion } from "../polyline";
import { useCaptainHistory, type RideHistoryRow } from "../queries";
import { Panel, Places, vehicleLabel } from "./captain-kit";
import { useTripDate } from "./ride-history";
import { EARNING_STATES, StateTag, Stars, useTripName } from "./trip-parts";

/** The trip's route on a still map: the pickup's green ring, the drop's orange square. */
function RouteMap({ polyline, height }: { polyline: string; height: number }) {
  const route = useMemo(() => decodePolyline(polyline), [polyline]);
  // No route, or a build that cannot draw maps (a browser; Android without the Maps key).
  if (route.length < 2 || !isInAppMapAvailable()) {
    return (
      <View style={{ height }} className="items-center justify-center bg-info-surface">
        <MapPin size={64} strokeWidth={1.25} color={PALETTE.navy[700]} />
      </View>
    );
  }
  const start = route[0]!;
  const end = route[route.length - 1]!;
  return (
    <View pointerEvents="none" style={{ height }} className="bg-surface-sunken" accessibilityElementsHidden>
      <MapView
        liteMode
        style={{ flex: 1 }}
        initialRegion={routeRegion(route) ?? undefined}
        scrollEnabled={false}
        zoomEnabled={false}
        rotateEnabled={false}
        pitchEnabled={false}
        toolbarEnabled={false}
        userInterfaceStyle="light"
        customMapStyle={mapStyle}
      >
        <Polyline coordinates={route} strokeColor={PALETTE.navy[700]} strokeWidth={4} />
        <Marker coordinate={start} anchor={{ x: 0.5, y: 0.5 }}>
          <View className="h-5 w-5 rounded-full border-4 border-success bg-surface" />
        </Marker>
        <Marker coordinate={end} anchor={{ x: 0.5, y: 0.5 }}>
          <View className="h-5 w-5 rounded-md border-2 border-white bg-action" />
        </Marker>
      </MapView>
    </View>
  );
}

function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View className="flex-row items-center justify-between gap-3">
      <Text className="text-sm text-text-secondary">{label}</Text>
      {typeof children === "string" ? <Text className="text-base font-bold text-text">{children}</Text> : children}
    </View>
  );
}

function Details({ trip }: { trip: RideHistoryRow }) {
  const t = useT();
  const tripName = useTripName();
  const tripDate = useTripDate();
  const { width } = useWindowDimensions();
  const rental = trip.kind === "RENTAL";
  const earned = EARNING_STATES.includes(trip.state);
  return (
    <View>
      <RouteMap polyline={trip.route_polyline} height={Math.round(width * 0.56)} />
      <View className="gap-4 px-4 py-4">
        <View className="flex-row items-center justify-between gap-3">
          <View className="min-w-0 flex-1 flex-row items-center gap-3">
            <Image source={tripArt(trip)} resizeMode="contain" style={{ width: 58, height: 58 / ART_RATIO }} />
            <View className="min-w-0 flex-1">
              <Text accessibilityRole="header" className="text-xl font-extrabold text-text">
                {tripName(trip)}
              </Text>
              <Text className="text-sm text-text-muted">{tripDate(trip.created_at)}</Text>
            </View>
          </View>
          <StateTag trip={trip} />
        </View>
        <Places
          lines={2}
          pickup={trip.pickup_address}
          drop={rental ? t("rides.home.pickupOnly", { hours: trip.rental_hours ?? 0 }) : trip.drop_address}
        />
        <Panel className="gap-3.5">
          <Line label={t("rides.home.earned")}>
            {earned ? (
              <Text className="text-xl font-extrabold text-text">{formatMoney(trip.earned_paise)}</Text>
            ) : (
              <Text className="text-sm text-text-muted">{t("rides.details.noEarnings")}</Text>
            )}
          </Line>
          {trip.rider_first_name ? <Line label={t("rides.details.rider")}>{trip.rider_first_name}</Line> : null}
          {trip.rating_received != null ? (
            <Line label={t("rides.details.rating")}>
              <Stars count={trip.rating_received} all />
            </Line>
          ) : null}
          <Line label={t("rides.details.vehicle")}>{vehicleLabel(t, trip.vehicle_type)}</Line>
        </Panel>
      </View>
    </View>
  );
}

/**
 * One past trip, from the Rides list (Partner-Captain-Premium-V3.html "Trip details"): the route,
 * what it earned, the rider and their stars. Read from the list the captain just saw, so it opens
 * at once.
 */
export function TripDetailsScreen({ id }: { id: string }) {
  const t = useT();
  const router = useRouter();
  const history = useCaptainHistory();
  const back = () => (router.canGoBack() ? router.back() : router.replace("/rides/history"));
  const trip = history.data?.results.find((row) => row.id === id);
  return (
    <Screen
      scroll
      contentClassName="pb-6"
      header={<AppHeader title={t("rides.details.title")} onBack={back} backLabel={t("rides.details.back")} />}
      footer={
        <ActionBar>
          <Button size="lg" block onPress={back}>
            {t("rides.details.back")}
          </Button>
        </ActionBar>
      }
    >
      {history.isPending ? (
        <View className="items-center py-16">
          <ActivityIndicator color={PALETTE.navy[700]} />
        </View>
      ) : history.isError ? (
        <ErrorState
          title={t("rides.history.loadFailed")}
          message={describeError(history.error).message}
          actionLabel={t("common.tryAgain")}
          onAction={() => void history.refetch()}
        />
      ) : trip ? (
        <Details trip={trip} />
      ) : (
        <EmptyState title={t("rides.details.missing")} description={t("rides.details.missingHint")} />
      )}
    </Screen>
  );
}
