import { request, type ApiClient } from "@vsolve/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { friendlyErrorMessage } from "./error-presentation";
import { partnerRentalKeys } from "./partner-vehicle-booking-api";
import { rentalKeys } from "./vehicle-booking-api";
import type { Landed } from "./vehicle-booking";
import { MAX_ODOMETER_KM, wholeNumber, type ConditionAngle } from "./vehicle-handover";
import { usePhotoSlots } from "./vehicle-handover-api";
import { vehicleKeys } from "./vehicle-listing-api";
import {
  MAX_EVIDENCE_PHOTOS,
  claimPaise,
  inspectionProblems,
  type ClaimKind,
  type Claims,
  type DisputeReason,
  type InspectionForm,
  type VehicleReturn,
} from "./vehicle-return";

/** The return from both sides. Each app passes its own client. */

const returnKeys = {
  mine: (id: string) => [...rentalKeys.all, "return", id] as const,
  theirs: (id: string) => [...partnerRentalKeys.all, "return", id] as const,
};

/** One side is waiting for the other to act. */
const WAITING_MS = 15_000;

const waiting = (data: VehicleReturn | undefined): number | false =>
  !data || data.step === "SETTLED" || data.step === "BALANCE" ? false : WAITING_MS;

/** A photo's place in a form that has up to four of them. */
export type EvidenceSlot = "0" | "1" | "2" | "3";
export const EVIDENCE_SLOTS: readonly EvidenceSlot[] = ["0", "1", "2", "3"].slice(
  0,
  MAX_EVIDENCE_PHOTOS,
) as EvidenceSlot[];

// Customer ------------------------------------------------------------------------------------

export function useMyReturn(client: ApiClient, id: string, enabled = true) {
  return useQuery({
    queryKey: returnKeys.mine(id),
    queryFn: () =>
      request(() =>
        client.GET("/api/v1/me/rentals/vehicles/{booking_id}/return", {
          params: { path: { booking_id: id } },
        }),
      ),
    enabled,
    refetchInterval: ({ state }) => waiting(state.data),
  });
}

/** The page is kept up to date from each answer, and the booking and lists with it. */
function useMyUpdate(id: string) {
  const queryClient = useQueryClient();
  return {
    onSuccess: (next: VehicleReturn) => {
      queryClient.setQueryData(returnKeys.mine(id), next);
      void queryClient.invalidateQueries({ queryKey: rentalKeys.one(id) });
      void queryClient.invalidateQueries({ queryKey: rentalKeys.lists() });
    },
    onError: () => void queryClient.invalidateQueries({ queryKey: returnKeys.mine(id) }),
  };
}

/** C34: "I've returned the vehicle". */
export function useReportReturn(client: ApiClient, id: string) {
  return useMutation({
    mutationFn: () =>
      request(() =>
        client.POST("/api/v1/me/rentals/vehicles/{booking_id}/return", {
          params: { path: { booking_id: id } },
        }),
      ),
    ...useMyUpdate(id),
  });
}

/** C37: accepting a charge, or disputing it with a reason, a note and photos. */
export function useChargeReply(client: ApiClient, id: string, chargeId: string) {
  const slots = usePhotoSlots<EvidenceSlot>({}, (_slot, body) =>
    request(() =>
      client.POST("/api/v1/me/rentals/vehicles/{booking_id}/return/photos", {
        params: { path: { booking_id: id } },
        body,
      }),
    ),
  );
  const reply = useMutation({
    mutationFn: (answer: { accept: boolean; reason?: DisputeReason; note?: string }) =>
      request(() =>
        client.POST("/api/v1/me/rentals/vehicles/{booking_id}/return/charges/{charge_id}/reply", {
          params: { path: { booking_id: id, charge_id: chargeId } },
          body: {
            accept: answer.accept,
            reason: answer.reason ?? "",
            note: answer.note?.trim() ?? "",
            photo_ids: answer.accept ? [] : (Object.values(slots.sent) as string[]),
          },
        }),
      ),
    ...useMyUpdate(id),
  });
  return { ...slots, reply };
}

/** C38: paying what is above the deposit. The page then asks the server how it went. */
export function usePayBalance(
  client: ApiClient,
  id: string,
  openPayment: (attemptId: string) => Promise<Landed>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const attempt = await request(() =>
        client.POST("/api/v1/me/rentals/vehicles/{booking_id}/return/pay", {
          params: { path: { booking_id: id } },
        }),
      );
      try {
        return await openPayment(attempt.id);
      } catch {
        return "closed" as const;
      }
    },
    onSettled: () => void queryClient.invalidateQueries({ queryKey: returnKeys.mine(id) }),
  });
}

// Partner -------------------------------------------------------------------------------------

export function usePartnerReturn(client: ApiClient, id: string) {
  return useQuery({
    queryKey: returnKeys.theirs(id),
    queryFn: () =>
      request(() =>
        client.GET("/api/v1/partner/rentals/vehicles/bookings/{booking_id}/return", {
          params: { path: { booking_id: id } },
        }),
      ),
    refetchInterval: ({ state }) => waiting(state.data),
  });
}

function usePartnerUpdate(id: string) {
  const queryClient = useQueryClient();
  return {
    onSuccess: (next: VehicleReturn) => {
      queryClient.setQueryData(returnKeys.theirs(id), next);
      for (const key of ["partner-rentals", "partner-rental-bookings"]) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
      void queryClient.invalidateQueries({ queryKey: partnerRentalKeys.one(id) });
      void queryClient.invalidateQueries({ queryKey: [...partnerRentalKeys.all, "list"] });
      void queryClient.invalidateQueries({ queryKey: [...vehicleKeys.all, "list"] });
    },
    onError: () => void queryClient.invalidateQueries({ queryKey: returnKeys.theirs(id) }),
  };
}

export function useNotReturned(client: ApiClient, id: string) {
  return useMutation({
    mutationFn: () =>
      request(() =>
        client.POST("/api/v1/partner/rentals/vehicles/bookings/{booking_id}/return/not-returned", {
          params: { path: { booking_id: id } },
        }),
      ),
    ...usePartnerUpdate(id),
  });
}

/** P31: the closing readings and a photo of each side. */
export function useInspectionForm(client: ApiClient, id: string, data: VehicleReturn, electric: boolean) {
  const [form, setForm] = useState<InspectionForm>({ odometer: "", fuel: electric ? "" : "100" });
  const [tried, setTried] = useState(false);
  const slots = usePhotoSlots<ConditionAngle>({}, (angle, body) =>
    request(() =>
      client.POST("/api/v1/partner/rentals/vehicles/bookings/{booking_id}/return/photos", {
        params: { path: { booking_id: id } },
        body: { angle, ...body },
      }),
    ),
  );
  const problems = inspectionProblems(form, data, slots.sent);
  const sending = useMutation({
    mutationFn: (record: { odometer: number; fuel: number }) =>
      request(() =>
        client.POST("/api/v1/partner/rentals/vehicles/bookings/{booking_id}/return/inspection", {
          params: { path: { booking_id: id } },
          body: {
            odometer_km: record.odometer,
            fuel_percent: record.fuel,
            photo_ids: (data.angles as ConditionAngle[]).flatMap((angle) => slots.sent[angle] ?? []),
          },
        }),
      ),
    ...usePartnerUpdate(id),
  });
  return {
    form,
    change: (change: Partial<InspectionForm>) => setForm((now) => ({ ...now, ...change })),
    ...slots,
    problems: tried ? problems : [],
    busy: sending.isPending,
    refused: sending.isError ? friendlyErrorMessage(sending.error) : null,
    submit: (): boolean => {
      setTried(true);
      const odometer = wholeNumber(form.odometer, MAX_ODOMETER_KM);
      const fuel = wholeNumber(form.fuel, 100);
      if (problems.length > 0 || odometer === null || fuel === null) return false;
      sending.mutate({ odometer, fuel });
      return true;
    },
  };
}

export type ClaimProblem = "amount" | "photo";

/** P33 and P34: the claims, with proof photos for each. */
export function useClaimsForm(client: ApiClient, id: string) {
  const [claims, setClaims] = useState<Claims>({});
  const [tried, setTried] = useState(false);
  /** Each photo's place is "KIND:number". */
  const slots = usePhotoSlots<`${ClaimKind}:${EvidenceSlot}`>({}, (_slot, body) =>
    request(() =>
      client.POST("/api/v1/partner/rentals/vehicles/bookings/{booking_id}/return/evidence", {
        params: { path: { booking_id: id } },
        body,
      }),
    ),
  );
  const photoIds = (kind: ClaimKind): string[] =>
    EVIDENCE_SLOTS.flatMap((slot) => slots.sent[`${kind}:${slot}`] ?? []);
  const kinds = Object.keys(claims) as ClaimKind[];
  const problems: Partial<Record<ClaimKind, ClaimProblem>> = {};
  for (const kind of kinds) {
    if (claimPaise(claims[kind]!) === null) problems[kind] = "amount";
    else if (kind === "DAMAGE" && photoIds(kind).length === 0) problems[kind] = "photo";
  }
  const sending = useMutation({
    mutationFn: () =>
      request(() =>
        client.POST("/api/v1/partner/rentals/vehicles/bookings/{booking_id}/return/charges", {
          params: { path: { booking_id: id } },
          body: {
            claims: kinds.map((kind) => ({
              kind,
              amount_paise: claimPaise(claims[kind]!) ?? 0,
              note: claims[kind]!.note.trim(),
              photo_ids: photoIds(kind),
            })),
          },
        }),
      ),
    ...usePartnerUpdate(id),
  });
  return {
    claims,
    toggle: (kind: ClaimKind) =>
      setClaims((now) => {
        const { [kind]: chosen, ...rest } = now;
        return chosen ? (rest as Claims) : { ...now, [kind]: { amount: "", note: "" } };
      }),
    change: (kind: ClaimKind, change: Partial<{ amount: string; note: string }>) =>
      setClaims((now) => ({ ...now, [kind]: { ...now[kind]!, ...change } })),
    ...slots,
    problems: tried ? problems : {},
    busy: sending.isPending,
    refused: sending.isError ? friendlyErrorMessage(sending.error) : null,
    submit: (): boolean => {
      setTried(true);
      if (Object.keys(problems).length > 0 || slots.sending) return false;
      sending.mutate();
      return true;
    },
  };
}
