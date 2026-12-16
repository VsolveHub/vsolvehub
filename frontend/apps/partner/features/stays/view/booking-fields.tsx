"use client";

import { useQuery } from "@tanstack/react-query";
import { Field, IsoDateField, useT } from "@vsolve/ui";

import { fetchPartnerStayProperties } from "@/features/stays/queries";
import { RoomChoice } from "@/features/stays/view/stay-record-sheets";

/** Monthly properties (PG, hostel, flat) may book open-ended stays; nightly ones may not. */
export function usePropertyIsMonthly(propertyId: string | undefined | null): boolean {
  const properties = useQuery({
    queryKey: ["partner-stays", "properties"],
    queryFn: fetchPartnerStayProperties,
    enabled: Boolean(propertyId),
  });
  return properties.data?.find((row) => row.id === propertyId)?.price_period === "MONTH";
}

/** Today as `YYYY-MM-DD` in the browser's (India) time. */
export function todayIso(): string {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

/** Room, bed and dates of a booking: what every way of booking a room asks for. */
export interface BookingDraft {
  roomId: string;
  /** 1-based bed in a shared room; `null` books the whole room. */
  bed: number | null;
  checkIn: string;
  checkOut: string;
  /** A monthly stay with no move-out date yet. */
  openEnded: boolean;
}

export const emptyBookingDraft = (checkIn = "", checkOut = ""): BookingDraft => ({
  roomId: "",
  bed: null,
  checkIn,
  checkOut,
  openEnded: false,
});

export type BookableRoom = { id: string; label: string; bedCount?: number };

/** "Bed A", "Bed B" … for a 1-based bed number. */
export function bedName(bed: number, t: ReturnType<typeof useT>): string {
  return t("stays.booking.bed", { letter: String.fromCharCode(64 + bed) });
}

/** The request body a draft becomes. Empty move-out on a monthly stay means open-ended. */
export function draftBody(draft: BookingDraft) {
  return {
    room_id: draft.roomId || null,
    bed: draft.bed,
    check_in: draft.checkIn || null,
    check_out: draft.openEnded ? null : draft.checkOut || null,
  };
}

/**
 * The room (and bed, in a shared room), move-in and move-out. Monthly stays may leave the
 * move-out open; nightly stays always need one. The server checks the dates are free.
 */
export function BookingFields({
  rooms,
  draft,
  onChange,
  monthly,
}: {
  rooms: BookableRoom[];
  draft: BookingDraft;
  onChange: (next: BookingDraft) => void;
  monthly: boolean;
}) {
  const t = useT();
  const room = rooms.find((row) => row.id === draft.roomId);
  const beds = Math.max(room?.bedCount ?? 1, 1);
  const set = (patch: Partial<BookingDraft>) => onChange({ ...draft, ...patch });

  return (
    <div className="flex flex-col gap-3">
      <RoomChoice
        rooms={rooms}
        value={draft.roomId}
        onChange={(roomId) => {
          const next = rooms.find((row) => row.id === roomId);
          set({ roomId, bed: (next?.bedCount ?? 1) > 1 ? 1 : null });
        }}
      />
      {beds > 1 ? (
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-semibold text-navy-900">{t("stays.booking.bedLabel")}</span>
          <select
            value={draft.bed === null ? "" : String(draft.bed)}
            onChange={(event) => set({ bed: event.target.value ? Number(event.target.value) : null })}
            className="h-11 rounded-control border border-line bg-surface px-3 text-sm text-text"
          >
            {Array.from({ length: beds }, (_, index) => (
              <option key={index + 1} value={index + 1}>
                {bedName(index + 1, t)}
              </option>
            ))}
            <option value="">{t("stays.booking.wholeRoom")}</option>
          </select>
          <span className="text-xs text-text-secondary">{t("stays.booking.bedHelp", { count: beds })}</span>
        </label>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("stays.booking.moveIn")} required>
          <IsoDateField value={draft.checkIn} onChange={(checkIn) => set({ checkIn })} />
        </Field>
        <Field
          label={t("stays.booking.moveOut")}
          required={!monthly}
          showOptional={monthly}
          description={monthly ? t("stays.booking.moveOutMonthlyHelp") : undefined}
          descriptionPlacement="after"
        >
          <IsoDateField
            value={draft.openEnded ? "" : draft.checkOut}
            min={draft.checkIn || undefined}
            disabled={draft.openEnded}
            onChange={(checkOut) => set({ checkOut, openEnded: false })}
          />
        </Field>
      </div>
      {monthly ? (
        <label className="flex items-center gap-2 text-sm text-navy-900">
          <input
            type="checkbox"
            checked={draft.openEnded}
            onChange={(event) => set({ openEnded: event.target.checked })}
            className="size-4"
          />
          {t("stays.booking.openEnded")}
        </label>
      ) : null}
    </div>
  );
}

/** Make the first offered room the default, and a bed in a shared room (not the whole room). */
export function withDefaultRoom(draft: BookingDraft, rooms: BookableRoom[]): BookingDraft {
  if (rooms.some((room) => room.id === draft.roomId)) return draft;
  const first = rooms[0];
  return { ...draft, roomId: first?.id ?? "", bed: (first?.bedCount ?? 1) > 1 ? 1 : null };
}
