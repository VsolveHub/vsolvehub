import { request, type ApiClient } from "@vsolve/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { partnerRentalKeys } from "./partner-vehicle-booking-api";
import {
  emptyFine,
  fineMoment,
  fineProblems,
  type FineForm,
  type FineReason,
  type MyAfter,
  type PartnerAfter,
  type ReviewTag,
} from "./vehicle-after";
import type { Landed } from "./vehicle-booking";
import { rentalKeys } from "./vehicle-booking-api";
import { usePhotoSlots } from "./vehicle-handover-api";
import { paiseFrom } from "./vehicle-listing";
import { vehicleKeys } from "./vehicle-listing-api";
import { EVIDENCE_SLOTS, type EvidenceSlot } from "./vehicle-return-api";

/** After a rental, from both sides. Each app passes its own client. */

const afterKeys = {
  mine: (id: string) => [...rentalKeys.all, "after", id] as const,
  receipt: (id: string) => [...rentalKeys.all, "receipt", id] as const,
  theirs: (id: string) => [...partnerRentalKeys.all, "after", id] as const,
  dashboard: [...vehicleKeys.all, "dashboard"] as const,
  reviews: (vehicleId: string) => [...vehicleKeys.all, "reviews", vehicleId] as const,
};

/** A dispute is with Operations, or a charge is waiting on the other side. */
const WAITING_MS = 30_000;

// Customer ------------------------------------------------------------------------------------

export function useMyAfter(client: ApiClient, id: string, enabled = true) {
  return useQuery({
    queryKey: afterKeys.mine(id),
    queryFn: () =>
      request(() =>
        client.GET("/api/v1/me/rentals/vehicles/{booking_id}/after", {
          params: { path: { booking_id: id } },
        }),
      ),
    enabled,
    refetchInterval: ({ state }) =>
      state.data?.fines.some((fine) => fine.status === "DISPUTED") ? WAITING_MS : false,
  });
}

function useMyAfterUpdate(id: string) {
  const queryClient = useQueryClient();
  return {
    onSuccess: (next: MyAfter) => queryClient.setQueryData(afterKeys.mine(id), next),
    onError: () => void queryClient.invalidateQueries({ queryKey: afterKeys.mine(id) }),
  };
}

/** C40: disputing a fine or toll with a reason, a note and photos. */
export function useDisputeFine(client: ApiClient, id: string, fineId: string) {
  const slots = usePhotoSlots<EvidenceSlot>({}, (_slot, body) =>
    request(() =>
      client.POST("/api/v1/me/rentals/vehicles/{booking_id}/fines/{fine_id}/photos", {
        params: { path: { booking_id: id, fine_id: fineId } },
        body,
      }),
    ),
  );
  const dispute = useMutation({
    mutationFn: (answer: { reason: FineReason; note: string }) =>
      request(() =>
        client.POST("/api/v1/me/rentals/vehicles/{booking_id}/fines/{fine_id}/dispute", {
          params: { path: { booking_id: id, fine_id: fineId } },
          body: {
            reason: answer.reason,
            note: answer.note.trim(),
            photo_ids: Object.values(slots.sent) as string[],
          },
        }),
      ),
    ...useMyAfterUpdate(id),
  });
  return { ...slots, dispute };
}

/** C40: paying one. The page then asks the server how it went. */
export function usePayFine(
  client: ApiClient,
  id: string,
  openPayment: (attemptId: string) => Promise<Landed>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (fineId: string) => {
      const attempt = await request(() =>
        client.POST("/api/v1/me/rentals/vehicles/{booking_id}/fines/{fine_id}/pay", {
          params: { path: { booking_id: id, fine_id: fineId } },
        }),
      );
      try {
        return await openPayment(attempt.id);
      } catch {
        return "closed" as const;
      }
    },
    onSettled: () => void queryClient.invalidateQueries({ queryKey: afterKeys.mine(id) }),
  });
}

/** C41. */
export function useRateRental(client: ApiClient, id: string) {
  return useMutation({
    mutationFn: (rating: { vehicle: number; partner: number; tags: ReviewTag[]; comment: string }) =>
      request(() =>
        client.POST("/api/v1/me/rentals/vehicles/{booking_id}/review", {
          params: { path: { booking_id: id } },
          body: {
            vehicle_score: rating.vehicle,
            partner_score: rating.partner,
            tags: rating.tags,
            comment: rating.comment.trim(),
          },
        }),
      ),
    ...useMyAfterUpdate(id),
  });
}

/** C42. */
export function useReceipt(client: ApiClient, id: string) {
  return useQuery({
    queryKey: afterKeys.receipt(id),
    queryFn: () =>
      request(() =>
        client.GET("/api/v1/me/rentals/vehicles/{booking_id}/receipt", {
          params: { path: { booking_id: id } },
        }),
      ),
  });
}

// Partner -------------------------------------------------------------------------------------

export function usePartnerAfter(client: ApiClient, id: string, enabled = true) {
  return useQuery({
    queryKey: afterKeys.theirs(id),
    queryFn: () =>
      request(() =>
        client.GET("/api/v1/partner/rentals/vehicles/bookings/{booking_id}/after", {
          params: { path: { booking_id: id } },
        }),
      ),
    enabled,
  });
}

function usePartnerAfterUpdate(id: string) {
  const queryClient = useQueryClient();
  return {
    onSuccess: (next: PartnerAfter) => {
      queryClient.setQueryData(afterKeys.theirs(id), next);
      void queryClient.invalidateQueries({ queryKey: afterKeys.dashboard });
    },
    onError: () => void queryClient.invalidateQueries({ queryKey: afterKeys.theirs(id) }),
  };
}

/** P36: a fine or toll, with a photo of the notice. */
export function useFineForm(client: ApiClient, id: string, rental: PartnerAfter | undefined) {
  const [form, setForm] = useState<FineForm>(emptyFine);
  const [tried, setTried] = useState(false);
  const slots = usePhotoSlots<EvidenceSlot>({}, (_slot, body) =>
    request(() =>
      client.POST("/api/v1/partner/rentals/vehicles/bookings/{booking_id}/fines/photos", {
        params: { path: { booking_id: id } },
        body,
      }),
    ),
  );
  const photoIds = EVIDENCE_SLOTS.flatMap((slot) => slots.sent[slot] ?? []);
  const problems = rental ? fineProblems(form, rental, photoIds.length) : [];
  const sending = useMutation({
    mutationFn: (moment: Date) =>
      request(() =>
        client.POST("/api/v1/partner/rentals/vehicles/bookings/{booking_id}/fines", {
          params: { path: { booking_id: id } },
          body: {
            kind: form.kind,
            occurred_at: moment.toISOString(),
            place: form.place.trim(),
            amount_paise: paiseFrom(form.amount) ?? 0,
            photo_ids: photoIds,
          },
        }),
      ),
    ...usePartnerAfterUpdate(id),
  });
  return {
    ...slots,
    form,
    change: (next: Partial<FineForm>) => setForm((before) => ({ ...before, ...next })),
    problems: tried ? problems : [],
    send: (onDone: () => void): boolean => {
      setTried(true);
      const moment = fineMoment(form);
      if (!moment || problems.length > 0) return false;
      sending.mutate(moment, { onSuccess: onDone });
      return true;
    },
    saving: sending,
  };
}

export function useRateCustomer(client: ApiClient, id: string) {
  return useMutation({
    mutationFn: (score: number) =>
      request(() =>
        client.POST("/api/v1/partner/rentals/vehicles/bookings/{booking_id}/customer-rating", {
          params: { path: { booking_id: id } },
          body: { score },
        }),
      ),
    ...usePartnerAfterUpdate(id),
  });
}

/** P11. */
export function useVehicleDashboard(client: ApiClient, enabled = true) {
  return useQuery({
    queryKey: afterKeys.dashboard,
    queryFn: () => request(() => client.GET("/api/v1/partner/rentals/vehicles/dashboard")),
    enabled,
    refetchInterval: WAITING_MS * 2,
  });
}

/** P39: every vehicle's reviews, or one's. */
export function usePartnerReviews(client: ApiClient, vehicleId: string) {
  return useQuery({
    queryKey: afterKeys.reviews(vehicleId),
    queryFn: () =>
      request(() =>
        client.GET("/api/v1/partner/rentals/vehicles/reviews", {
          params: { query: vehicleId ? { vehicle_id: vehicleId } : {} },
        }),
      ),
  });
}

export function useReplyToReview(client: ApiClient) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ reviewId, reply }: { reviewId: string; reply: string }) =>
      request(() =>
        client.POST("/api/v1/partner/rentals/vehicles/reviews/{review_id}/reply", {
          params: { path: { review_id: reviewId } },
          body: { reply: reply.trim() },
        }),
      ),
    onSettled: () =>
      void queryClient.invalidateQueries({ queryKey: [...vehicleKeys.all, "reviews"] }),
  });
}
