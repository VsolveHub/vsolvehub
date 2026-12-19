"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { friendlyErrorMessage, usePagedList } from "@vsolve/query";
import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  Field,
  Input,
  IsoDateField,
  LoadMore,
  PhoneField,
  Textarea,
  formatDate,
  useT,
} from "@vsolve/ui";
import { Phone, Plus } from "lucide-react";
import { useState } from "react";

import {
  createPartnerManualBooking,
  fetchPartnerStayBookingsPage,
  fetchPartnerStayProperties,
  partnerStayBookingAction,
  type StayBooking,
  type StayBookingAction,
} from "@/features/stays/queries";
import {
  BookingFields,
  draftBody,
  emptyBookingDraft,
  todayIso,
  usePropertyIsMonthly,
  withDefaultRoom,
  type BookingDraft,
} from "@/features/stays/view/booking-fields";
import { useBookableRooms } from "@/features/stays/view/stay-record-sheets";

type Translate = ReturnType<typeof useT>;

const day = (iso: string) => formatDate(`${iso}T12:00:00`);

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
    <div className="flex flex-col gap-3 rounded-card border border-line p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-navy-900">{booking.guest_name || t("stays.sheet.guest")}</span>
        <Badge tone={tone(booking)}>{t(statusKey ?? STATUS_LABEL[booking.status] ?? booking.status)}</Badge>
        <span className="text-xs text-text-secondary">{t(SOURCE_LABEL[booking.source] ?? "")}</span>
      </div>
      <p className="text-sm text-text-secondary">
        {booking.property_title} · {booking.room_number}
        {booking.bed_label ? ` · ${booking.bed_label}` : ""} · {booking.unit_name}
      </p>
      <p className="text-sm font-semibold text-navy-900">{datesLine(booking, t)}</p>
      {booking.needs_dates ? (
        <p className="text-xs font-semibold text-warning-text">{t("stays.booking.needsDates")}</p>
      ) : null}
      {booking.actions.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {booking.guest_phone ? (
            <a
              href={`tel:${booking.guest_phone}`}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-control border border-line px-3 text-sm font-semibold text-navy-900 hover:bg-surface-muted"
            >
              <Phone className="size-4" aria-hidden />
              {t("stays.enquiries.call")}
            </a>
          ) : null}
          {(booking.actions as StayBookingAction[]).map((action) => (
            <Button
              key={action}
              size="sm"
              variant={action === "extend" || action === "set_move_out" ? "secondary" : "ghost"}
              onClick={() => onAction(booking, action)}
            >
              {t(ACTION_LABEL[action])}
            </Button>
          ))}
        </div>
      ) : null}
    </div>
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
    },
  });

  const open = (booking: StayBooking, action: StayBookingAction) => {
    act.reset();
    setCheckOut(booking.check_out ?? "");
    setPending({ booking, action });
  };
  const changingDate = pending?.action === "extend" || pending?.action === "set_move_out";

  return (
    <div className="flex flex-col gap-3">
      {tab === "current" ? (
        <div className="flex justify-end">
          <Button variant="secondary" onClick={() => setAdding(true)}>
            <Plus className="size-4" aria-hidden />
            {t("stays.booking.add")}
          </Button>
        </div>
      ) : null}
      {bookings.isLoading ? <p className="text-sm text-text-secondary">{t("common.loading")}</p> : null}
      {bookings.error ? <p className="text-sm text-danger-text">{friendlyErrorMessage(bookings.error)}</p> : null}
      {!bookings.isLoading && !bookings.error && bookings.items.length === 0 ? (
        <EmptyState
          compact
          title={tab === "current" ? t("stays.booking.emptyCurrent") : t("stays.booking.emptyPast")}
          description={t("stays.booking.emptyDescription")}
        />
      ) : null}
      <ul className="flex flex-col gap-3">
        {bookings.items.map((booking) => (
          <li key={booking.id}>
            <BookingCard booking={booking} onAction={open} />
          </li>
        ))}
      </ul>
      <LoadMore hasMore={bookings.hasMore} loading={bookings.loadingMore} onLoadMore={bookings.loadMore} />

      <Dialog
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
            <Button variant="ghost" disabled={act.isPending} onClick={() => setPending(null)}>
              {t("common.back")}
            </Button>
            <Button
              variant={pending?.action === "cancel" || pending?.action === "no_show" ? "danger" : "primary"}
              loading={act.isPending}
              disabled={changingDate && !checkOut && !pending?.booking.monthly}
              onClick={() => pending && act.mutate(pending)}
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
            descriptionPlacement="after"
            showOptional={pending.booking.monthly}
          >
            <IsoDateField
              value={checkOut}
              min={pending.booking.check_in > todayIso() ? pending.booking.check_in : todayIso()}
              onChange={setCheckOut}
            />
          </Field>
        ) : null}
        {act.error ? (
          <p role="alert" className="mt-2 text-sm text-danger-text">
            {friendlyErrorMessage(act.error)}
          </p>
        ) : null}
      </Dialog>

      <AddBookingDialog open={adding} onOpenChange={setAdding} />
    </div>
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
    queryKey: ["partner-stays", "properties"],
    queryFn: fetchPartnerStayProperties,
    enabled: open,
  });
  const choices = (properties.data ?? []).filter((row) => row.listing_status !== "ARCHIVED");
  const [propertyId, setPropertyId] = useState(fixedPropertyId ?? "");
  const property = propertyId || fixedPropertyId || choices[0]?.id || "";
  const rooms = useBookableRooms(property || undefined);
  const monthly = usePropertyIsMonthly(property);
  const [draft, setDraft] = useState<BookingDraft>(() => {
    const start = emptyBookingDraft(todayIso());
    return roomId ? { ...start, roomId } : start;
  });
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [note, setNote] = useState("");
  const booking = withDefaultRoom(draft, rooms);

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
    },
  });
  const ready =
    Boolean(property && booking.roomId && booking.checkIn && name.trim()) &&
    phone.replace(/\D/g, "").length >= 10 &&
    (monthly || booking.openEnded || Boolean(booking.checkOut));

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) save.reset();
        onOpenChange(next);
      }}
      title={t("stays.booking.addTitle")}
      description={t("stays.booking.addBody")}
      footer={
        <>
          <Button variant="ghost" disabled={save.isPending} onClick={() => onOpenChange(false)}>
            {t("common.back")}
          </Button>
          <Button loading={save.isPending} disabled={!ready} onClick={() => save.mutate()}>
            {t("stays.booking.addConfirm")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {!fixedPropertyId && choices.length > 1 ? (
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-semibold text-navy-900">{t("stays.booking.property")}</span>
            <select
              value={property}
              onChange={(event) => {
                setPropertyId(event.target.value);
                setDraft({ ...draft, roomId: "", bed: null });
              }}
              className="h-11 rounded-control border border-line bg-surface px-3 text-sm text-text"
            >
              {choices.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.title}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <Field label={t("stays.booking.guestName")} required>
          <Input value={name} maxLength={120} onChange={(event) => setName(event.target.value)} />
        </Field>
        <Field label={t("stays.booking.guestPhone")} required>
          <PhoneField value={phone} onValueChange={setPhone} />
        </Field>
        <BookingFields rooms={rooms} draft={booking} onChange={setDraft} monthly={monthly} />
        <Field label={t("stays.booking.note")} showOptional>
          <Textarea rows={2} maxLength={480} value={note} onChange={(event) => setNote(event.target.value)} />
        </Field>
        <p className="text-xs text-text-secondary">{t("stays.booking.paymentOutside")}</p>
        {save.error ? (
          <p role="alert" className="text-sm text-danger-text">
            {friendlyErrorMessage(save.error)}
          </p>
        ) : null}
      </div>
    </Dialog>
  );
}
