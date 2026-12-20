import { useMutation, useQueryClient } from "@tanstack/react-query";
import { isApiRequestError } from "@vsolve/api-client";
import { useAuthStore } from "@vsolve/mobile-core";
import { Button, Text, formatMoney } from "@vsolve/mobile-ui";
import { describeError } from "@vsolve/query/native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Animated, Pressable, ScrollView, View } from "react-native";
import MapView, { Marker } from "react-native-maps";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CustomerLoginSheet } from "@/features/session/customer-login-sheet";

import { whenLabel } from "../later";
import mapStyle from "../map-style.json";
import { limitsText } from "../parcel/model";
import { decodePolyline } from "../polyline";
import { bookRide, findOpenRide, useFareQuotes, type QuoteTrip, type RideKind } from "../queries";
import { outstationRowText } from "../outstation";
import { rentalExtraText } from "../rental";
import { pickupTripFrom, tripFrom, type TripParams } from "../trip-params";
import { useReduceMotion } from "../use-reduce-motion";
import { VEHICLES, type VehicleType } from "../vehicles";
import { DragSheet, SHEET_COLLAPSED } from "./DragSheet";
import { DrawnRoute } from "./DrawnRoute";
import { QuoteSkeleton } from "./QuoteSkeleton";

const ROUTE_BLUE = "#2563EB";

/**
 * Ask for prices again this long after they arrived. The server keeps a quote 5 minutes, so this
 * leaves a margin. Counted on the phone's own clock from the moment the answer came in, never
 * from the quote's `expires_at`: that is the server's clock, and a phone a few minutes off would
 * see every quote as already expired and ask again in a loop.
 */
const QUOTES_REFRESH_MS = 4.5 * 60 * 1000;

function minutes(seconds: number): string {
  return `${Math.max(1, Math.round(seconds / 60))} min`;
}

function km(metres: number): string {
  return `${(metres / 1000).toFixed(1)} km`;
}

/**
 * The prices for a trip, one per vehicle. For a ride the rider picks a vehicle and books it here.
 * For Pick up & Drop (`kind="PARCEL"`) each card shows the vehicle's limits and tapping one opens
 * Review, where the booking is made: there is no Book button on this screen (§5.2, item 3).
 */
export function ChooseRideScreen({ kind = "RIDE" }: { kind?: RideKind } = {}) {
  const parcel = kind === "PARCEL";
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReduceMotion();
  const queryClient = useQueryClient();
  const params = useLocalSearchParams<TripParams>();
  const { pickupLat, pickupLng, pickupLabel, dropLat, dropLng, dropLabel } = params;
  // A rental: a package in hours from a pickup, with no drop (Taxi brief §5.4).
  const rentalHours = !parcel && params.rentalHours ? Number(params.rentalHours) : undefined;
  const rental = rentalHours !== undefined;
  // Outstation: a fixed price to another city, one way or round trip (§5.5).
  const outstation = !parcel && !rental && params.outstation === "1";
  const roundTrip = outstation && params.roundTrip === "1";
  const returnAt = roundTrip ? params.returnAt : undefined;
  // The router hands back a new params object on render. Key the trip on its values, so nothing
  // below re-runs (refit the map, ask for prices) unless the trip really changed.
  const trip = useMemo<QuoteTrip | null>(
    () =>
      rental
        ? pickupTripFrom({ pickupLat, pickupLng, pickupLabel })
        : tripFrom({ pickupLat, pickupLng, pickupLabel, dropLat, dropLng, dropLabel }),
    [rental, pickupLat, pickupLng, pickupLabel, dropLat, dropLng, dropLabel],
  );
  const signedIn = useAuthStore((state) => state.status) === "signedIn";
  const [loginOpen, setLoginOpen] = useState(false);
  const [booked, setBooked] = useState(false);

  const pickupAt = parcel ? undefined : params.pickupAt;
  const quotes = useFareQuotes(trip, signedIn && !booked, rental ? "RENTAL" : outstation ? "OUTSTATION" : kind, {
    pickupAt,
    rentalHours: rentalHours as 2 | 4 | 8 | undefined,
    ...(outstation ? { roundTrip, returnAt } : {}),
  });
  const list = quotes.data?.quotes ?? [];
  // Remember the vehicle, not the quote: a fresh answer has new quote ids for the same vehicles.
  const [selectedType, setSelectedType] = useState<VehicleType | null>((params.vehicle as VehicleType | undefined) ?? null);
  const selected = list.find((q) => q.vehicle_type === selectedType) ?? list[0] ?? null;
  const route = useMemo(() => (selected ? decodePolyline(selected.route_polyline) : []), [selected]);

  const book = useMutation({
    mutationFn: (quoteId: string) => bookRide(quoteId),
    onSuccess: (ride) => {
      // The quotes are used up. Stop asking for them, and forget them so a later visit to the
      // same trip gets fresh prices.
      setBooked(true);
      queryClient.removeQueries({ queryKey: ["rides", "quotes"] });
      router.replace(`/rides/ride/${ride.id}` as never);
    },
    onError: async (error) => {
      const code = isApiRequestError(error) ? error.code : null;
      if (code === "quote_expired" || code === "quote_used") void quotes.refetch();
      if (code === "ride_already_open") {
        // A ride is already going: take the rider to it rather than refuse.
        const openId = await findOpenRide().catch(() => null);
        if (openId) router.replace(`/rides/ride/${openId}` as never);
      }
    },
  });

  const mapRef = useRef<MapView>(null);
  const pickup = trip && { latitude: Number(trip.pickup.latitude), longitude: Number(trip.pickup.longitude) };
  const drop = trip?.drop ? { latitude: Number(trip.drop.latitude), longitude: Number(trip.drop.longitude) } : null;

  // Frame the pickup and drop as soon as the map is ready, and the whole route once it arrives.
  // Only then: any other re-render must leave the rider's own zoom and pan alone.
  const [mapReady, setMapReady] = useState(false);
  const hasRoute = route.length > 0;
  const tripKey = trip
    ? `${trip.pickup.latitude},${trip.pickup.longitude},${trip.drop?.latitude},${trip.drop?.longitude}`
    : "";
  useEffect(() => {
    if (!mapReady) return;
    const points = hasRoute ? route : [pickup, drop].filter((p) => p !== null);
    if (points.length < 2) return;
    mapRef.current?.fitToCoordinates(points, {
      // Keep the route clear of the collapsed sheet at the bottom.
      edgePadding: { top: 60, right: 40, bottom: SHEET_COLLAPSED + 40, left: 40 },
      animated: !reduceMotion,
    });
    // `route`, `pickup` and `drop` are rebuilt on every render; `tripKey` and `hasRoute` say when
    // they really changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapReady, hasRoute, tripKey]);

  // A quote lives five minutes on the server. Ask again before it ends, so the rider never sees a
  // price that can no longer be booked. One timer per answer: it restarts only when new prices
  // arrive, and prices that were kept from an earlier visit are asked for once, not repeatedly.
  const answeredAt = quotes.dataUpdatedAt;
  const hasPrices = list.length > 0;
  const { refetch } = quotes;
  useEffect(() => {
    if (!hasPrices) return;
    const wait = Math.max(0, answeredAt + QUOTES_REFRESH_MS - Date.now());
    const timer = setTimeout(() => void refetch(), wait);
    return () => clearTimeout(timer);
  }, [hasPrices, answeredAt, refetch]);

  const footer =
    trip && signedIn && !quotes.isPending && !quotes.isError ? (
      <>
        {rental && selected ? (
          <View className="items-center">
            <Text className="text-center text-xs font-semibold text-slate-700">{rentalExtraText(selected)}</Text>
            <Text className="text-center text-xs text-slate-500">Stop as many times as you like.</Text>
          </View>
        ) : null}
        {outstation ? (
          <View className="items-center">
            <Text className="text-center text-xs text-slate-500">
              Fixed price. Driver allowance included. Tolls, parking and permit paid by you on the way.
            </Text>
            {selected?.min_km_per_day != null ? (
              // The card's own daily minimum (Taxi brief §5), sent with each round-trip quote.
              <Text className="text-center text-xs text-slate-500">At least {selected.min_km_per_day} km a day.</Text>
            ) : null}
          </View>
        ) : null}
        {!parcel && !rental && !outstation ? (
          <Text className="text-center text-xs text-slate-500">Tolls, parking and airport entry are paid by you.</Text>
        ) : null}
        {book.isError ? (
          <Text accessibilityRole="alert" className="mt-1 text-center text-sm text-red-600">
            {bookingErrorText(book.error)}
          </Text>
        ) : null}
        {selected && !parcel ? (
          <Button size="lg" block className="mt-1" loading={book.isPending} onPress={() => book.mutate(selected.id)}>
            {`Book ${VEHICLES[selected.vehicle_type].name} · ${formatMoney(selected.fare_paise)}`}
          </Button>
        ) : null}
      </>
    ) : null;

  return (
    <View className="flex-1 bg-canvas">
      <MapView
        ref={mapRef}
        style={{ flex: 1 }}
        onMapReady={() => setMapReady(true)}
        userInterfaceStyle="light"
        customMapStyle={mapStyle}
        initialRegion={pickup ? { ...pickup, latitudeDelta: 0.05, longitudeDelta: 0.05 } : undefined}
      >
        {pickup && <Marker coordinate={pickup} title="Pickup" pinColor="green" />}
        {drop && <Marker coordinate={drop} title="Drop" pinColor="red" />}
        {route.length > 1 && (
          <DrawnRoute
            key={`${route.length}:${route[0]?.latitude}:${route[route.length - 1]?.longitude}`}
            coordinates={route}
            color={ROUTE_BLUE}
            reduceMotion={reduceMotion}
          />
        )}
      </MapView>
      {outstation || pickupAt ? (
        <View className="absolute left-3 top-3 rounded-full bg-surface px-3 py-1.5 shadow">
          <Text className="text-sm font-semibold text-text">
            {outstation
              ? `Leave · ${pickupAt ? whenLabel(new Date(pickupAt)) : "Now"}${
                  returnAt ? ` · Return · ${whenLabel(new Date(returnAt))}` : ""
                }`
              : `Later · ${whenLabel(new Date(pickupAt as string))}`}
          </Text>
        </View>
      ) : null}

      <DragSheet reduceMotion={reduceMotion} bottomInset={insets.bottom} footer={footer}>
        {trip === null ? (
          <Message text="Trip details are missing. Go back and choose your pickup and drop.">
            <Button onPress={() => router.back()}>Back</Button>
          </Message>
        ) : !signedIn ? (
          <Message text="Log in to see prices for this trip.">
            <Button onPress={() => setLoginOpen(true)}>Log in</Button>
          </Message>
        ) : quotes.isPending ? (
          <QuoteSkeleton reduceMotion={reduceMotion} />
        ) : quotes.isError ? (
          <QuoteError
            key={quotes.errorUpdatedAt}
            error={quotes.error}
            busy={quotes.isFetching}
            onRetry={() => void refetch()}
            onChangePickup={() => router.back()}
            product={parcel ? "Pick up & Drop" : "Rides"}
          />
        ) : (
          <ScrollView>
            {list.map((quote) => {
              const vehicle = VEHICLES[quote.vehicle_type];
              const Icon = vehicle.icon;
              const active = quote.id === selected?.id;
              return (
                <Pressable
                  key={quote.id}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: active }}
                  onPress={() => {
                    setSelectedType(quote.vehicle_type);
                    if (parcel) {
                      router.push({ pathname: "/rides/parcel/review", params: { ...params, vehicle: quote.vehicle_type } } as never);
                    }
                  }}
                  className={`mb-1.5 flex-row items-center gap-3 rounded-xl border px-3 py-2 ${
                    active ? "border-blue-600 bg-blue-50" : "border-line bg-surface"
                  }`}
                >
                  <SelectedPop active={active} reduceMotion={reduceMotion}>
                    <View className="h-9 w-9 items-center justify-center rounded-full bg-slate-100">
                      <Icon size={26} />
                    </View>
                  </SelectedPop>
                  <View className="flex-1">
                    <Text className="text-sm font-semibold text-slate-900">{vehicle.name}</Text>
                    {parcel ? <Text className="text-xs font-semibold text-slate-700">{limitsText(quote)}</Text> : null}
                    <Text className="text-xs text-slate-500">
                      {rental
                        ? `${quote.rental_hours} h · ${quote.included_km} km`
                        : outstation
                          ? (outstationRowText(quote) ?? "")
                          : `${minutes(quote.duration_s)} · ${km(quote.distance_m)}`}
                    </Text>
                  </View>
                  <Text className="text-base font-bold text-slate-900">{formatMoney(quote.fare_paise)}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        )}
      </DragSheet>

      <CustomerLoginSheet open={loginOpen} onOpenChange={setLoginOpen} />
    </View>
  );
}

/** The chosen vehicle's icon gives a small pop when it is picked. */
function SelectedPop({
  active,
  reduceMotion,
  children,
}: {
  active: boolean;
  reduceMotion: boolean;
  children: React.ReactNode;
}) {
  const [scale] = useState(() => new Animated.Value(active ? 1.15 : 1));
  useEffect(() => {
    const to = active ? 1.15 : 1;
    if (reduceMotion) scale.setValue(to);
    else Animated.spring(scale, { toValue: to, friction: 4, useNativeDriver: true }).start();
  }, [active, reduceMotion, scale]);
  return <Animated.View style={{ transform: [{ scale }] }}>{children}</Animated.View>;
}

function bookingErrorText(error: unknown): string {
  const code = isApiRequestError(error) ? error.code : null;
  if (code === "quote_expired" || code === "quote_used") return "Prices changed. Check the new price and book again.";
  if (code === "ride_already_open") return "You already have a ride going.";
  if (code === "vehicle_unavailable") return "This vehicle can't be booked here right now. Choose another.";
  if (code === "too_many_booked") return "You have the most booked trips allowed. Cancel one to book another.";
  return describeError(error, "mutation").message;
}

export function Message({ text, children }: { text: string; children: React.ReactNode }) {
  return (
    <View className="items-center gap-4 py-6">
      <Text className="text-center text-sm text-slate-700">{text}</Text>
      {children}
    </View>
  );
}

/** Seconds the server asks us to wait, from a throttled (429) answer; 0 for any other error. */
function throttleWait(error: unknown): number {
  if (!isApiRequestError(error) || error.status !== 429) return 0;
  const details = error.details as { retry_after_seconds?: unknown } | null;
  return typeof details?.retry_after_seconds === "number" ? details.retry_after_seconds : 0;
}

/** Counts down from `seconds`, once a second. The error card is keyed per failure, so it restarts. */
function useCountdown(seconds: number): number {
  const [left, setLeft] = useState(seconds);
  useEffect(() => {
    if (seconds <= 0) return;
    const timer = setInterval(() => setLeft((n) => Math.max(0, n - 1)), 1000);
    return () => clearInterval(timer);
  }, [seconds]);
  return left;
}

export function QuoteError({
  error,
  busy,
  onRetry,
  onChangePickup,
  product = "Rides",
}: {
  error: unknown;
  busy: boolean;
  onRetry: () => void;
  onChangePickup: () => void;
  product?: string;
}) {
  const wait = throttleWait(error);
  const left = useCountdown(wait);
  const code = isApiRequestError(error) ? error.code : null;
  if (code === "area_not_served") {
    return (
      <Message text={`${product} isn't available here yet.`}>
        <Button onPress={onChangePickup}>Change pickup</Button>
      </Message>
    );
  }
  if (code === "outstation_too_short") {
    return (
      <Message text="For trips under 40 km, use Ride.">
        <Button onPress={onChangePickup}>Change drop</Button>
      </Message>
    );
  }
  if (code === "invalid_return_time") {
    return (
      <Message text="Choose a return time after pickup, within 7 days.">
        <Button onPress={onChangePickup}>Change return</Button>
      </Message>
    );
  }
  if (code === "rental_package_unavailable") {
    return (
      <Message text="This package isn't offered here. Choose another.">
        <Button onPress={onChangePickup}>Choose another</Button>
      </Message>
    );
  }
  if (code === "invalid_pickup_time") {
    return (
      <Message text="Choose a later pickup time.">
        <Button onPress={onChangePickup}>Change time</Button>
      </Message>
    );
  }
  if (wait > 0) {
    return (
      <Message
        text={
          left > 0
            ? `Too many price checks in a short time. You can try again in ${left} s.`
            : "You can try again now."
        }
      >
        <Button disabled={left > 0 || busy} onPress={onRetry}>
          Try again
        </Button>
      </Message>
    );
  }
  const text =
    code === "routing_unavailable"
      ? "We couldn't work out this trip right now."
      : describeError(error, "read").message;
  return (
    <Message text={text}>
      <Button disabled={busy} onPress={onRetry}>
        Try again
      </Button>
    </Message>
  );
}
