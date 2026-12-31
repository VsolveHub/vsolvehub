import { useQuery } from "@tanstack/react-query";
import {
  clearIdempotencyKey,
  getStableIdempotencyKey,
  isApiRequestError,
  request,
  type Schemas,
} from "@vsolve/api-client";
import { getApiClient, useAuthStore } from "@vsolve/mobile-core";

export type FareQuote = Schemas["FareQuote"];
export type RideKind = "RIDE" | "PARCEL" | "RENTAL" | "OUTSTATION";
export type TripPoint = Schemas["TripPointRequest"];

export interface Trip {
  pickup: TripPoint;
  drop: TripPoint;
}

/** What a price is asked for: a rental has a pickup and no drop (Taxi brief D10). */
export interface QuoteTrip {
  pickup: TripPoint;
  drop?: TripPoint;
}

export interface QuoteOptions {
  /** Book for later: the pickup time (ISO); absent for now. */
  pickupAt?: string;
  /** Rentals only: the package, 2, 4 or 8 hours. */
  rentalHours?: Schemas["FareQuoteRequestRequest"]["rental_hours"];
  /** Outstation only: a round trip, and when it comes back (ISO). */
  roundTrip?: boolean;
  returnAt?: string;
  /** Outstation only: places to stop at on the way, in order. */
  stops?: TripPoint[];
}

/**
 * Upfront fares for a trip. Each call saves new quotes on the server and counts against a limit of
 * 20 a minute, so this asks once and keeps the answer for as long as it can be booked (the server
 * keeps a quote 5 minutes). It never refetches on its own: not on focus, reconnect, remount or
 * retry, and a failed call is not repeated by a remount. The screen asks again only when the quotes
 * expire, or when the rider taps Try again.
 */
const QUOTES_KEPT_MS = 4 * 60 * 1000;

export function useFareQuotes(
  trip: QuoteTrip | null,
  enabled: boolean,
  kind: RideKind = "RIDE",
  { pickupAt, rentalHours, roundTrip, returnAt, stops }: QuoteOptions = {},
) {
  const extra = {
    ...(pickupAt ? { pickup_at: pickupAt } : {}),
    ...(rentalHours ? { rental_hours: rentalHours } : {}),
    ...(roundTrip ? { round_trip: true, return_at: returnAt } : {}),
    ...(stops?.length ? { stops } : {}),
  };
  return useQuery({
    // A parcel's prices are kept apart from a ride's for the same trip: different cards. A later
    // pickup time, and a rental package, are their own prices too.
    queryKey: [
      "rides",
      "quotes",
      ...(kind === "RIDE" ? [] : [kind]),
      trip,
      ...(pickupAt ? [pickupAt] : []),
      ...(rentalHours ? [rentalHours] : []),
      ...(roundTrip ? ["round-trip", returnAt] : []),
      ...(stops?.length ? ["stops", stops] : []),
    ],
    queryFn: () =>
      request(() => getApiClient().POST("/api/v1/rides/quotes/", { body: { ...trip!, kind, ...extra } })),
    enabled: enabled && trip !== null,
    staleTime: Infinity,
    gcTime: QUOTES_KEPT_MS,
    retry: false,
    retryOnMount: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

export interface Place {
  latitude: number;
  longitude: number;
}

export type Ride = Schemas["Ride"];

/**
 * States in which the ride is still going: the screen keeps checking it. `RETURNING` is a parcel
 * coming back to the pickup: it is not over until it is handed back.
 */
export const OPEN_RIDE_STATES = ["SEARCHING", "CAPTAIN_ASSIGNED", "CAPTAIN_ARRIVED", "IN_TRIP", "RETURNING"] as const;

export function isOpenRide(state: string): boolean {
  return (OPEN_RIDE_STATES as readonly string[]).includes(state);
}

export function rideKey(rideId: string) {
  return ["rides", "ride", rideId] as const;
}

/**
 * Book a ride from a quote. One idempotency key per quote until it settles, so a double tap or a
 * retry after a timeout books once (brief §5.10).
 */
export async function bookRide(quoteId: string): Promise<Ride> {
  const scope = `rides.book.${quoteId}`;
  try {
    const ride = await request(() =>
      getApiClient().POST("/api/v1/rides/", {
        body: { quote_id: quoteId },
        params: { header: { "Idempotency-Key": getStableIdempotencyKey(scope) } },
      }),
    );
    clearIdempotencyKey(scope);
    return ride;
  } catch (error) {
    if (isApiRequestError(error) && !error.retryable) clearIdempotencyKey(scope);
    throw error;
  }
}

/**
 * Book a Pick up & Drop parcel from a parcel quote, with both ends' details. The key is per quote
 * and per set of details, so a retry after a timeout books once, while details corrected after a
 * refusal are a new request, not a conflicting one.
 */
export async function bookParcel(quoteId: string, parcel: Schemas["ParcelRequestRequest"]): Promise<Ride> {
  const scope = `rides.book.${quoteId}.${fingerprint(JSON.stringify(parcel))}`;
  try {
    const ride = await request(() =>
      getApiClient().POST("/api/v1/rides/", {
        body: { quote_id: quoteId, parcel },
        params: { header: { "Idempotency-Key": getStableIdempotencyKey(scope) } },
      }),
    );
    clearIdempotencyKey(scope);
    return ride;
  } catch (error) {
    if (isApiRequestError(error) && !error.retryable) clearIdempotencyKey(scope);
    throw error;
  }
}

/** A short stand-in for the details, so no name or phone is written into the key itself. */
function fingerprint(text: string): string {
  let hash = 5381;
  for (let i = 0; i < text.length; i += 1) hash = ((hash * 33) ^ text.charCodeAt(i)) >>> 0;
  return hash.toString(36);
}

/**
 * What can be booked at a place (`GET rides/availability/`): which rides, which parcels, and the
 * parcel rules (the value cap and the prohibited list). A parcel's Review screen reads the rules
 * from here, so they come from the server and are never typed into the app.
 */
/**
 * Whether Rides is open to this customer (`RIDES_ACCESS` on the server). Before the launch only
 * listed testers get `open`; closed, or not known yet, hides every Rides entry. Keyed on sign-in:
 * a tester is known only once signed in (sign-out clears the cache).
 */
export function useRidesAccess() {
  const status = useAuthStore((state) => state.status);
  return useQuery({
    queryKey: ["rides", "access", status],
    queryFn: () => request(() => getApiClient().GET("/api/v1/rides/access/")),
    enabled: status !== "loading",
    staleTime: 5 * 60 * 1000,
  });
}

export function useAvailability(place: { latitude: number; longitude: number } | null) {
  const latitude = place?.latitude.toFixed(6);
  const longitude = place?.longitude.toFixed(6);
  return useQuery({
    queryKey: ["rides", "availability", latitude, longitude],
    queryFn: () =>
      request(() =>
        getApiClient().GET("/api/v1/rides/availability/", {
          params: { query: { latitude: latitude!, longitude: longitude! } },
        }),
      ),
    enabled: place !== null,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
}

/** The live ride, checked every 3 s while it is still going (brief §5.7). */
export function useRide(rideId: string) {
  return useQuery({
    queryKey: rideKey(rideId),
    queryFn: () =>
      request(() => getApiClient().GET("/api/v1/rides/{ride_id}/", { params: { path: { ride_id: rideId } } })),
    refetchInterval: (query) => {
      const state = query.state.data?.state;
      if (state === undefined || isOpenRide(state)) return 3000;
      // A trip booked for later: checked now and then, so it turns into the live ride on its own.
      return state === "BOOKED" ? 30_000 : false;
    },
  });
}

export function cancelRide(rideId: string, reason: string): Promise<Ride> {
  return request(() =>
    getApiClient().POST("/api/v1/rides/{ride_id}/cancel/", {
      params: { path: { ride_id: rideId } },
      body: { reason },
    }),
  );
}

/** The rider's ride still going, if any (newest first, so the first page is enough). */
export async function findOpenRide(): Promise<string | null> {
  const page = await request(() => getApiClient().GET("/api/v1/rides/"));
  return page.results.find((ride) => isOpenRide(ride.state))?.id ?? null;
}

export async function rateCaptain(rideId: string, stars: number): Promise<void> {
  await request(() =>
    getApiClient().POST("/api/v1/rides/{ride_id}/rating/", { params: { path: { ride_id: rideId } }, body: { stars } }),
  );
}

export type SosAnswer = Schemas["Sos"];

/** SOS with the phone's last known place, if it has one; the server never refuses for lack of it. */
export function raiseRiderSos(rideId: string, place: Place | null): Promise<SosAnswer> {
  const body = place
    ? { latitude: place.latitude.toFixed(6), longitude: place.longitude.toFixed(6) }
    : {};
  return request(() =>
    getApiClient().POST("/api/v1/rides/{ride_id}/sos/", { params: { path: { ride_id: rideId } }, body }),
  );
}

export type RideHistoryRow = Schemas["RiderRideHistory"];

/** The rider's rides, newest first (the first page). */
export function useRideHistory() {
  return useQuery({
    queryKey: ["rides", "history"],
    queryFn: () => request(() => getApiClient().GET("/api/v1/rides/")),
  });
}

/** The rider's last few drop places, newest first, from the server (Taxi brief §5.1, RECENT). */
export function useRecentPlaces(enabled: boolean) {
  return useQuery({
    queryKey: ["rides", "recent-places"],
    queryFn: () => request(() => getApiClient().GET("/api/v1/rides/recent-places/")),
    enabled,
  });
}

/** The rider's trips booked for later, soonest first (Taxi brief §5.6). */
export function useBookedRides() {
  return useQuery({
    queryKey: ["rides", "booked"],
    queryFn: () => request(() => getApiClient().GET("/api/v1/rides/booked/")),
  });
}
