import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiRequestError, request, type ApiClient, type Schemas } from "@vsolve/api-client";
import { useState } from "react";
import { queryKeys } from "./keys";
import { isValidPin, normalisePin } from "./partner-areas";
import { presetPeriods } from "./partner-hours";
import { measuredAccuracy } from "./partner-preferences";

/**
 * "Add PIN code" on the Partner's Home, the same on the website and in the app (contract 1.162.0).
 *
 * The server decides everything: an open area is added at once, an uncovered PIN waits for
 * Operations, and two answers save nothing until the Partner says more. `MOVE_NEEDED` is asked
 * again with `move_base`, `HOURS_NEEDED` with `weekly_hours`. This module keeps those answers
 * across the retries so the screens stay simple.
 */

export type AreaPins = Schemas["PartnerAreaPins"];
export type AreaPinResult = Schemas["PartnerAreaPinResult"];
export type AreaPinRequest = Schemas["PartnerAreaRequest"];
type AddBody = Schemas["PartnerAreaPinAddRequest"];
type DevicePoint = { latitude: number; longitude: number; accuracy?: number | null };
type Params = Record<string, string | number>;

/** Mon–Sat, 9 AM to 6 PM: onboarding's "Full time" preset, offered when the Partner has no hours. */
export const FULL_TIME_WEEK: NonNullable<AddBody["weekly_hours"]> = presetPeriods("fulltime", [""]).map(
  (day) => ({ weekday: day.weekday, starts_at: day.startsAt, ends_at: day.endsAt }),
);

/** Answers that saved something, after which Home, Profile and the list must be read again. */
const SAVED: ReadonlySet<AreaPinResult["outcome"]> = new Set(["ADDED", "REQUESTED", "AREA_FULL"]);

export interface PinResultView {
  tone: "success" | "info" | "warning";
  title: string;
  message: string;
  params: Params;
  /** What the screen offers next. */
  next: "done" | "move" | "hours" | "chat";
}

/** What to show for the server's answer, as i18n keys. Pure, so both apps read it the same way. */
export function pinResultView(result: AreaPinResult): PinResultView {
  const pin = result.postal_code;
  const params: Params = { pin };
  switch (result.outcome) {
    case "ADDED":
      return { tone: "success", title: "presence.pins.added.title", message: "presence.pins.added.message", params, next: "done" };
    case "ALREADY_YOURS":
      return { tone: "info", title: "presence.pins.already.title", message: "presence.pins.already.message", params, next: "done" };
    case "REQUESTED":
      return { tone: "info", title: "presence.pins.requested.title", message: "presence.pins.requested.message", params, next: "done" };
    case "AREA_FULL":
      return { tone: "info", title: "presence.pins.full.title", message: "presence.pins.full.message", params, next: "done" };
    case "MOVE_NEEDED":
      return {
        tone: "warning",
        title: "presence.pins.move.title",
        message: "presence.pins.move.message",
        params: { pin, km: result.distance_km ?? 0, base: result.base_postal_code },
        next: "move",
      };
    case "HOURS_NEEDED":
      return { tone: "info", title: "presence.pins.hours.title", message: "presence.pins.hours.message", params, next: "hours" };
    case "NOT_ALLOWED":
      return { tone: "warning", title: "presence.pins.notAllowed.title", message: "presence.pins.notAllowed.message", params, next: "chat" };
  }
}

/** The label for a PIN still waiting on Operations. `READY` is offered as "Add now" instead. */
export function pinRequestStatus(status: string): string {
  if (status === "AREA_FULL") return "presence.pins.status.full";
  if (status === "READY") return "presence.pins.status.open";
  return "presence.pins.status.waiting";
}

/** The i18n key for a failed add, and its parameters. */
export function pinErrorKey(error: unknown, maxRequests: number): { key: string; params?: Params } {
  if (error instanceof ApiRequestError) {
    if (error.code === "partner_area_requests_limit") return { key: "presence.pins.limit", params: { max: maxRequests } };
    if (error.code === "postal_code_not_located" && !error.retryable) return { key: "presence.pins.notLocated" };
    if (error.code === "partner_not_approved") return { key: "presence.pins.notApproved" };
    // A move whose old areas keep different weeks (`_common_calendar`): fixed in Your hours.
    if (error.code === "partner_application_incomplete") return { key: "presence.pins.hoursDiffer" };
  }
  return { key: "presence.pins.failed" };
}

export function useAreaPins(client: () => ApiClient, { enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    enabled,
    queryKey: queryKeys.partner.areaPins(),
    queryFn: () => request(() => client().GET("/api/v1/partner/area-pins/")),
    retry: false,
  });
}

export function useRemoveAreaPin(client: () => ApiClient) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (postalCode: string) =>
      request(() =>
        client().DELETE("/api/v1/partner/area-pins/requests/{postal_code}/", {
          params: { path: { postal_code: postalCode } },
        }),
      ),
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.partner.areaPins() }),
    retry: false,
  });
}

/**
 * The Add PIN sheet's state: the typed PIN, "Use my location", and the answer being shown.
 *
 * `answer` keeps the last body sent, so "Yes, I work here now" and "Use these hours" send the
 * same PIN again with one more thing, and a move confirmed first is not lost when hours follow.
 */
export function useAddAreaPin(client: () => ApiClient, currentPosition: () => Promise<DevicePoint>) {
  const queryClient = useQueryClient();
  const [pin, setPinText] = useState("");
  const [invalid, setInvalid] = useState(false);
  const [here, setHere] = useState<{ pin: string; latitude: string; longitude: string } | null>(null);
  const [sent, setSent] = useState<AddBody | null>(null);

  const add = useMutation({
    mutationFn: (body: AddBody) => request(() => client().POST("/api/v1/partner/area-pins/", { body })),
    onMutate: (body) => setSent(body),
    onSuccess: (result) => {
      if (SAVED.has(result.outcome)) void queryClient.invalidateQueries({ queryKey: queryKeys.partner.all });
    },
    retry: false,
  });

  const locate = useMutation({
    mutationFn: async () => {
      const fix = await currentPosition();
      if (!measuredAccuracy(fix.accuracy)) throw new Error("accuracy");
      const body = { latitude: fix.latitude.toFixed(6), longitude: fix.longitude.toFixed(6) };
      const found = await request(() => client().POST("/api/v1/geocoding/reverse/", { body }));
      const code = normalisePin(found.postal_code);
      if (!isValidPin(code)) throw new Error("postal_code");
      return { pin: code, ...body };
    },
    onSuccess: (found) => {
      setHere(found);
      setPinText(found.pin);
      setInvalid(false);
      add.reset();
    },
    retry: false,
  });

  function send(code: string, extra: Partial<AddBody> = {}) {
    const postal = normalisePin(code);
    if (!isValidPin(postal)) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    const position = here?.pin === postal ? { latitude: here.latitude, longitude: here.longitude } : {};
    add.mutate({ postal_code: postal, move_base: false, ...position, ...extra });
  }

  function retry(extra: Partial<AddBody>) {
    if (sent) add.mutate({ ...sent, ...extra });
  }

  function setPin(text: string) {
    setPinText(text.replace(/\D/g, "").slice(0, 6));
    setInvalid(false);
    if (add.isError) add.reset();
  }

  /** Back to an empty PIN box, for "Add another" or after closing the sheet. */
  function reset() {
    setPinText("");
    setInvalid(false);
    setHere(null);
    setSent(null);
    add.reset();
    locate.reset();
  }

  return {
    pin,
    setPin,
    invalid,
    submit: () => send(pin),
    addPin: (code: string) => send(code),
    confirmMove: () => retry({ move_base: true }),
    confirmHours: () => retry({ weekly_hours: FULL_TIME_WEEK }),
    /** "No" to a move, or back from an answer: the PIN stays in the box. */
    back: () => add.reset(),
    result: add.data ?? null,
    error: add.error,
    adding: add.isPending,
    locate: () => locate.mutate(),
    locating: locate.isPending,
    locateFailed: locate.isError,
    reset,
  };
}
