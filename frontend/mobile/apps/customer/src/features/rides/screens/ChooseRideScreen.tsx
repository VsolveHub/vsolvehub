import { useMutation, useQueryClient } from "@tanstack/react-query";
import { isApiRequestError } from "@vsolve/api-client";
import { useAuthStore } from "@vsolve/mobile-core";
import { COLOR_TOKENS, PALETTE, Text, formatMoney } from "@vsolve/mobile-ui";
import { describeError } from "@vsolve/query/native";
import { Image } from "expo-image";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ChevronDown, ChevronUp, Clock, Info, Package, Pencil, UserRound } from "lucide-react-native";
import { useEffect, useMemo, useRef, useState } from "react";
import { Animated, Pressable, ScrollView, View } from "react-native";
import MapView, { Marker } from "react-native-maps";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { MainButton } from "@/features/pickup-drop";
import { CustomerLoginSheet } from "@/features/session/customer-login-sheet";

import { placeParts } from "../place-parts";
import { ART_RATIO, VEHICLE_ART } from "../art";
import { goBackOr } from "../go-back";
import { whenLabel } from "../later";
import { LineClamp } from "../line-clamp";
import mapStyle from "../map-style.json";
import { GuidelinesSheet } from "../parcel/GuidelinesSheet";
import { limitsText } from "../parcel/model";
import { decodePolyline } from "../polyline";
import { bookRide, findOpenRide, useAvailability, useFareQuotes, type QuoteTrip, type RideKind } from "../queries";
import { outstationRowText } from "../outstation";
import { rentalExtraText } from "../rental";
import { pickupTripFrom, tripFrom, type TripParams } from "../trip-params";
import { useReduceMotion } from "../use-reduce-motion";
import { VEHICLES, type VehicleType } from "../vehicles";
import { DragSheet, SHEET_COLLAPSED } from "./DragSheet";
import { DrawnRoute } from "./DrawnRoute";
import { QuoteSkeleton } from "./QuoteSkeleton";

// The preview's ink route on a white road edge, a green pickup and an orange drop.
const ROUTE_INK = PALETTE.navy[800];
const ROUTE_EDGE = PALETTE.warm[0];

/** The preview shows three vehicles, then "Show N more vehicles". */
const FIRST_VEHICLES = 3;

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

/** "Forum Mall, Koramangala" -> "Forum Mall", for the route line at the top of the sheet. */
function placeName(label: string | undefined): string {
  return placeParts(label ?? "").name;
}

/**
 * The prices for a trip, one per vehicle, in the preview's look (docs/rides-v3/DECISIONS.md).
 * For a ride the rider picks a vehicle and books it here. For Pick up & Drop (`kind="PARCEL"`)
 * each card shows the vehicle's limits and tapping one opens Review, where the booking is made:
 * there is no Book button on this screen (§5.2, item 3).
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
  const [guideOpen, setGuideOpen] = useState(false);
  const [booked, setBooked] = useState(false);

  const pickupAt = parcel ? undefined : params.pickupAt;
  // Back to the search. Opened by its address, with no search before it, it opens one with this
  // pickup, on this kind of trip.
  const changeRoute = () =>
    goBackOr(router, {
      pathname: parcel ? "/rides/parcel" : "/rides",
      params: {
        ...(pickupLat && pickupLng && pickupLabel ? { pickupLat, pickupLng, pickupLabel } : {}),
        ...(rental ? { tab: "RENTAL" } : outstation ? { tab: "OUTSTATION" } : {}),
        ...(pickupAt ? { pickupAt } : {}),
      },
    } as never);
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
  // Three vehicles first; all of them when the rider asks, or when the chosen one is further down.
  const [showAll, setShowAll] = useState(false);
  const selectedIndex = selected ? list.indexOf(selected) : -1;
  const allShown = parcel || showAll || selectedIndex >= FIRST_VEHICLES || list.length <= FIRST_VEHICLES;
  const shown = allShown ? list : list.slice(0, FIRST_VEHICLES);

  const pickup = trip && { latitude: Number(trip.pickup.latitude), longitude: Number(trip.pickup.longitude) };
  const drop = trip?.drop ? { latitude: Number(trip.drop.latitude), longitude: Number(trip.drop.longitude) } : null;
  // The package guidelines are the server's for this pickup (Pick up & Drop only).
  const availability = useAvailability(parcel ? pickup : null);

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

  const vehicleNames = list.map((quote) => VEHICLES[quote.vehicle_type].name);

  const footer = !trip ? null : !signedIn ? (
    <MainButton onPress={() => setLoginOpen(true)}>
      Log in to continue
    </MainButton>
  ) : !quotes.isPending && !quotes.isError ? (
    <View className="gap-1">
      {rental && selected ? (
        <View className="items-center">
          <Text className="text-center text-xs font-semibold text-text-secondary">{rentalExtraText(selected)}</Text>
          <Text className="text-center text-xs text-text-muted">Stop as many times as you like.</Text>
        </View>
      ) : null}
      {outstation ? (
        <View className="items-center">
          <Text className="text-center text-xs text-text-muted">
            Fixed price. Driver allowance included. Tolls, parking and permit paid by you on the way.
          </Text>
          {selected?.min_km_per_day != null ? (
            // The card's own daily minimum (Taxi brief §5), sent with each round-trip quote.
            <Text className="text-center text-xs text-text-muted">At least {selected.min_km_per_day} km a day.</Text>
          ) : null}
        </View>
      ) : null}
      {!parcel && !rental && !outstation ? (
        <Text className="text-center text-xs text-text-muted">Tolls, parking and airport entry are paid by you.</Text>
      ) : null}
      {parcel && vehicleNames.length > 0 ? (
        <Text className="text-center text-xs text-text-muted">
          {`Select ${vehicleNames.join(" or ")} to review your parcel.`}
        </Text>
      ) : null}
      {book.isError ? (
        <Text accessibilityRole="alert" className="text-center text-sm text-danger-text">
          {bookingErrorText(book.error)}
        </Text>
      ) : null}
      {selected && !parcel ? (
        <MainButton
          className="mt-1"
          loading={book.isPending}
          onPress={() => book.mutate(selected.id)}
        >
          {`Book ${VEHICLES[selected.vehicle_type].name} · ${formatMoney(selected.fare_paise)}`}
        </MainButton>
      ) : null}
    </View>
  ) : null;

  const when = outstation
    ? `Leave · ${pickupAt ? whenLabel(new Date(pickupAt)) : "Now"}${returnAt ? ` · Return · ${whenLabel(new Date(returnAt))}` : ""}`
    : pickupAt
      ? `Later · ${whenLabel(new Date(pickupAt))}`
      : null;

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
        {route.length > 1 && (
          <DrawnRoute
            key={`${route.length}:${route[0]?.latitude}:${route[route.length - 1]?.longitude}`}
            coordinates={route}
            color={ROUTE_INK}
            casing={ROUTE_EDGE}
            reduceMotion={reduceMotion}
          />
        )}
        {pickup && <Marker coordinate={pickup} title="Pickup" pinColor={COLOR_TOKENS.success} />}
        {drop && <Marker coordinate={drop} title="Drop" pinColor={COLOR_TOKENS.action} />}
      </MapView>
      {when ? (
        <View className="absolute left-3 top-3 flex-row items-center gap-1.5 rounded-full bg-surface px-3 py-1.5 shadow-md">
          <Clock size={14} color={COLOR_TOKENS.action} />
          <Text className="text-sm font-bold text-text">{when}</Text>
        </View>
      ) : null}

      <DragSheet reduceMotion={reduceMotion} bottomInset={insets.bottom} footer={footer}>
        {trip ? (
          <>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Change route"
              onPress={changeRoute}
              className="min-h-touch flex-row items-center gap-3 pb-2 active:opacity-70"
            >
              <View className="flex-1">
                <LineClamp className="text-base font-bold text-text">
                  {rental
                    ? `${placeName(trip.pickup.address)} · ${rentalHours} h`
                    : `${placeName(trip.pickup.address)} → ${placeName(trip.drop?.address)}`}
                </LineClamp>
                <Text className="text-sm text-text-muted">{pickupAt ? whenLabel(new Date(pickupAt)) : "Pickup now"}</Text>
                {rental && selected?.included_km != null ? (
                  <View className="mt-1 flex-row items-center gap-1.5 self-start rounded-full bg-action-surface px-2.5 py-1">
                    <Clock size={13} color={COLOR_TOKENS.action} />
                    <Text className="text-xs font-bold text-action-strong">
                      {`Rental · ${selected.included_km} km included`}
                    </Text>
                  </View>
                ) : null}
              </View>
              <Pencil size={18} color={COLOR_TOKENS.textMuted} />
            </Pressable>
            <View className="mb-2 h-px bg-line" />
          </>
        ) : null}

        {trip === null ? (
          <Message text="Trip details are missing. Go back and choose your pickup and drop.">
            <MainButton onPress={changeRoute}>
              Back
            </MainButton>
          </Message>
        ) : !signedIn ? (
          <View className="items-center gap-2 px-2 py-3">
            <View className="h-14 w-14 items-center justify-center rounded-full bg-info-surface">
              <UserRound size={26} color={COLOR_TOKENS.textLink} />
            </View>
            <Text className="text-center text-lg font-extrabold text-text">Log in to see fares</Text>
            <Text className="text-center text-sm text-text-muted">Keep your route and continue with your mobile number.</Text>
          </View>
        ) : quotes.isPending ? (
          <View className="gap-2">
            <Text className="text-sm font-bold text-text-muted">Finding prices…</Text>
            <QuoteSkeleton reduceMotion={reduceMotion} />
          </View>
        ) : quotes.isError ? (
          <QuoteError
            key={quotes.errorUpdatedAt}
            error={quotes.error}
            busy={quotes.isFetching}
            onRetry={() => void refetch()}
            onChangePickup={changeRoute}
            product={parcel ? "Pick up & Drop" : "Rides"}
          />
        ) : (
          <ScrollView>
            <View className="gap-1.5">
              {shown.map((quote) => {
                const vehicle = VEHICLES[quote.vehicle_type];
                const Icon = vehicle.icon;
                const active = quote.id === selected?.id;
                return (
                  <Pressable
                    key={quote.id}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: active }}
                    accessibilityLabel={`${vehicle.name}, ${formatMoney(quote.fare_paise)}`}
                    onPress={() => {
                      setSelectedType(quote.vehicle_type);
                      if (parcel) {
                        router.push({ pathname: "/rides/parcel/review", params: { ...params, vehicle: quote.vehicle_type } } as never);
                      }
                    }}
                    className={`min-h-touch-lg flex-row items-center gap-3 rounded-2xl border px-3 py-2 ${
                      active ? "border-action bg-action-surface" : "border-transparent bg-surface"
                    }`}
                  >
                    <SelectedPop active={active} reduceMotion={reduceMotion}>
                      {/* No Tempo Traveller picture yet (art.ts): it keeps its drawn icon. */}
                      {quote.vehicle_type === "TEMPO" ? (
                        <View className="h-12 w-16 items-center justify-center">
                          <Icon size={34} />
                        </View>
                      ) : (
                        <Image
                          source={VEHICLE_ART[quote.vehicle_type]}
                          contentFit="contain"
                          style={{ width: 64, aspectRatio: ART_RATIO }}
                        />
                      )}
                    </SelectedPop>
                    <View className="flex-1">
                      <Text className="text-base font-bold text-text">{vehicle.name}</Text>
                      {parcel ? <Text className="text-xs font-semibold text-text-secondary">{limitsText(quote)}</Text> : null}
                      <Text className="text-xs text-text-muted">
                        {rental
                          ? `${quote.rental_hours} h · ${quote.included_km} km`
                          : outstation
                            ? (outstationRowText(quote) ?? "")
                            : `${minutes(quote.duration_s)} · ${km(quote.distance_m)}`}
                      </Text>
                    </View>
                    <Text className="text-base font-extrabold text-text">{formatMoney(quote.fare_paise)}</Text>
                  </Pressable>
                );
              })}
            </View>

            {!parcel && list.length > FIRST_VEHICLES && selectedIndex < FIRST_VEHICLES ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => setShowAll((all) => !all)}
                className="min-h-touch flex-row items-center justify-center gap-1.5 active:opacity-70"
              >
                <Text className="text-sm font-bold text-text-link">
                  {showAll ? "Fewer vehicles" : `Show ${list.length - FIRST_VEHICLES} more vehicles`}
                </Text>
                {showAll ? (
                  <ChevronUp size={16} color={COLOR_TOKENS.textLink} />
                ) : (
                  <ChevronDown size={16} color={COLOR_TOKENS.textLink} />
                )}
              </Pressable>
            ) : null}

            {parcel ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => setGuideOpen(true)}
                className="min-h-touch flex-row items-center justify-center gap-1.5 active:opacity-70"
              >
                <Package size={16} color={COLOR_TOKENS.textLink} />
                <Text className="text-sm font-bold text-text-link">Package guidelines</Text>
              </Pressable>
            ) : null}
          </ScrollView>
        )}
      </DragSheet>

      {parcel ? <GuidelinesSheet open={guideOpen} onOpenChange={setGuideOpen} availability={availability.data} /> : null}
      <CustomerLoginSheet open={loginOpen} onOpenChange={setLoginOpen} />
    </View>
  );
}

/** The chosen vehicle's picture gives a small pop when it is picked. */
function SelectedPop({
  active,
  reduceMotion,
  children,
}: {
  active: boolean;
  reduceMotion: boolean;
  children: React.ReactNode;
}) {
  const [scale] = useState(() => new Animated.Value(active ? 1.06 : 1));
  useEffect(() => {
    const to = active ? 1.06 : 1;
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

/** The preview's hint box with its one action under it. */
export function Message({ text, children }: { text: string; children: React.ReactNode }) {
  return (
    <View className="gap-3 py-3">
      <View className="flex-row items-start gap-2 rounded-2xl border border-warning-line bg-warning-surface p-3">
        <Info size={16} color={COLOR_TOKENS.warningText} />
        <Text className="flex-1 text-sm text-text">{text}</Text>
      </View>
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

function Action({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <MainButton disabled={disabled} onPress={onPress}>
      {label}
    </MainButton>
  );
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
        <Action label="Change pickup" onPress={onChangePickup} />
      </Message>
    );
  }
  if (code === "outstation_too_short") {
    return (
      <Message text="For trips under 40 km, use Ride.">
        <Action label="Change drop" onPress={onChangePickup} />
      </Message>
    );
  }
  if (code === "invalid_return_time") {
    return (
      <Message text="Choose a return time after pickup, within 7 days.">
        <Action label="Change return" onPress={onChangePickup} />
      </Message>
    );
  }
  if (code === "rental_package_unavailable") {
    return (
      <Message text="This package isn't offered here. Choose another.">
        <Action label="Choose another" onPress={onChangePickup} />
      </Message>
    );
  }
  if (code === "invalid_pickup_time") {
    return (
      <Message text="Choose a later pickup time.">
        <Action label="Change time" onPress={onChangePickup} />
      </Message>
    );
  }
  if (wait > 0) {
    return (
      <Message
        text={
          left > 0 ? `Too many price checks in a short time. You can try again in ${left} s.` : "You can try again now."
        }
      >
        <Action label="Try again" disabled={left > 0 || busy} onPress={onRetry} />
      </Message>
    );
  }
  const text = code === "routing_unavailable" ? "We couldn't work out this trip right now." : describeError(error, "read").message;
  return (
    <Message text={text}>
      <Action label="Try again" disabled={busy} onPress={onRetry} />
    </Message>
  );
}
