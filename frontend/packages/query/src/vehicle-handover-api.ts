import { ApiRequestError, request, serverClock, type ApiClient } from "@vsolve/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { friendlyErrorMessage } from "./error-presentation";
import { partnerRentalKeys } from "./partner-vehicle-booking-api";
import { rentalKeys } from "./vehicle-booking-api";
import {
  MAX_ODOMETER_KM,
  conditionProblems,
  firstForm,
  photosBy,
  wholeNumber,
  type ConditionAngle,
  type ConditionForm,
  type ConditionRecord,
  type CustomerHandover,
  type PartnerHandover,
} from "./vehicle-handover";
import { vehicleKeys, type PaperFile } from "./vehicle-listing-api";

/** The handover from both sides. Each app passes its own client. */

const handoverKeys = {
  mine: (id: string) => [...rentalKeys.all, "handover", id] as const,
  papers: (id: string) => [...rentalKeys.all, "papers", id] as const,
  theirs: (id: string) => [...partnerRentalKeys.all, "handover", id] as const,
  licence: (id: string) => [...partnerRentalKeys.all, "handover-licence", id] as const,
};

/** Two people are standing at the vehicle, each waiting for the other's phone. */
const TOGETHER_MS = 5_000;
/** Links work for 10 minutes. */
const LINKS_FRESH_MS = 5 * 60_000;

const errorCode = (error: unknown): string => (error instanceof ApiRequestError ? error.code : "");

type WithLinks<T> = T & { linksAt: number };

/** Every read signs new links. Keep the ones on screen while they work, so photos do not reload. */
export function keepLinks<T extends { condition: ConditionRecord | null }>(
  before: WithLinks<T> | undefined,
  next: T,
  now: number,
): WithLinks<T> {
  const shown = before?.condition;
  const same =
    shown &&
    next.condition &&
    shown.id === next.condition.id &&
    shown.photos.length === next.condition.photos.length &&
    shown.photos.every((photo) => photo.url !== null) &&
    now - before.linksAt < LINKS_FRESH_MS;
  if (!same || !next.condition) return { ...next, linksAt: now };
  return { ...next, condition: { ...next.condition, photos: shown.photos }, linksAt: before.linksAt };
}

// Photos --------------------------------------------------------------------------------------

export type HandoverPhoto =
  | { step: "sending"; percent: number; preview: string }
  | { step: "sent"; id: string; preview: string }
  | { step: "failed"; message: string };

type Photos<Slot extends string> = Partial<Record<Slot, HandoverPhoto>>;
type Declared = { content_type: string; size_bytes: number; sha256: string };
type Grant = { photo_id: string; upload_url: string };

/** Photos sent as soon as they are taken, each in its own place. */
export function usePhotoSlots<Slot extends string>(
  first: Photos<Slot>,
  declare: (slot: Slot, photo: Declared) => Promise<Grant>,
) {
  const [photos, setPhotos] = useState<Photos<Slot>>(first);
  const put = (slot: Slot, photo: HandoverPhoto) => setPhotos((before) => ({ ...before, [slot]: photo }));
  const all = Object.entries(photos) as [Slot, HandoverPhoto][];
  const sent: Partial<Record<Slot, string>> = {};
  for (const [slot, photo] of all) if (photo.step === "sent") sent[slot] = photo.id;
  return {
    photos,
    sent,
    sending: all.some(([, photo]) => photo.step === "sending"),
    refuse: (slot: Slot, message: string) => put(slot, { step: "failed", message }),
    add: async (slot: Slot, file: PaperFile, preview: string, failed: string) => {
      put(slot, { step: "sending", percent: 0, preview });
      try {
        const { sizeBytes, sha256 } = await file.describe();
        const grant = await declare(slot, {
          content_type: file.contentType,
          size_bytes: sizeBytes,
          sha256,
        });
        await file.put(grant.upload_url, (percent) => put(slot, { step: "sending", percent, preview }));
        put(slot, { step: "sent", id: grant.photo_id, preview });
      } catch (error) {
        put(slot, {
          step: "failed",
          message: error instanceof ApiRequestError ? friendlyErrorMessage(error) : failed,
        });
      }
    },
  };
}

// The clock -----------------------------------------------------------------------------------

const CLOCK_MS = 15_000;

/** Milliseconds until this moment by the server's clock, below zero once it has passed. */
export function useTimeLeft(iso: string): number {
  const read = () => Date.parse(iso) - serverClock.now();
  const [left, setLeft] = useState(read);
  useEffect(() => {
    const look = () => setLeft(Date.parse(iso) - serverClock.now());
    look();
    const timer = setInterval(look, CLOCK_MS);
    return () => clearInterval(timer);
  }, [iso]);
  return left;
}

// Customer ------------------------------------------------------------------------------------

/** C29, the code on the booking, and C30. */
export function useMyHandover(client: ApiClient, id: string, enabled = true) {
  const queryClient = useQueryClient();
  const queryKey = handoverKeys.mine(id);
  const query = useQuery({
    queryKey,
    queryFn: async () => {
      const next = await request(() =>
        client.GET("/api/v1/me/rentals/vehicles/{booking_id}/handover", {
          params: { path: { booking_id: id } },
        }),
      );
      return keepLinks(
        queryClient.getQueryData<WithLinks<CustomerHandover>>(queryKey),
        next,
        Date.now(),
      );
    },
    enabled,
    refetchInterval: ({ state }) => (state.data?.step === "DONE" ? false : TOGETHER_MS),
  });
  const started = query.data?.handed_over_at;
  useEffect(() => {
    // The partner has just entered the code, so the booking and the lists are out of date.
    if (!started) return;
    void queryClient.invalidateQueries({ queryKey: rentalKeys.one(id) });
    void queryClient.invalidateQueries({ queryKey: rentalKeys.lists() });
  }, [started, id, queryClient]);
  return query;
}

export type CustomerPhotoSlot = "0" | "1" | "2" | "3";
export const CUSTOMER_PHOTO_SLOTS: readonly CustomerPhotoSlot[] = ["0", "1", "2", "3"];

/** Confirming the record on screen, or saying what is different, with any photos added. */
export function useConditionAnswer(client: ApiClient, id: string, recordId: string) {
  const queryClient = useQueryClient();
  const slots = usePhotoSlots<CustomerPhotoSlot>({}, (_slot, body) =>
    request(() =>
      client.POST("/api/v1/me/rentals/vehicles/{booking_id}/handover/photos", {
        params: { path: { booking_id: id } },
        body,
      }),
    ),
  );
  const answer = useMutation({
    mutationFn: ({ matches, difference }: { matches: boolean; difference: string }) =>
      request(() =>
        client.POST("/api/v1/me/rentals/vehicles/{booking_id}/handover", {
          params: { path: { booking_id: id } },
          body: {
            record_id: recordId,
            matches,
            difference: difference.trim(),
            photo_ids: Object.values(slots.sent) as string[],
          },
        }),
      ),
    onSuccess: (next) =>
      queryClient.setQueryData(handoverKeys.mine(id), keepLinks(undefined, next, Date.now())),
    // The partner may have sent another record meanwhile.
    onError: () => void queryClient.invalidateQueries({ queryKey: handoverKeys.mine(id) }),
  });
  return { ...slots, answer };
}

/** The registration and insurance. Asked for only while the sheet is open, and not kept. */
export function useVehiclePapers(client: ApiClient, id: string, open: boolean) {
  return useQuery({
    queryKey: handoverKeys.papers(id),
    queryFn: () =>
      request(() =>
        client.GET("/api/v1/me/rentals/vehicles/{booking_id}/papers", {
          params: { path: { booking_id: id } },
        }),
      ),
    enabled: open,
    gcTime: 0,
    staleTime: LINKS_FRESH_MS,
  });
}

// Partner -------------------------------------------------------------------------------------

export function usePartnerHandover(client: ApiClient, id: string) {
  const queryClient = useQueryClient();
  const queryKey = handoverKeys.theirs(id);
  return useQuery({
    queryKey,
    queryFn: async () => {
      const next = await request(() =>
        client.GET("/api/v1/partner/rentals/vehicles/bookings/{booking_id}/handover", {
          params: { path: { booking_id: id } },
        }),
      );
      return keepLinks(queryClient.getQueryData<WithLinks<PartnerHandover>>(queryKey), next, Date.now());
    },
    // Waiting for the customer, for Operations, or for the handover to open.
    refetchInterval: ({ state }) => {
      const now = state.data;
      if (!now) return false;
      return now.step === "WAITING" || now.blocked === "licence_mismatch" || now.blocked === "handover_too_early"
        ? TOGETHER_MS
        : false;
    },
  });
}

/** The customer's licence, from the payment on. The server records every look, so it is read once and not kept. */
export function useHandoverLicence(client: ApiClient, id: string) {
  return useQuery({
    queryKey: handoverKeys.licence(id),
    queryFn: () =>
      request(() =>
        client.GET("/api/v1/partner/rentals/vehicles/bookings/{booking_id}/handover/licence", {
          params: { path: { booking_id: id } },
        }),
      ),
    gcTime: 0,
    staleTime: LINKS_FRESH_MS,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

function useHandoverUpdate(id: string) {
  const queryClient = useQueryClient();
  return {
    onSuccess: (next: PartnerHandover) => {
      queryClient.setQueryData(handoverKeys.theirs(id), keepLinks(undefined, next, Date.now()));
      if (next.step !== "DONE") return;
      // The booking is on rent now, in every list that shows it.
      for (const key of ["partner-rentals", "partner-rental-bookings"]) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
      void queryClient.invalidateQueries({ queryKey: partnerRentalKeys.one(id) });
      void queryClient.invalidateQueries({ queryKey: [...partnerRentalKeys.all, "list"] });
      void queryClient.invalidateQueries({ queryKey: [...vehicleKeys.all, "list"] });
    },
    // The state on screen was out of date.
    onError: () => void queryClient.invalidateQueries({ queryKey: handoverKeys.theirs(id) }),
  };
}

/** P25: whether the original matches. */
export function useLicenceCheck(client: ApiClient, id: string) {
  return useMutation({
    mutationFn: (matches: boolean) =>
      request(() =>
        client.POST("/api/v1/partner/rentals/vehicles/bookings/{booking_id}/handover/licence", {
          params: { path: { booking_id: id } },
          body: { matches },
        }),
      ),
    ...useHandoverUpdate(id),
  });
}

/** P26: the customer's code. */
export function useHandoverCode(client: ApiClient, id: string) {
  const enter = useMutation({
    mutationFn: (code: string) =>
      request(() =>
        client.POST("/api/v1/partner/rentals/vehicles/bookings/{booking_id}/handover", {
          params: { path: { booking_id: id } },
          body: { code },
        }),
      ),
    ...useHandoverUpdate(id),
  });
  return { ...enter, wrong: errorCode(enter.error) === "handover_pin_invalid" };
}

/** P26: the condition record, or its update after a difference. */
export function useConditionForm(
  client: ApiClient,
  id: string,
  handover: PartnerHandover,
  vehicle: { fuel: string },
) {
  const [form, setForm] = useState(() => firstForm(handover, vehicle));
  const [tried, setTried] = useState(false);
  const before: Photos<ConditionAngle> = {};
  for (const photo of photosBy(handover.condition, "PARTNER")) {
    before[photo.angle] = { step: "sent", id: photo.id, preview: photo.url ?? "" };
  }
  const slots = usePhotoSlots<ConditionAngle>(before, (angle, body) =>
    request(() =>
      client.POST("/api/v1/partner/rentals/vehicles/bookings/{booking_id}/handover/photos", {
        params: { path: { booking_id: id } },
        body: { angle, ...body },
      }),
    ),
  );
  const problems = conditionProblems(form, handover.angles, slots.sent);
  const sending = useMutation({
    mutationFn: (record: { odometer: number; fuel: number }) =>
      request(() =>
        client.POST("/api/v1/partner/rentals/vehicles/bookings/{booking_id}/handover/condition", {
          params: { path: { booking_id: id } },
          body: {
            odometer_km: record.odometer,
            fuel_percent: record.fuel,
            marks: form.marks.trim(),
            items: [...form.items],
            photo_ids: handover.angles.flatMap((angle) => slots.sent[angle] ?? []),
          },
        }),
      ),
    ...useHandoverUpdate(id),
  });
  return {
    form,
    change: (change: Partial<ConditionForm>) => setForm((now) => ({ ...now, ...change })),
    ...slots,
    problems: tried ? problems : [],
    busy: sending.isPending,
    refused: sending.isError ? friendlyErrorMessage(sending.error) : null,
    /** False when something is missing, so the page can go to it. */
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
