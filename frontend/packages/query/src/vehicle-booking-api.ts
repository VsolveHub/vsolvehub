import { ApiRequestError, request, type ApiClient, type Schemas } from "@vsolve/api-client";
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { useState } from "react";

import type { LicenceRental } from "./driving-licence";
import { friendlyErrorMessage } from "./error-presentation";
import {
  isPaymentPreviewChanged,
  usePaymentBox,
  type PaymentFunding,
  type PaymentReference,
} from "./payment-box";
import { addDays } from "./day-calendar";
import { indiaNow } from "./self-drive";
import { selfDriveKeys } from "./self-drive-api";
import {
  TERMS_NEEDED,
  type DeliveryAnswer,
  type Landed,
  type RentalTab,
  type VehicleRental,
} from "./vehicle-booking";

/** Booking a vehicle, paying for it and following it. Each app passes its own client. */

export const rentalKeys = {
  all: [...selfDriveKeys.all, "rentals"] as const,
  lists: () => [...rentalKeys.all, "list"] as const,
  list: (tab: RentalTab) => [...rentalKeys.lists(), tab] as const,
  one: (id: string) => [...rentalKeys.all, "one", id] as const,
};

/** Right after the provider's window closes, the server learns of the payment within seconds. */
const CONFIRMING_MS = 3_000;
const PAYING_MS = 10_000;
const DELIVERY_MS = 30_000;

export function useMyVehicleRentals(client: ApiClient, tab: RentalTab, enabled = true) {
  return useInfiniteQuery({
    queryKey: rentalKeys.list(tab),
    queryFn: ({ pageParam }) =>
      request(() =>
        client.GET("/api/v1/me/rentals/vehicles", {
          params: { query: { tab, ...(pageParam ? { cursor: pageParam } : {}) } },
        }),
      ),
    initialPageParam: "",
    getNextPageParam: (last) =>
      last.next ? (new URL(last.next).searchParams.get("cursor") ?? undefined) : undefined,
    enabled,
    refetchInterval: tab === "upcoming" ? DELIVERY_MS : false,
  });
}

/** One rental. It looks again by itself while something is about to change. */
export function useMyVehicleRental(client: ApiClient, id: string, landed: Landed = null, enabled = true) {
  return useQuery({
    queryKey: rentalKeys.one(id),
    queryFn: () =>
      request(() =>
        client.GET("/api/v1/me/rentals/vehicles/{booking_id}", {
          params: { path: { booking_id: id } },
        }),
      ),
    enabled,
    refetchInterval: ({ state }) => {
      switch (state.data?.status) {
        case "PENDING_PAYMENT":
          return landed === "paid" ? CONFIRMING_MS : PAYING_MS;
        case "AWAITING_TRANSPORT_QUOTE":
          return state.data.ended ? false : DELIVERY_MS;
        default:
          return state.data?.refund && !state.data.refund.done ? DELIVERY_MS : false;
      }
    },
  });
}

/** Keeps the page's answer, and lets every list and calendar that shows it look again. */
function keep(queryClient: QueryClient, rental: VehicleRental) {
  queryClient.setQueryData(rentalKeys.one(rental.id), rental);
  void queryClient.invalidateQueries({ queryKey: rentalKeys.lists() });
  // The Bookings tab, and the times other pages show as free.
  void queryClient.invalidateQueries({ queryKey: ["my-rentals"] });
  void queryClient.invalidateQueries({ queryKey: [...selfDriveKeys.all, "vehicle"] });
  void queryClient.invalidateQueries({ queryKey: [...selfDriveKeys.all, "search"] });
}

const codeOf = (error: unknown): string => (error instanceof ApiRequestError ? error.code : "");

export type DeliveryAddressInput = Schemas["DeliveryAddressRequest"];

/** C19: ask the partner for a delivery price. Nothing is paid. */
export function useDeliveryRequest(client: ApiClient, wanted: LicenceRental, onSent: (id: string) => void) {
  const queryClient = useQueryClient();
  const sending = useMutation({
    mutationFn: ({ address, note }: { address: DeliveryAddressInput; note: string }) =>
      request(() =>
        client.POST("/api/v1/rentals/vehicles/{vehicle_id}/book", {
          params: { path: { vehicle_id: wanted.vehicleId } },
          body: {
            starts_at: wanted.startsAt,
            days: wanted.days,
            mode: "DELIVERY",
            terms_accepted: false,
            delivery_address: address,
            delivery_note: note.trim(),
          },
        }),
      ),
    onSuccess: (rental) => {
      keep(queryClient, rental);
      onSent(rental.id);
    },
  });
  return {
    send: sending.mutate,
    sending: sending.isPending,
    refused: sending.isError ? friendlyErrorMessage(sending.error) : null,
    /** Somebody else has these times now. */
    taken: codeOf(sending.error) === "vehicle_unavailable",
  };
}

/** What C22 is paying for: a new rental collected by the customer, or a delivery being answered. */
export type CheckoutTarget =
  | { kind: "new"; rental: LicenceRental }
  | { kind: "answer"; booking: VehicleRental; answer: DeliveryAnswer };

function referenceFor(target: CheckoutTarget): PaymentReference {
  if (target.kind === "answer") {
    return {
      kind: target.answer === "accept" ? "RENTAL_BOOKING" : "RENTAL_BOOKING_COLLECT",
      reference_id: target.booking.id,
    };
  }
  const { day } = indiaNow(Date.parse(target.rental.startsAt));
  return {
    kind: "SELF_PICKUP_RENTAL",
    asset_id: target.rental.vehicleId,
    start_date: day,
    end_date: addDays(day, target.rental.days),
    quantity: 1,
  };
}

export type CheckoutRefusal = "taken" | "price" | "licence" | "yours" | "other";

function refusalOf(error: unknown): CheckoutRefusal {
  if (isPaymentPreviewChanged(error)) return "price";
  const code = codeOf(error);
  if (code === "vehicle_unavailable" || code === "vehicle_not_listed" || code === "vehicle_papers_expired") {
    return "taken";
  }
  if (code.startsWith("licence_")) return "licence";
  return code === "vehicle_already_yours" ? "yours" : "other";
}

/**
 * C22. `openPayment` opens the provider's window for an attempt and says how it ended. Whatever
 * happens there, the booking's own page takes over: a booking that exists is never made twice.
 */
export function useRentalCheckout(
  client: ApiClient,
  target: CheckoutTarget,
  openPayment: (attemptId: string) => Promise<Landed>,
  onBooked: (id: string, landed: Landed) => void,
) {
  const queryClient = useQueryClient();
  const box = usePaymentBox(client, referenceFor(target));
  const [agreed, setAgreed] = useState(false);
  const [tried, setTried] = useState(false);
  const [opening, setOpening] = useState(false);

  const booking = useMutation({
    mutationFn: (funding: PaymentFunding) => {
      if (target.kind === "answer") {
        return request(() =>
          client.POST("/api/v1/me/rentals/vehicles/{booking_id}/delivery", {
            params: { path: { booking_id: target.booking.id } },
            body: { action: target.answer, note: "", terms_accepted: true, ...funding },
          }),
        );
      }
      return request(() =>
        client.POST("/api/v1/rentals/vehicles/{vehicle_id}/book", {
          params: { path: { vehicle_id: target.rental.vehicleId } },
          body: {
            starts_at: target.rental.startsAt,
            days: target.rental.days,
            mode: "PICKUP",
            terms_accepted: true,
            delivery_note: "",
            ...funding,
          },
        }),
      );
    },
    onSuccess: async (rental) => {
      setOpening(true);
      let landed: Landed = null;
      try {
        if (rental.status === "PENDING_PAYMENT" && rental.payment_attempt_id) {
          landed = await openPayment(rental.payment_attempt_id);
        }
      } catch {
        // It could not open. The booking's page holds the vehicle and offers Pay now.
        landed = "closed";
      }
      keep(queryClient, rental);
      void queryClient.invalidateQueries({ queryKey: rentalKeys.one(rental.id) });
      onBooked(rental.id, landed);
    },
    onError: (error) => {
      if (isPaymentPreviewChanged(error)) {
        void box.refresh();
        void queryClient.invalidateQueries({ queryKey: [...selfDriveKeys.all, "vehicle"] });
      }
    },
  });

  return {
    box,
    reference: referenceFor(target),
    agreed,
    setAgreed: (next: boolean) => {
      setAgreed(next);
      setTried(false);
    },
    /** Shown once the customer has tried to pay without it. */
    termsError: tried && !agreed ? TERMS_NEEDED : null,
    paying: booking.isPending || opening,
    /** Nothing sent yet, so a booking found meanwhile is an earlier one. */
    untouched: booking.isIdle,
    refusal: booking.isError ? refusalOf(booking.error) : null,
    message: booking.isError ? friendlyErrorMessage(booking.error) : null,
    pay: () => {
      setTried(true);
      if (agreed && box.funding && !booking.isPending && !opening) booking.mutate(box.funding);
    },
  };
}

export type RentalCheckout = ReturnType<typeof useRentalCheckout>;

/** What the booking's own page can do: refuse a delivery price, cancel, or pay what is waiting. */
export function useRentalActions(
  client: ApiClient,
  rental: VehicleRental,
  openPayment: (attemptId: string) => Promise<Landed>,
  onLanded: (landed: Landed) => void,
) {
  const queryClient = useQueryClient();
  const id = rental.id;
  const onSuccess = (next: VehicleRental) => keep(queryClient, next);
  // The state on screen was out of date.
  const onError = () => void queryClient.invalidateQueries({ queryKey: rentalKeys.one(id) });

  const reject = useMutation({
    mutationFn: () =>
      request(() =>
        client.POST("/api/v1/me/rentals/vehicles/{booking_id}/delivery", {
          params: { path: { booking_id: id } },
          body: { action: "reject", note: "", terms_accepted: false },
        }),
      ),
    onSuccess,
    onError,
  });
  const cancel = useMutation({
    mutationFn: (reason: string) =>
      request(() =>
        client.POST("/api/v1/me/rentals/vehicles/{booking_id}/cancel", {
          params: { path: { booking_id: id } },
          body: { reason },
        }),
      ),
    onSuccess,
    onError,
  });
  const pay = useMutation({
    mutationFn: async () => {
      if (!rental.payment_attempt_id) throw new Error("This payment is not ready yet.");
      return openPayment(rental.payment_attempt_id);
    },
    onSuccess: onLanded,
    onSettled: () => void queryClient.invalidateQueries({ queryKey: rentalKeys.one(id) }),
  });
  return { reject, cancel, pay };
}
