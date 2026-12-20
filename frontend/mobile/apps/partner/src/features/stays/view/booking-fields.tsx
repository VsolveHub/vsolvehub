import { View, Switch } from "react-native";
import { Text, Select, Field, useT } from "@vsolve/mobile-ui";
import { describeError } from "@vsolve/query/native";
import { IsoDateField, dayAfter } from "./booking-date";
import { EnquiryRoomChoice as RoomChoice } from "./enquiries-ui";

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

export function canConfirmBooking(draft: BookingDraft, rooms: BookableRoom[], monthly: boolean, unnumberedEnquiry = false) {
  if (!draft.checkIn || (!unnumberedEnquiry && !rooms.some(room => room.id === draft.roomId))) return false;
  if (draft.openEnded || !draft.checkOut) return monthly;
  return draft.checkOut > draft.checkIn;
}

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
  loading,
  error,
}: {
  loading?: boolean;
  error?: unknown;
  rooms: BookableRoom[];
  draft: BookingDraft;
  onChange: (next: BookingDraft) => void;
  monthly: boolean;
}) {
  const t = useT();
  if (loading) return <Text>{t("common.loading")}</Text>;
  if (error) return <Text accessibilityRole="alert" className="text-danger-text">{describeError(error, "read").message}</Text>;
  const room = rooms.find((row) => row.id === draft.roomId);
  const beds = Math.max(room?.bedCount ?? 1, 1);
  const set = (patch: Partial<BookingDraft>) => onChange({ ...draft, ...patch });

  return (
    <View className="flex-col gap-3">
      <RoomChoice
        rooms={rooms}
        value={draft.roomId}
        onChange={(roomId) => {
          const next = rooms.find((row) => row.id === roomId);
          set({ roomId, bed: (next?.bedCount ?? 1) > 1 ? 1 : null });
        }}
      />
      {beds > 1 ? (
        <View className="flex-col gap-1.5">
          <Text className="text-sm font-semibold text-navy-900">{t("stays.booking.bedLabel")}</Text>
          <Select
            value={draft.bed === null ? "" : String(draft.bed)}
            onChange={(event) => set({ bed: event.target.value ? Number(event.target.value) : null })}
            className="min-h-11 rounded-control border border-line bg-surface px-3 text-sm text-text"
            options={[
              ...Array.from({ length: beds }, (_, i) => ({ value: String(i + 1), label: bedName(i + 1, t) })),
              { value: "", label: t("stays.booking.wholeRoom") },
            ]}
          />
          <Text className="text-xs text-text-secondary">{t("stays.booking.bedHelp", { count: beds })}</Text>
        </View>
      ) : null}
      <View className="gap-3">
        <Field label={t("stays.booking.moveIn")} required>
          <IsoDateField
            label={t("stays.booking.moveIn")}
            value={draft.checkIn}
            onChange={(checkIn) => set({ checkIn, checkOut: draft.checkOut > checkIn ? draft.checkOut : "" })}
          />
        </Field>
        <Field
          label={t("stays.booking.moveOut")}
          required={!monthly}
          showOptional={monthly}
          description={monthly ? t("stays.booking.moveOutMonthlyHelp") : undefined}
        >
          <IsoDateField
            value={draft.openEnded ? "" : draft.checkOut}
            label={t("stays.booking.moveOut")}
            min={draft.checkIn ? dayAfter(draft.checkIn) : undefined}
            disabled={draft.openEnded}
            onChange={(checkOut) => set({ checkOut, openEnded: false })}
          />
        </Field>
      </View>
      {monthly ? (
        <View className="flex-row items-center gap-2 text-sm text-navy-900">
          <Switch accessibilityLabel={t("stays.booking.openEnded")} value={draft.openEnded} onValueChange={(openEnded) => set({ openEnded })} />
          <Text className="flex-1 text-sm text-navy-900">{t("stays.booking.openEnded")}</Text>
        </View>
      ) : null}
    </View>
  );
}

/** Make the first offered room the default, and a bed in a shared room (not the whole room). */
export function withDefaultRoom(draft: BookingDraft, rooms: BookableRoom[], preferredId?: string): BookingDraft {
  if (rooms.some((room) => room.id === draft.roomId)) return draft;
  const first = preferredId ? rooms.find(room => room.id === preferredId) : rooms[0];
  return { ...draft, roomId: first?.id ?? "", bed: (first?.bedCount ?? 1) > 1 ? 1 : null };
}
