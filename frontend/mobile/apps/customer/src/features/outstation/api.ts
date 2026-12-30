// Reads and writes for shared trips. Every amount, time and state shown comes from here.
import { useMutation, useQuery, useQueryClient, useInfiniteQuery } from "@tanstack/react-query";
import {
  clearIdempotencyKey,
  getStableIdempotencyKey,
  isApiRequestError,
  request,
  type Schemas,
} from "@vsolve/api-client";
import { getApiClient, useAuthStore } from "@vsolve/mobile-core";


import { pollEvery, type Place, type SharedBooking } from "./model";
import type { RideFilters } from "./store";

export const sharedKeys = {
  all: ["shared-trips"] as const,
  home: (status: string) => ["shared-trips", "home", status] as const,
  search: (query: object) => ["shared-trips", "search", query] as const,
  ride: (id: string, from: string, to: string) => ["shared-trips", "ride", id, from, to] as const,
  driver: (id: string) => ["shared-trips", "driver", id] as const,
  bookings: (tab: string) => ["shared-trips", "bookings", tab] as const,
  booking: (id: string) => ["shared-trips", "booking", id] as const,
  preview: (id: string, seats: number) => ["shared-trips", "cancel-preview", id, seats] as const,
  messages: (id: string) => ["shared-trips", "messages", id] as const,
  routes: ["shared-trips", "saved-routes"] as const,
  alerts: ["shared-trips", "alerts"] as const,
};

/**
 * A command sent at most once. The key stays the same through retries of the same request, and is
 * dropped once the server has answered, so the next one is a new request.
 */
async function once<T>(scope: string, send: (header: { "Idempotency-Key": string }) => Promise<T>): Promise<T> {
  const name = `shared-trips.${scope}`;
  try {
    const answer = await send({ "Idempotency-Key": getStableIdempotencyKey(name) });
    clearIdempotencyKey(name);
    return answer;
  } catch (error) {
    if (isApiRequestError(error) && !error.retryable) clearIdempotencyKey(name);
    throw error;
  }
}

/** A short stand-in for what was typed, so no name or phone number is written into a key. */
function fingerprint(value: unknown): string {
  let hash = 5381;
  for (const letter of JSON.stringify(value)) hash = ((hash * 33) ^ letter.charCodeAt(0)) >>> 0;
  return hash.toString(36);
}

export const useSignedIn = () => useAuthStore((state) => state.status) === "signedIn";

export function useSharedHome() {
  const status = useAuthStore((state) => state.status);
  return useQuery({
    queryKey: sharedKeys.home(status),
    queryFn: () => request(() => getApiClient().GET("/api/v1/shared-trips/home/")),
    enabled: status !== "loading",
    staleTime: 60_000,
  });
}

export interface RideSearch {
  from: Place;
  to: Place;
  day: string;
  seats: number;
  filters: RideFilters;
}

const six = (value: number) => value.toFixed(6);

export function useRideSearch(search: RideSearch | null) {
  const query = search
    ? {
        from_latitude: six(search.from.latitude),
        from_longitude: six(search.from.longitude),
        to_latitude: six(search.to.latitude),
        to_longitude: six(search.to.longitude),
        date: search.day,
        seats: search.seats,
        ...search.filters,
      }
    : null;
  return useQuery({
    queryKey: sharedKeys.search(query ?? {}),
    queryFn: async () =>
      (await request(() => getApiClient().GET("/api/v1/shared-trips/search/", { params: { query: query! } }))).rides,
    enabled: query !== null,
    // Seats sell while people look.
    staleTime: 20_000,
  });
}

export function useSharedRide(rideId: string, from: string, to: string, enabled = true) {
  return useQuery({
    queryKey: sharedKeys.ride(rideId, from, to),
    queryFn: () =>
      request(() =>
        getApiClient().GET("/api/v1/shared-trips/rides/{ride_id}/", {
          // Without stops, the whole trip: how a ride alert opens it.
          params: { path: { ride_id: rideId }, query: from && to ? { from_stop: from, to_stop: to } : {} },
        }),
      ),
    enabled: enabled && Boolean(rideId),
    staleTime: 15_000,
  });
}

export function useDriverProfile(rideId: string, enabled: boolean) {
  return useQuery({
    queryKey: sharedKeys.driver(rideId),
    queryFn: () =>
      request(() =>
        getApiClient().GET("/api/v1/shared-trips/rides/{ride_id}/driver/", { params: { path: { ride_id: rideId } } }),
      ),
    enabled,
    staleTime: 60_000,
  });
}

// Bookings --------------------------------------------------------------------------------------

export function useSharedBookings(tab: "upcoming" | "past", enabled = true) {
  return useInfiniteQuery({
    queryKey: sharedKeys.bookings(tab),
    queryFn: ({ pageParam }) =>
      request(() =>
        getApiClient().GET("/api/v1/shared-trips/bookings/", {
          params: { query: { tab, ...(pageParam ? { cursor: pageParam } : {}) } },
        }),
      ),
    initialPageParam: "",
    getNextPageParam: (last) => /[?&]cursor=([^&]+)/.exec(last.next ?? "")?.[1],
    select: (data) => data.pages.flatMap((page) => page.results),
    enabled,
    staleTime: 15_000,
  });
}

export function useSharedBooking(id: string) {
  return useQuery({
    queryKey: sharedKeys.booking(id),
    queryFn: () =>
      request(() =>
        getApiClient().GET("/api/v1/shared-trips/bookings/{booking_id}/", { params: { path: { booking_id: id } } }),
      ),
    enabled: Boolean(id),
    refetchInterval: (query) => pollEvery(query.state.data),
  });
}

/** Puts the server's answer on screen at once, and has the lists asked for again. */
function useKeepBooking() {
  const client = useQueryClient();
  return (booking: SharedBooking) => {
    client.setQueryData(sharedKeys.booking(booking.id), booking);
    void client.invalidateQueries({ queryKey: ["shared-trips", "bookings"] });
    void client.invalidateQueries({ queryKey: ["shared-trips", "ride"] });
    void client.invalidateQueries({ queryKey: ["shared-trips", "search"] });
  };
}

export function useReserve() {
  const keep = useKeepBooking();
  return useMutation({
    mutationFn: (body: Schemas["SharedReserveRequest"]) =>
      once(`reserve.${body.ride_id}.${fingerprint(body)}`, (header) =>
        request(() => getApiClient().POST("/api/v1/shared-trips/bookings/", { body, params: { header } })),
      ),
    onSuccess: keep,
  });
}

type Funding = Schemas["PaymentFundingRequestRequest"];

export function startPayment(id: string, funding: Funding) {
  return once(`pay.${id}.${fingerprint(funding)}`, (header) =>
    request(() =>
      getApiClient().POST("/api/v1/shared-trips/bookings/{booking_id}/pay/", {
        params: { path: { booking_id: id }, header },
        body: funding,
      }),
    ),
  );
}

export function useWithdraw(id: string) {
  const keep = useKeepBooking();
  return useMutation({
    // Withdrawing twice changes nothing, so it carries no key.
    mutationFn: () =>
      request(() =>
        getApiClient().POST("/api/v1/shared-trips/bookings/{booking_id}/withdraw/", {
          params: { path: { booking_id: id } },
        }),
      ),
    onSuccess: keep,
  });
}

export function useAcceptChange(id: string) {
  const keep = useKeepBooking();
  return useMutation({
    mutationFn: () =>
      request(() =>
        getApiClient().POST("/api/v1/shared-trips/bookings/{booking_id}/accept-change/", {
          params: { path: { booking_id: id } },
        }),
      ),
    onSuccess: keep,
  });
}

export function useCancelPreview(id: string, seats: number) {
  return useQuery({
    queryKey: sharedKeys.preview(id, seats),
    queryFn: () =>
      request(() =>
        getApiClient().GET("/api/v1/shared-trips/bookings/{booking_id}/cancel-preview/", {
          params: { path: { booking_id: id }, query: { seats } },
        }),
      ),
    enabled: seats > 0,
    // The refund falls as the pickup comes closer.
    staleTime: 0,
    refetchInterval: 30_000,
  });
}

export function useCancelSeats(id: string) {
  const keep = useKeepBooking();
  return useMutation({
    mutationFn: (body: Schemas["SharedCancelSeatsRequest"]) =>
      once(`cancel.${id}.${body.passengers.join("-")}`, (header) =>
        request(() =>
          getApiClient().POST("/api/v1/shared-trips/bookings/{booking_id}/cancel/", {
            params: { path: { booking_id: id }, header },
            body,
          }),
        ),
      ),
    onSuccess: keep,
  });
}

// On the trip -----------------------------------------------------------------------------------

export function useMessages(id: string) {
  return useQuery({
    queryKey: sharedKeys.messages(id),
    queryFn: () =>
      request(() =>
        getApiClient().GET("/api/v1/shared-trips/bookings/{booking_id}/messages/", {
          params: { path: { booking_id: id } },
        }),
      ),
    refetchInterval: 5000,
  });
}

export function useSendMessage(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: string) =>
      once(`message.${id}.${fingerprint(body)}`, (header) =>
        request(() =>
          getApiClient().POST("/api/v1/shared-trips/bookings/{booking_id}/messages/", {
            params: { path: { booking_id: id }, header },
            body: { body },
          }),
        ),
      ),
    onSuccess: (message) => {
      client.setQueryData<Schemas["SharedMessageThread"]>(sharedKeys.messages(id), (old) =>
        old && !old.messages.some((other) => other.id === message.id)
          ? { ...old, messages: [...old.messages, message] }
          : old,
      );
    },
  });
}

export function useRateDriver(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: Schemas["SharedRateTripRequest"]) =>
      once(`rate.${id}`, (header) =>
        request(() =>
          getApiClient().POST("/api/v1/shared-trips/bookings/{booking_id}/rating/", {
            params: { path: { booking_id: id }, header },
            body,
          }),
        ),
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: sharedKeys.booking(id) }),
  });
}

export function useProblem(id: string, dispute: boolean) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: Schemas["SharedProblemRequest"]): Promise<Schemas["SharedProblemReceipt"]> =>
      once(`${dispute ? "dispute" : "report"}.${id}.${fingerprint(body)}`, (header) => {
        const sent = { params: { path: { booking_id: id }, header }, body };
        return dispute
          ? request(() => getApiClient().POST("/api/v1/shared-trips/bookings/{booking_id}/dispute/", sent))
          : request(() => getApiClient().POST("/api/v1/shared-trips/bookings/{booking_id}/report/", sent));
      }),
    onSuccess: () => client.invalidateQueries({ queryKey: sharedKeys.booking(id) }),
  });
}

/** SOS with the phone's last place when it has one. It is never held back for the lack of one. */
export function raiseSharedSos(id: string, place: { latitude: number; longitude: number } | null) {
  return once(`sos.${id}`, (header) =>
    request(() =>
      getApiClient().POST("/api/v1/shared-trips/bookings/{booking_id}/sos/", {
        params: { path: { booking_id: id }, header },
        body: place ? { latitude: six(place.latitude), longitude: six(place.longitude) } : {},
      }),
    ),
  );
}

// Saved routes and alerts ---------------------------------------------------------------------------

interface Ends {
  from: Place;
  to: Place;
}

const ends = ({ from, to }: Ends) => ({
  from_town: from.name,
  from_latitude: Number(six(from.latitude)),
  from_longitude: Number(six(from.longitude)),
  to_town: to.name,
  to_latitude: Number(six(to.latitude)),
  to_longitude: Number(six(to.longitude)),
});

export function useSavedRoutes(enabled: boolean) {
  return useQuery({
    queryKey: sharedKeys.routes,
    queryFn: () => request(() => getApiClient().GET("/api/v1/shared-trips/saved-routes/")),
    enabled,
  });
}

export function useSaveRoute() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (route: Ends) =>
      request(() => getApiClient().POST("/api/v1/shared-trips/saved-routes/", { body: ends(route) })),
    onSuccess: () => client.invalidateQueries({ queryKey: sharedKeys.routes }),
  });
}

export function useForgetRoute() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      request(() =>
        getApiClient().DELETE("/api/v1/shared-trips/saved-routes/{route_id}/", { params: { path: { route_id: id } } }),
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: sharedKeys.routes }),
  });
}

export function useAlerts(enabled: boolean) {
  return useQuery({
    queryKey: sharedKeys.alerts,
    queryFn: () => request(() => getApiClient().GET("/api/v1/shared-trips/alerts/")),
    enabled,
  });
}

export function useCreateAlert() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ day, seats, womenOnly, ...route }: Ends & { day: string; seats: number; womenOnly: boolean }) =>
      request(() =>
        getApiClient().POST("/api/v1/shared-trips/alerts/", {
          body: { ...ends(route), travel_on: day, seats, women_only: womenOnly },
        }),
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: sharedKeys.alerts }),
  });
}

export function useRemoveAlert() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      request(() =>
        getApiClient().DELETE("/api/v1/shared-trips/alerts/{alert_id}/", { params: { path: { alert_id: id } } }),
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: sharedKeys.alerts }),
  });
}
