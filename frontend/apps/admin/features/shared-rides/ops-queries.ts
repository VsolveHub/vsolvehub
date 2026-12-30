import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createIdempotencyKey, request, type Schemas } from "@vsolve/api-client";
import type { Page } from "@vsolve/query";
import { useRef } from "react";

import { getApiClient } from "@/lib/api/browser";

export type RideStatus = Schemas["SharedRideStatusEnum"];
export type BookingStatus = Schemas["SharedBookingStatusEnum"];
export type DisputeStatus = Schemas["SharedDisputeStatusEnum"];
export type ReportStatus = Schemas["SharedReportStatusEnum"];
export type ProblemKind = Schemas["SharedProblemKindEnum"];
export type RefundState = Schemas["OpsSharedRefundStateEnum"];
export type SharedTripRow = Schemas["OpsSharedRideRow"];
export type SharedTrip = Schemas["OpsSharedRide"];
export type SharedPassenger = Schemas["OpsSharedPassenger"];
export type SharedSos = Schemas["OpsSharedSos"];
export type SharedDispute = Schemas["OpsSharedDispute"];
export type SharedDisputeRow = Schemas["OpsSharedDisputeRow"];
export type SharedNoShow = Schemas["OpsSharedNoShow"];
export type SharedRefund = Schemas["OpsSharedRefund"];
export type SharedReport = Schemas["OpsSharedReport"];
export type SharedReportRow = Schemas["OpsSharedReportRow"];
export type SharedBlocked = Schemas["OpsSharedBlocked"];
export type SharedRoute = Schemas["OpsSharedRoute"];
export type RouteWrite = Schemas["OpsSharedRouteWriteRequest"];

/** An SOS must show within 10 s, here as on the private rides. */
const LIVE_MS = 10_000;

const all = ["ops", "shared-trips"] as const;
export const sharedKeys = {
  all,
  counts: [...all, "counts"] as const,
  trips: [...all, "rides"] as const,
  trip: (id: string) => [...all, "ride", id] as const,
  sos: [...all, "sos"] as const,
  disputes: [...all, "disputes"] as const,
  dispute: (id: string) => [...all, "dispute", id] as const,
  noShows: [...all, "no-shows"] as const,
  refunds: [...all, "refunds"] as const,
  reports: [...all, "reports"] as const,
  report: (id: string) => [...all, "report", id] as const,
  blocked: [...all, "blocked"] as const,
  routes: [...all, "routes"] as const,
};

// Reading ---------------------------------------------------------------------------------------

export function useSharedCounts() {
  return useQuery({
    queryKey: sharedKeys.counts,
    queryFn: () => request(() => getApiClient().GET("/api/v1/operations/shared-trips/counts/", {})),
    refetchInterval: LIVE_MS,
  });
}

export function fetchTrips(
  query: { status: string; leaving_on?: string; route?: string },
  cursor?: string,
): Promise<Page<SharedTripRow>> {
  return request(() =>
    getApiClient().GET("/api/v1/operations/shared-trips/rides/", { params: { query: { ...query, cursor } } }),
  );
}

export function useSharedTrip(rideId: string) {
  return useQuery({
    queryKey: sharedKeys.trip(rideId),
    queryFn: () =>
      request(() =>
        getApiClient().GET("/api/v1/operations/shared-trips/rides/{ride_id}/", {
          params: { path: { ride_id: rideId } },
        }),
      ),
    refetchInterval: LIVE_MS,
  });
}

export function fetchSharedSos(status: string, cursor?: string): Promise<Page<SharedSos>> {
  return request(() =>
    getApiClient().GET("/api/v1/operations/shared-trips/sos/", { params: { query: { status, cursor } } }),
  );
}

export function fetchDisputes(status: string, cursor?: string): Promise<Page<SharedDisputeRow>> {
  return request(() =>
    getApiClient().GET("/api/v1/operations/shared-trips/disputes/", { params: { query: { status, cursor } } }),
  );
}

export function useSharedDispute(disputeId: string) {
  return useQuery({
    queryKey: sharedKeys.dispute(disputeId),
    queryFn: () =>
      request(() =>
        getApiClient().GET("/api/v1/operations/shared-trips/disputes/{dispute_id}/", {
          params: { path: { dispute_id: disputeId } },
        }),
      ),
  });
}

export function fetchNoShows(cursor?: string): Promise<Page<SharedNoShow>> {
  return request(() =>
    getApiClient().GET("/api/v1/operations/shared-trips/no-shows/", { params: { query: { cursor } } }),
  );
}

export function fetchRefunds(cursor?: string): Promise<Page<SharedRefund>> {
  return request(() =>
    getApiClient().GET("/api/v1/operations/shared-trips/refunds/", { params: { query: { cursor } } }),
  );
}

export function fetchReports(status: string, cursor?: string): Promise<Page<SharedReportRow>> {
  return request(() =>
    getApiClient().GET("/api/v1/operations/shared-trips/reports/", { params: { query: { status, cursor } } }),
  );
}

export function useSharedReport(reportId: string) {
  return useQuery({
    queryKey: sharedKeys.report(reportId),
    queryFn: () =>
      request(() =>
        getApiClient().GET("/api/v1/operations/shared-trips/reports/{report_id}/", {
          params: { path: { report_id: reportId } },
        }),
      ),
  });
}

export function fetchBlocked(cursor?: string): Promise<Page<SharedBlocked>> {
  return request(() =>
    getApiClient().GET("/api/v1/operations/shared-trips/blocked/", { params: { query: { cursor } } }),
  );
}

export function useSharedRoutes() {
  return useQuery({
    queryKey: sharedKeys.routes,
    queryFn: () => request(() => getApiClient().GET("/api/v1/operations/shared-trips/routes/", {})),
  });
}

// Deciding --------------------------------------------------------------------------------------

/** One command. Everything on these screens hangs together (a dispute, its trip, the counts), so
 *  all of it is asked again after any change. Never sent twice by itself. */
function useCommand<Input, Output = void>(send: (input: Input) => Promise<Output>) {
  const queryClient = useQueryClient();
  return useMutation<Output, Error, Input>({
    mutationFn: send,
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: sharedKeys.all }),
    retry: false,
  });
}

/** Needs a fresh step-up, like every command here that moves money. */
export function useCancelTrip(rideId: string) {
  return useCommand(async (reason: string) => {
    await request(() =>
      getApiClient().POST("/api/v1/operations/shared-trips/rides/{ride_id}/cancel/", {
        params: { path: { ride_id: rideId } },
        body: { reason },
      }),
    );
  });
}

export function useUnlockPin() {
  return useCommand(async (bookingId: string) => {
    await request(() =>
      getApiClient().POST("/api/v1/operations/shared-trips/bookings/{booking_id}/unlock-pin/", {
        params: { path: { booking_id: bookingId } },
      }),
    );
  });
}

export function useResolveSharedSos(sosId: string) {
  return useCommand(async (note: string) => {
    await request(() =>
      getApiClient().POST("/api/v1/operations/shared-trips/sos/{sos_id}/resolve/", {
        params: { path: { sos_id: sosId } },
        body: { note },
      }),
    );
  });
}

/** Needs a fresh step-up. */
export function useDecideDispute(disputeId: string) {
  return useCommand(async (body: { refund: boolean; note: string }) => {
    await request(() =>
      getApiClient().POST("/api/v1/operations/shared-trips/disputes/{dispute_id}/decide/", {
        params: { path: { dispute_id: disputeId } },
        body,
      }),
    );
  });
}

/** Needs a fresh step-up. */
export function useRetryRefund(refundId: string) {
  return useCommand(async (_: string) => {
    await request(() =>
      getApiClient().POST("/api/v1/operations/shared-trips/refunds/{refund_id}/retry/", {
        params: { path: { refund_id: refundId } },
      }),
    );
  });
}

export function useDecideReport(reportId: string) {
  return useCommand(async (body: { outcome: "CLOSED" | "WARNED"; note: string }) => {
    await request(() =>
      getApiClient().POST("/api/v1/operations/shared-trips/reports/{report_id}/decide/", {
        params: { path: { report_id: reportId } },
        body,
      }),
    );
  });
}

/** Needs a fresh step-up: their rides and bookings are cancelled and refunded. */
export function useBlockPerson(reportId: string) {
  return useCommand(async (note: string) => {
    await request(() =>
      getApiClient().POST("/api/v1/operations/shared-trips/reports/{report_id}/block/", {
        params: { path: { report_id: reportId } },
        body: { note },
      }),
    );
  });
}

export function useUnblock(suspensionId: string) {
  return useCommand(async (reason: string) => {
    await request(() =>
      getApiClient().POST("/api/v1/operations/shared-trips/blocked/{suspension_id}/lift/", {
        params: { path: { suspension_id: suspensionId } },
        body: { reason },
      }),
    );
  });
}

/** The same route sent again after a lost answer keeps its key, so it is never added twice. */
export function useAddRoute() {
  const last = useRef<{ body: string; key: string } | null>(null);
  return useCommand((body: RouteWrite) => {
    const text = JSON.stringify(body);
    if (last.current?.body !== text) last.current = { body: text, key: createIdempotencyKey() };
    const key = last.current.key;
    return request(() =>
      getApiClient().POST("/api/v1/operations/shared-trips/routes/", {
        params: { header: { "Idempotency-Key": key } },
        body,
      }),
    );
  });
}

export function useSaveRoute(routeId: string) {
  return useCommand((body: RouteWrite) =>
    request(() =>
      getApiClient().PUT("/api/v1/operations/shared-trips/routes/{route_id}/", {
        params: { path: { route_id: routeId } },
        body,
      }),
    ),
  );
}
