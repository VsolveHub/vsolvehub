import { request, type ApiClient } from "@vsolve/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { friendlyErrorMessage } from "./error-presentation";
import { partnerRentalKeys } from "./partner-vehicle-booking-api";
import { rentalKeys } from "./vehicle-booking-api";
import type { Landed } from "./vehicle-booking";
import { usePhotoSlots } from "./vehicle-handover-api";
import { EVIDENCE_SLOTS, type EvidenceSlot } from "./vehicle-return-api";
import type { ReportKind, VehicleRoad } from "./vehicle-road";

/** A rental on the road, from both sides. Each app passes its own client. */

const roadKeys = {
  mine: (id: string) => [...rentalKeys.all, "road", id] as const,
  theirs: (id: string) => [...partnerRentalKeys.all, "road", id] as const,
};

/** Either side may be waiting for the other. */
const REFRESH_MS = 20_000;

// Customer ------------------------------------------------------------------------------------

export function useMyRoad(client: ApiClient, id: string, enabled = true) {
  return useQuery({
    queryKey: roadKeys.mine(id),
    queryFn: () =>
      request(() =>
        client.GET("/api/v1/me/rentals/vehicles/{booking_id}/road", {
          params: { path: { booking_id: id } },
        }),
      ),
    enabled,
    refetchInterval: REFRESH_MS,
  });
}

function useMyUpdate(id: string) {
  const queryClient = useQueryClient();
  return {
    onSuccess: (next: VehicleRoad) => queryClient.setQueryData(roadKeys.mine(id), next),
    onError: () => void queryClient.invalidateQueries({ queryKey: roadKeys.mine(id) }),
  };
}

export function useExtensionQuote(client: ApiClient, id: string, days: number, enabled: boolean) {
  return useQuery({
    queryKey: [...roadKeys.mine(id), "quote", days],
    queryFn: () =>
      request(() =>
        client.GET("/api/v1/me/rentals/vehicles/{booking_id}/extension", {
          params: { path: { booking_id: id }, query: { days } },
        }),
      ),
    enabled,
    retry: false,
  });
}

export function useRequestExtension(client: ApiClient, id: string) {
  return useMutation({
    mutationFn: (days: number) =>
      request(() =>
        client.POST("/api/v1/me/rentals/vehicles/{booking_id}/extension", {
          params: { path: { booking_id: id } },
          body: { days },
        }),
      ),
    ...useMyUpdate(id),
  });
}

/** Paying for the agreed days. The page then asks the server how it went. */
export function usePayExtension(
  client: ApiClient,
  id: string,
  openPayment: (attemptId: string) => Promise<Landed>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const attempt = await request(() =>
        client.POST("/api/v1/me/rentals/vehicles/{booking_id}/extension/pay", {
          params: { path: { booking_id: id } },
        }),
      );
      try {
        return await openPayment(attempt.id);
      } catch {
        return "closed" as const;
      }
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: roadKeys.mine(id) });
      void queryClient.invalidateQueries({ queryKey: rentalKeys.one(id) });
    },
  });
}

export interface ReportForm {
  description: string;
  reportNumber: string;
  place: string;
  position: { latitude: number; longitude: number } | null;
}

const EMPTY_REPORT: ReportForm = { description: "", reportNumber: "", place: "", position: null };

/** C33: what happened, where, and photos of it. */
export function useReportForm(client: ApiClient, id: string, kind: ReportKind) {
  const [form, setForm] = useState<ReportForm>(EMPTY_REPORT);
  const [tried, setTried] = useState(false);
  const slots = usePhotoSlots<EvidenceSlot>({}, (_slot, body) =>
    request(() =>
      client.POST("/api/v1/me/rentals/vehicles/{booking_id}/cases/photos", {
        params: { path: { booking_id: id } },
        body,
      }),
    ),
  );
  const sending = useMutation({
    mutationFn: () =>
      request(() =>
        client.POST("/api/v1/me/rentals/vehicles/{booking_id}/cases", {
          params: { path: { booking_id: id } },
          body: {
            kind,
            description: form.description.trim(),
            report_number: form.reportNumber.trim(),
            place: form.place.trim(),
            latitude: form.position ? form.position.latitude.toFixed(6) : null,
            longitude: form.position ? form.position.longitude.toFixed(6) : null,
            photo_ids: EVIDENCE_SLOTS.flatMap((slot) => slots.sent[slot] ?? []),
          },
        }),
      ),
    ...useMyUpdate(id),
  });
  const missing = form.description.trim() === "";
  return {
    form,
    change: (change: Partial<ReportForm>) => setForm((now) => ({ ...now, ...change })),
    ...slots,
    missing: tried && missing,
    busy: sending.isPending,
    done: sending.data ?? null,
    refused: sending.isError ? friendlyErrorMessage(sending.error) : null,
    submit: (): boolean => {
      setTried(true);
      if (missing || slots.sending) return false;
      sending.mutate();
      return true;
    },
  };
}

// Partner -------------------------------------------------------------------------------------

export function usePartnerRoad(client: ApiClient, id: string) {
  return useQuery({
    queryKey: roadKeys.theirs(id),
    queryFn: () =>
      request(() =>
        client.GET("/api/v1/partner/rentals/vehicles/bookings/{booking_id}/road", {
          params: { path: { booking_id: id } },
        }),
      ),
    refetchInterval: REFRESH_MS,
  });
}

function usePartnerUpdate(id: string) {
  const queryClient = useQueryClient();
  return {
    onSuccess: (next: VehicleRoad) => queryClient.setQueryData(roadKeys.theirs(id), next),
    onError: () => void queryClient.invalidateQueries({ queryKey: roadKeys.theirs(id) }),
  };
}

export function useAnswerExtension(client: ApiClient, id: string, extensionId: string) {
  return useMutation({
    mutationFn: (approve: boolean) =>
      request(() =>
        client.POST("/api/v1/partner/rentals/vehicles/bookings/{booking_id}/extensions/{extension_id}", {
          params: { path: { booking_id: id, extension_id: extensionId } },
          body: { approve },
        }),
      ),
    ...usePartnerUpdate(id),
  });
}

export function useReportOverdue(client: ApiClient, id: string) {
  return useMutation({
    mutationFn: () =>
      request(() =>
        client.POST("/api/v1/partner/rentals/vehicles/bookings/{booking_id}/overdue", {
          params: { path: { booking_id: id } },
        }),
      ),
    ...usePartnerUpdate(id),
  });
}

export function useHelping(client: ApiClient, id: string) {
  return useMutation({
    mutationFn: (caseId: string) =>
      request(() =>
        client.POST("/api/v1/partner/rentals/vehicles/bookings/{booking_id}/cases/{incident_id}/helping", {
          params: { path: { booking_id: id, incident_id: caseId } },
        }),
      ),
    ...usePartnerUpdate(id),
  });
}
