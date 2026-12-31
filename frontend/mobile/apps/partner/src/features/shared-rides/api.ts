import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  clearIdempotencyKey,
  getStableIdempotencyKey,
  isApiRequestError,
  request,
  type Schemas,
} from "@vsolve/api-client";
import { getApiClient } from "@vsolve/mobile-core";

export type DriverHome = Schemas["SharedDriverHome"];
export type DriverRide = Schemas["SharedDriverRide"];
export type DriverRideRow = Schemas["SharedDriverRideRow"];
export type Passenger = Schemas["SharedDriverPassenger"];
export type Plan = Schemas["SharedPlan"];

export const ownerKeys = {
  all: ["shared-rides"] as const,
  home: ["shared-rides", "home"] as const,
  rides: (tab: string) => ["shared-rides", "rides", tab] as const,
  ride: (id: string) => ["shared-rides", "ride", id] as const,
  requests: (tab: string) => ["shared-rides", "requests", tab] as const,
  messages: (id: string) => ["shared-rides", "messages", id] as const,
  earnings: (period: string) => ["shared-rides", "earnings", period] as const,
};

/** One key per thing asked for, kept until the server answers for good, so a retry asks once. */
async function once<T>(scope: string, send: (header: { "Idempotency-Key": string }) => Promise<T>): Promise<T> {
  const name = `shared-rides.${scope}`;
  try {
    const answer = await send({ "Idempotency-Key": getStableIdempotencyKey(name) });
    clearIdempotencyKey(name);
    return answer;
  } catch (error) {
    if (isApiRequestError(error) && !error.retryable) clearIdempotencyKey(name);
    throw error;
  }
}

export function useDriverHome({ enabled = true, watch = true } = {}) {
  return useQuery({
    queryKey: ownerKeys.home,
    queryFn: () => request(() => getApiClient().GET("/api/v1/partner/shared-trips/home/")),
    enabled,
    refetchInterval: watch ? 30_000 : false,
  });
}

export function useDriverRides(tab: "upcoming" | "past") {
  return useInfiniteQuery({
    queryKey: ownerKeys.rides(tab),
    queryFn: ({ pageParam }) =>
      request(() =>
        getApiClient().GET("/api/v1/partner/shared-trips/rides/", {
          params: { query: { tab, ...(pageParam ? { cursor: pageParam } : {}) } },
        }),
      ),
    initialPageParam: "",
    getNextPageParam: (last) => /[?&]cursor=([^&]+)/.exec(last.next ?? "")?.[1],
    select: (data) => data.pages.flatMap((page) => page.results),
  });
}

export function fetchDriverRide(rideId: string) {
  return request(() =>
    getApiClient().GET("/api/v1/partner/shared-trips/rides/{ride_id}/", { params: { path: { ride_id: rideId } } }),
  );
}

/** The last ride posted, to copy its journey; null when there has never been one. */
export async function fetchLastRide(): Promise<DriverRide | null> {
  const page = (tab: "upcoming" | "past") =>
    request(() => getApiClient().GET("/api/v1/partner/shared-trips/rides/", { params: { query: { tab } } }));
  const [upcoming, past] = await Promise.all([page("upcoming"), page("past")]);
  const last = [...upcoming.results, ...past.results].sort((a, b) => b.departs_at.localeCompare(a.departs_at))[0];
  return last ? fetchDriverRide(last.id) : null;
}

/** A ride under way is asked for often: passengers book, pay and cancel while it is open. */
export function useDriverRide(rideId: string) {
  return useQuery({
    queryKey: ownerKeys.ride(rideId),
    queryFn: () =>
      request(() =>
        getApiClient().GET("/api/v1/partner/shared-trips/rides/{ride_id}/", { params: { path: { ride_id: rideId } } }),
      ),
    enabled: Boolean(rideId),
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      return status && status !== "COMPLETED" && status !== "CANCELLED" ? 10_000 : false;
    },
  });
}

/** Every change answers with the ride as it now stands: it is put on screen at once. */
function useRideChange<V>(send: (value: V) => Promise<DriverRide>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: send,
    onSuccess: (ride) => {
      client.setQueryData(ownerKeys.ride(ride.id), ride);
      void client.invalidateQueries({ queryKey: ownerKeys.home });
      void client.invalidateQueries({ queryKey: ["shared-rides", "rides"] });
      void client.invalidateQueries({ queryKey: ["shared-rides", "requests"] });
    },
    // A refusal usually means the ride moved on: fetch what it is now.
    onError: () => client.invalidateQueries({ queryKey: ownerKeys.all }),
  });
}

const ridePath = (ride_id: string) => ({ params: { path: { ride_id } } });
const bookingPath = (booking_id: string) => ({ params: { path: { booking_id } } });

export const useCancelRide = (rideId: string) =>
  useRideChange((reason: Schemas["SharedDriverCancelReasonEnum"]) =>
    request(() =>
      getApiClient().POST("/api/v1/partner/shared-trips/rides/{ride_id}/cancel/", {
        ...ridePath(rideId),
        body: { reason },
      }),
    ),
  );

export const useSetOff = (rideId: string) =>
  useRideChange(() =>
    request(() => getApiClient().POST("/api/v1/partner/shared-trips/rides/{ride_id}/set-off/", ridePath(rideId))),
  );

export const useArrive = (rideId: string) =>
  useRideChange((place: Schemas["SharedPositionRequest"]) =>
    request(() =>
      getApiClient().POST("/api/v1/partner/shared-trips/rides/{ride_id}/arrive/", {
        ...ridePath(rideId),
        body: place,
      }),
    ),
  );

export const useLeaveStop = (rideId: string) =>
  useRideChange((from_stop: number) =>
    request(() =>
      getApiClient().POST("/api/v1/partner/shared-trips/rides/{ride_id}/leave-stop/", {
        ...ridePath(rideId),
        body: { from_stop },
      }),
    ),
  );

export const useCompleteRide = (rideId: string) =>
  useRideChange(() =>
    request(() => getApiClient().POST("/api/v1/partner/shared-trips/rides/{ride_id}/complete/", ridePath(rideId))),
  );

export const useApprove = () =>
  useRideChange((bookingId: string) =>
    request(() =>
      getApiClient().POST("/api/v1/partner/shared-trips/bookings/{booking_id}/approve/", bookingPath(bookingId)),
    ),
  );

export const useDecline = () =>
  useRideChange(({ bookingId, reason }: { bookingId: string; reason: string }) =>
    request(() =>
      getApiClient().POST("/api/v1/partner/shared-trips/bookings/{booking_id}/decline/", {
        ...bookingPath(bookingId),
        body: { reason },
      }),
    ),
  );

export const useBoard = () =>
  useRideChange(({ bookingId, pin, seats }: { bookingId: string; pin: string; seats: number }) =>
    request(() =>
      getApiClient().POST("/api/v1/partner/shared-trips/bookings/{booking_id}/board/", {
        ...bookingPath(bookingId),
        body: { pin, seats },
      }),
    ),
  );

export const useNoShow = () =>
  useRideChange((bookingId: string) =>
    request(() =>
      getApiClient().POST("/api/v1/partner/shared-trips/bookings/{booking_id}/no-show/", bookingPath(bookingId)),
    ),
  );

export const useDropOff = () =>
  useRideChange((bookingId: string) =>
    request(() =>
      getApiClient().POST("/api/v1/partner/shared-trips/bookings/{booking_id}/drop-off/", bookingPath(bookingId)),
    ),
  );

export const useRatePassenger = () =>
  useRideChange(({ bookingId, stars }: { bookingId: string; stars: number }) =>
    request(() =>
      getApiClient().POST("/api/v1/partner/shared-trips/bookings/{booking_id}/rating/", {
        ...bookingPath(bookingId),
        body: { stars, comment: "" },
      }),
    ),
  );

export function useSaveCar() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: Schemas["SharedDriverCarWriteRequest"]) =>
      request(() => getApiClient().PUT("/api/v1/partner/shared-trips/car/", { body })),
    onSuccess: () => client.invalidateQueries({ queryKey: ownerKeys.home }),
  });
}

export function planJourney(body: Schemas["SharedJourneyPlanRequest"]) {
  return request(() => getApiClient().POST("/api/v1/partner/shared-trips/plan/", { body }));
}

export function usePlan(body: Schemas["SharedJourneyPlanRequest"] | null) {
  return useQuery({
    queryKey: ["shared-rides", "plan", body],
    queryFn: () => planJourney(body!),
    enabled: body !== null,
    staleTime: 60_000,
    retry: false,
  });
}

/** Publishes a new ride, or saves the changes to one. */
export function useSaveRide(rideId: string | null) {
  return useRideChange((body: Schemas["SharedRideWriteRequest"]) =>
    rideId
      ? request(() =>
          getApiClient().PUT("/api/v1/partner/shared-trips/rides/{ride_id}/", { ...ridePath(rideId), body }),
        )
      : once(`post.${body.departs_at}`, (header) =>
          request(() => getApiClient().POST("/api/v1/partner/shared-trips/rides/", { body, params: { header } })),
        ),
  );
}

export const reportPassenger = (bookingId: string, body: Schemas["SharedProblemRequest"]) =>
  request(() =>
    getApiClient().POST("/api/v1/partner/shared-trips/bookings/{booking_id}/report/", { ...bookingPath(bookingId), body }),
  );

export function useRequests(tab: "current" | "missed") {
  return useQuery({
    queryKey: ownerKeys.requests(tab),
    queryFn: () =>
      request(() => getApiClient().GET("/api/v1/partner/shared-trips/requests/", { params: { query: { tab } } })),
    refetchInterval: 10_000,
  });
}

export function useMessages(bookingId: string) {
  return useQuery({
    queryKey: ownerKeys.messages(bookingId),
    queryFn: () =>
      request(() =>
        getApiClient().GET("/api/v1/partner/shared-trips/bookings/{booking_id}/messages/", bookingPath(bookingId)),
      ),
    refetchInterval: 5000,
  });
}

export function useSendMessage(bookingId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: string) =>
      once(`message.${bookingId}.${body}`, (header) =>
        request(() =>
          getApiClient().POST("/api/v1/partner/shared-trips/bookings/{booking_id}/messages/", {
            params: { path: { booking_id: bookingId }, header },
            body: { body },
          }),
        ),
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: ownerKeys.messages(bookingId) }),
  });
}

export function useEarnings(period: "week" | "today" | "month") {
  return useQuery({
    queryKey: ownerKeys.earnings(period),
    queryFn: () =>
      request(() => getApiClient().GET("/api/v1/partner/shared-trips/earnings/", { params: { query: { period } } })),
  });
}

export function raiseDriverSos(rideId: string, place: { latitude: string; longitude: string } | null) {
  return once(`sos.${rideId}`, (header) =>
    request(() =>
      getApiClient().POST("/api/v1/partner/shared-trips/rides/{ride_id}/sos/", {
        params: { path: { ride_id: rideId }, header },
        body: place ?? {},
      }),
    ),
  );
}

export function sendPosition(rideId: string, place: Schemas["SharedPositionRequest"]) {
  return request(() =>
    getApiClient().POST("/api/v1/partner/shared-trips/rides/{ride_id}/position/", { ...ridePath(rideId), body: place }),
  );
}
