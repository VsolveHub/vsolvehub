import { View, Linking, Pressable } from "react-native";
import { IsoDateField, dayAfter } from "./booking-date";
import { enquiryDate, useBookingInventory } from "./enquiries-ui";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { describeError, usePagedList } from "@vsolve/query/native";
import { Badge, Button, COLOR_TOKENS, Dialog, EmptyState, Field, Input, Select, Text, Textarea, useT } from "@vsolve/mobile-ui";
import { Phone, Plus } from "lucide-react-native";
import { useState } from "react";

import {
  createPartnerManualBooking,
  fetchPartnerStayBookingsPage,
  partnerStayBookingAction,
  type StayBooking,
  type StayBookingAction,
} from "@/features/stays/queries";
import {
  BookingFields,
  canConfirmBooking,
  draftBody,
  emptyBookingDraft,
  todayIso,
  withDefaultRoom,
  type BookingDraft,
} from "@/features/stays/view/booking-fields";
import { roomsKey, fetchRoomProperties } from "../room-management-queries";

type Translate = ReturnType<typeof useT>;

const day = (iso: string) => enquiryDate(`${iso}T12:00:00`);

const STATUS_LABEL: Record<string, string> = {
  BOOKED: "stays.enquiryStatus.confirmed",
  COMPLETED: "stays.enquiryStatus.completed",
  CANCELLED: "stays.enquiryStatus.cancelled",
  NO_SHOW: "stays.enquiryStatus.noShow",
};

const PHASE_LABEL: Record<string, string> = {
  UPCOMING: "stays.booking.phaseUpcoming",
  ONGOING: "stays.booking.phaseOngoing",
};

const ACTION_LABEL: Record<StayBookingAction, string> = {
  extend: "stays.booking.extend",
  set_move_out: "stays.booking.setMoveOut",
  complete: "stays.booking.complete",
  no_show: "stays.booking.noShow",
  cancel: "stays.booking.cancel",
};

const SOURCE_LABEL: Record<string, string> = {
  ENQUIRY: "stays.booking.fromEnquiry",
  VISIT: "stays.booking.fromVisit",
  MANUAL: "stays.booking.fromManual",
};

function tone(booking: StayBooking): "success" | "info" | "neutral" | "danger" {
  if (booking.status === "BOOKED") return booking.phase === "ONGOING" ? "success" : "info";
  if (booking.status === "COMPLETED") return "neutral";
  return "danger";
}

function datesLine(booking: StayBooking, t: Translate): string {
  return booking.check_out
    ? t("stays.booking.dates", { from: day(booking.check_in), to: day(booking.check_out) })
    : t("stays.booking.datesOpen", { from: day(booking.check_in) });
}

/** One booking: who, which room and bed, the dates, and the actions that apply today. */
function BookingCard({
  booking,
  onAction,
}: {
  booking: StayBooking;
  onAction: (booking: StayBooking, action: StayBookingAction) => void;
}) {
  const t = useT();
  const statusKey = booking.status === "BOOKED" ? PHASE_LABEL[booking.phase] : undefined;
  return (
    <View className="flex-col gap-3 rounded-card border border-line p-3">
      <View className="flex-row flex-wrap items-center gap-2">
        <Text className="shrink text-base font-semibold text-navy-900">{booking.guest_name || t("stays.sheet.guest")}</Text>
        <Badge tone={tone(booking)}>{t(statusKey ?? STATUS_LABEL[booking.status] ?? booking.status)}</Badge>
        <Text className="text-xs text-text-secondary">{t(SOURCE_LABEL[booking.source] ?? "")}</Text>
      </View>
      <Text className="text-sm text-text-secondary">
        {booking.property_title} · {booking.room_number}
        {booking.bed_label ? ` · ${booking.bed_label}` : ""} · {booking.unit_name}
      </Text>
      <Text className="text-sm font-semibold text-navy-900">{datesLine(booking, t)}</Text>
      {booking.needs_dates ? (
        <Text className="text-xs font-semibold text-warning-text">{t("stays.booking.needsDates")}</Text>
      ) : null}
      {booking.actions.length > 0 ? (
        <View className="flex-row flex-wrap gap-2">
          {booking.guest_phone ? (
            <Pressable
              accessibilityRole="link"
              onPress={() => void Linking.openURL(`tel:${booking.guest_phone}`)}
              className="flex-row min-h-9 items-center gap-1.5 rounded-control border border-line px-3 text-sm font-semibold text-navy-900 hover:bg-surface-muted"
            >
              <Phone size={16} />
              <Text className="text-sm font-semibold text-text">{t("stays.enquiries.call")}</Text>
            </Pressable>
          ) : null}
          {(booking.actions as StayBookingAction[]).map((action) => (
            <Button
              key={action}
              size="sm"
              variant={action === "extend" || action === "set_move_out" ? "secondary" : "ghost"}
              onPress={() => onAction(booking, action)}
            >
              {t(ACTION_LABEL[action])}
            </Button>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/**
 * The Booked and Past bookings of every property: from enquiries, visits and the host's own
 * manual bookings. Each card offers Extend stay, Complete stay, Didn't move in or Cancel booking
 * when they apply. "+ Add booking" records a walk-in or phone guest.
 */
export function StayBookingsList({ tab }: { tab: "current" | "past" }) {
  const t = useT();
  const qc = useQueryClient();
  const bookings = usePagedList(["partner-stays", "bookings", tab], (cursor) =>
    fetchPartnerStayBookingsPage(cursor, tab),
  );
  const [pending, setPending] = useState<{ booking: StayBooking; action: StayBookingAction } | null>(null);
  const [checkOut, setCheckOut] = useState("");
  const [adding, setAdding] = useState(false);

  const act = useMutation({
    mutationFn: ({ booking, action }: { booking: StayBooking; action: StayBookingAction }) =>
      partnerStayBookingAction(
        booking.id,
        action,
        action === "extend" || action === "set_move_out" ? checkOut || null : undefined,
      ),
    onSuccess: () => {
      setPending(null);
      void qc.invalidateQueries({ queryKey: ["partner-stays"] });
      void qc.invalidateQueries({ queryKey: ["partner-stay-properties"] });
    },
  });

  const open = (booking: StayBooking, action: StayBookingAction) => {
    act.reset();
    setCheckOut(booking.check_out ?? "");
    setPending({ booking, action });
  };
  const changingDate = pending?.action === "extend" || pending?.action === "set_move_out";

  return (
    <View className="flex-col gap-3">
      {tab === "current" ? (
        <View className="flex-row justify-end">
          <Button variant="secondary" icon={<Plus size={16} color={COLOR_TOKENS.textInverse} />} onPress={() => setAdding(true)}>
            {t("stays.booking.add")}
          </Button>
        </View>
      ) : null}
      {bookings.isLoading ? <Text className="text-sm text-text-secondary">{t("common.loading")}</Text> : null}
      {bookings.error ? <Text className="text-sm text-danger-text">{friendlyErrorMessage(bookings.error)}</Text> : null}
      {!bookings.isLoading && !bookings.error && bookings.items.length === 0 ? (
        <EmptyState
          compact
          title={tab === "current" ? t("stays.booking.emptyCurrent") : t("stays.booking.emptyPast")}
          description={t("stays.booking.emptyDescription")}
        />
      ) : null}
      <View className="flex-col gap-3">
        {bookings.items.map((booking) => (
          <View key={booking.id}>
            <BookingCard booking={booking} onAction={open} />
          </View>
        ))}
      </View>
      {bookings.hasMore ? (
        <Button variant="secondary" loading={bookings.loadingMore} onPress={() => void bookings.loadMore()}>
          {t("ui.loadMore.label")}
        </Button>
      ) : null}

      <Dialog scrollable
        open={pending !== null}
        onOpenChange={(next) => !next && setPending(null)}
        title={pending ? t(ACTION_LABEL[pending.action]) : ""}
        description={
          pending
            ? t(`stays.booking.confirm.${pending.action}`, {
                name: pending.booking.guest_name || t("stays.enquiries.theGuest"),
                room: pending.booking.room_number,
              })
            : undefined
        }
        footer={
          <>
            <Button variant="ghost" disabled={act.isPending} onPress={() => setPending(null)}>
              {t("common.back")}
            </Button>
            <Button
              variant={pending?.action === "cancel" || pending?.action === "no_show" ? "danger" : "primary"}
              loading={act.isPending}
              disabled={changingDate && !checkOut && !pending?.booking.monthly}
              onPress={() => pending && act.mutate(pending)}
            >
              {pending ? t(ACTION_LABEL[pending.action]) : ""}
            </Button>
          </>
        }
      >
        {changingDate && pending ? (
          <Field
            label={t("stays.booking.moveOut")}
            description={pending.booking.monthly ? t("stays.booking.moveOutMonthlyHelp") : undefined}
            showOptional={pending.booking.monthly}
          >
            <IsoDateField
              value={checkOut}
              label={t("stays.booking.moveOut")}
              min={pending.booking.check_in >= todayIso() ? dayAfter(pending.booking.check_in) : todayIso()}
              onChange={setCheckOut}
            />
          </Field>
        ) : null}
        {act.error ? (
          <Text accessibilityRole="alert" className="mt-2 text-sm text-danger-text">
            {friendlyErrorMessage(act.error)}
          </Text>
        ) : null}
      </Dialog>

      {adding && <AddBookingDialog open onOpenChange={setAdding} />}
    </View>
  );
}

/** "+ Add booking": a guest who came to the property, called, or booked somewhere else. */
export function AddBookingDialog({
  open,
  onOpenChange,
  propertyId: fixedPropertyId,
  roomId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  propertyId?: string;
  /** Start with this room chosen (booking straight from the room list). */
  roomId?: string;
}) {
  const t = useT();
  const qc = useQueryClient();
  const properties = useQuery({
    queryKey: roomsKey,
    queryFn: fetchRoomProperties,
    enabled: open,
  });
  const choices = (properties.data ?? []).filter((row) => row.listing_status !== "ARCHIVED");
  const [propertyId, setPropertyId] = useState(fixedPropertyId ?? "");
  const property = propertyId || fixedPropertyId || choices[0]?.id || "";
  const { rooms, property: selected } = useBookingInventory(property);
  const monthly = selected?.price_period === "MONTH";
  const [draft, setDraft] = useState<BookingDraft>(() => emptyBookingDraft(todayIso()));
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [note, setNote] = useState("");
  const booking = withDefaultRoom(draft, rooms, roomId);

  const reset = () => {
    setDraft(emptyBookingDraft(todayIso()));
    setName("");
    setPhone("");
    setNote("");
  };
  const save = useMutation({
    mutationFn: () =>
      createPartnerManualBooking({
        property_id: property,
        guest_name: name.trim(),
        guest_phone: phone,
        note: note.trim(),
        ...draftBody(booking),
      }),
    onSuccess: () => {
      reset();
      onOpenChange(false);
      void qc.invalidateQueries({ queryKey: ["partner-stays"] });
      void qc.invalidateQueries({ queryKey: ["partner-stay-properties"] });
    },
  });
  const ready =
    Boolean(choices.some(row => row.id === property) && name.trim()) && phone.length === 10 && canConfirmBooking(booking, rooms, monthly);

  return (
    <Dialog scrollable
      open={open}
      onOpenChange={(next) => {
        if (!next) save.reset();
        onOpenChange(next);
      }}
      title={t("stays.booking.addTitle")}
      description={t("stays.booking.addBody")}
      footer={
        <>
          <Button variant="ghost" disabled={save.isPending} onPress={() => onOpenChange(false)}>
            {t("common.back")}
          </Button>
          <Button loading={save.isPending} disabled={!ready} onPress={() => save.mutate()}>
            {t("stays.booking.addConfirm")}
          </Button>
        </>
      }
    >
      <View className="flex-col gap-3">
        {!fixedPropertyId && choices.length > 1 ? (
          <View className="flex-col gap-1.5">
            <Text className="text-sm font-semibold text-navy-900">{t("stays.booking.property")}</Text>
            <Select
              value={property}
              onChange={(event) => {
                setPropertyId(event.target.value);
                setDraft({ ...draft, roomId: "", bed: null, openEnded: false });
              }}
              className="min-h-11 rounded-control border border-line bg-surface px-3 text-sm text-text"
              options={choices.map((row) => ({ value: row.id, label: row.title }))}
            />
          </View>
        ) : null}
        <Field label={t("stays.booking.guestName")} required>
          <Input accessibilityLabel={t("stays.booking.guestName")} value={name} maxLength={120} onChangeText={setName} />
        </Field>
        <Field label={t("stays.booking.guestPhone")} required>
          <View className="flex-row items-center overflow-hidden rounded-control border border-line-strong bg-surface">
            <Text className="px-3 text-base text-text-secondary">+91</Text>
            <Input
              className="min-w-0 flex-1 rounded-none border-0 border-l border-line-strong"
              accessibilityLabel={t("stays.booking.guestPhone")}
              keyboardType="phone-pad"
              value={phone}
              onChangeText={(raw) => {
                const digits = raw.replace(/\D/g, "");
                setPhone(digits.length > 10 ? digits.replace(/^(91|0)/, "") : digits);
              }}
            />
          </View>
        </Field>
        {properties.isSuccess && choices.length === 0 ?
          <Text>{t("stays.workspace.emptyTitle")}</Text> :
          <BookingFields loading={properties.isLoading} error={properties.error} rooms={rooms} draft={booking} onChange={setDraft} monthly={monthly} />}
        <Field label={t("stays.booking.note")} showOptional>
          <Textarea accessibilityLabel={t("stays.booking.note")} rows={2} maxLength={480} value={note} onChangeText={setNote} />
        </Field>
        <Text className="text-xs text-text-secondary">{t("stays.booking.paymentOutside")}</Text>
        {save.error ? (
          <Text accessibilityRole="alert" className="text-sm text-danger-text">
            {friendlyErrorMessage(save.error)}
          </Text>
        ) : null}
      </View>
    </Dialog>
  );
}

function friendlyErrorMessage(error: unknown, fallback = "") {
  return describeError(error, "mutation").message || fallback;
}
