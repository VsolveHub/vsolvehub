import { request, type ApiClient } from "@vsolve/api-client";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { DeliveryTrip, PartnerRentalTab } from "./partner-vehicle-booking";
import { vehicleKeys } from "./vehicle-listing-api";

/** The bookings of a partner's vehicles. Each app passes its own client. */

export const partnerRentalKeys = {
  all: [...vehicleKeys.all, "bookings"] as const,
  list: (tab: PartnerRentalTab) => [...partnerRentalKeys.all, "list", tab] as const,
  one: (id: string) => [...partnerRentalKeys.all, "one", id] as const,
};

const LOOK_AGAIN_MS = 30_000;

export function usePartnerRentals(client: ApiClient, tab: PartnerRentalTab) {
  return useInfiniteQuery({
    queryKey: partnerRentalKeys.list(tab),
    queryFn: ({ pageParam }) =>
      request(() =>
        client.GET("/api/v1/partner/rentals/vehicles/bookings", {
          params: { query: { tab, ...(pageParam ? { cursor: pageParam } : {}) } },
        }),
      ),
    initialPageParam: "",
    getNextPageParam: (last) =>
      last.next ? (new URL(last.next).searchParams.get("cursor") ?? undefined) : undefined,
    refetchInterval: tab === "requests" || tab === "upcoming" ? LOOK_AGAIN_MS : false,
  });
}

/** One booking. It looks again by itself while the customer may be answering or paying. */
export function usePartnerRental(client: ApiClient, id: string) {
  return useQuery({
    queryKey: partnerRentalKeys.one(id),
    queryFn: () =>
      request(() =>
        client.GET("/api/v1/partner/rentals/vehicles/bookings/{booking_id}", {
          params: { path: { booking_id: id } },
        }),
      ),
    refetchInterval: ({ state }) => {
      const rental = state.data;
      if (!rental || rental.ended) return false;
      return rental.status === "AWAITING_TRANSPORT_QUOTE" || rental.status === "PENDING_PAYMENT"
        ? LOOK_AGAIN_MS
        : false;
    },
  });
}

/**
 * What a partner can do before the handover. These are the addresses every rental has. They answer
 * with the general booking, so the page reads its own again before it says it is done.
 */
export function usePartnerRentalActions(client: ApiClient, id: string) {
  const queryClient = useQueryClient();
  // Also when it was refused: then the state on screen was out of date.
  const onSettled = () => {
    // The general bookings list and home page of each app, and the vehicle's calendar.
    for (const key of ["partner-rentals", "partner-rental-bookings"]) {
      void queryClient.invalidateQueries({ queryKey: [key] });
    }
    return queryClient.invalidateQueries({ queryKey: vehicleKeys.all });
  };
  const transport = (
    action: "quote" | "decline" | "out-for-delivery",
    body: { amount_paise: number; trip: DeliveryTrip; note: string } = {
      amount_paise: 0,
      trip: "ONE_WAY",
      note: "",
    },
  ) =>
    request(() =>
      client.POST("/api/v1/partner/rentals/bookings/{booking_id}/transport/{action}", {
        params: { path: { booking_id: id, action } },
        body,
      }),
    );

  const quote = useMutation({
    mutationFn: (price: { amountPaise: number; trip: DeliveryTrip; note: string }) =>
      transport("quote", { amount_paise: price.amountPaise, trip: price.trip, note: price.note.trim() }),
    onSettled,
  });
  const decline = useMutation({ mutationFn: () => transport("decline"), onSettled });
  const sendOut = useMutation({ mutationFn: () => transport("out-for-delivery"), onSettled });
  const cancel = useMutation({
    mutationFn: (reason: string) =>
      request(() =>
        client.POST("/api/v1/partner/rentals/bookings/{booking_id}/{action}", {
          params: { path: { booking_id: id, action: "cancel" } },
          body: { pin: "", reason, consume_paise: 0, photo_ids: [] },
        }),
      ),
    onSettled,
  });
  return { quote, decline, sendOut, cancel };
}
