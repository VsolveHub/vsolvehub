"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { friendlyErrorMessage, usePagedList } from "@vsolve/query";
import {
  Badge,
  Button,
  Card,
  Dialog,
  EmptyState,
  Field,
  LoadMore,
  Textarea,
  formatDate,
  useT,
} from "@vsolve/ui";
import { Check, ChevronRight, Phone, X } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";

import {
  cancelPartnerStayEnquiry,
  confirmPartnerStayEnquiry,
  fetchPartnerStayEnquiriesPage,
  respondPartnerStayEnquiry,
  type BookingBody,
  type StayEnquiry,
  stayLengthLabel,
} from "@/features/stays/queries";
import { useStaySections } from "@/features/stays/view/stay-sections";
import {
  StayEnquiryDetailSheet,
  adultsAndChildren,
  stayEnquiryStatusLabel,
  stayEnquiryTone,
  useBookableRooms,
} from "@/features/stays/view/stay-record-sheets";
import {
  BookingFields,
  draftBody,
  emptyBookingDraft,
  usePropertyIsMonthly,
  withDefaultRoom,
  type BookingDraft,
} from "@/features/stays/view/booking-fields";
import { StayBookingsList } from "@/features/stays/view/stay-bookings-list";
import { SectionNav } from "@/features/workspace/view/section-nav";

const ENQUIRY_FILTERS = ["OPEN", "CONFIRMED", "PAST", "CLOSED", "ALL"] as const;
type EnquiryFilter = (typeof ENQUIRY_FILTERS)[number];

/** Catalogue keys, resolved with `t` at render time. */
const FILTER_LABELS: Record<EnquiryFilter, string> = {
  OPEN: "stays.enquiries.filter.open",
  CONFIRMED: "stays.enquiries.filter.confirmed",
  PAST: "stays.enquiries.filter.past",
  CLOSED: "stays.enquiries.filter.closed",
  ALL: "stays.enquiries.filter.all",
};

/** Enquiries the host still has to call about. */
const OPEN = new Set(["SUBMITTED", "RESPONDED"]);

/** Each tab as the enquiry states the server filters on. Exported for tests. */
export const ENQUIRY_FILTER_STATUSES: Record<EnquiryFilter, string> = {
  OPEN: "SUBMITTED,RESPONDED",
  CONFIRMED: "CONFIRMED",
  PAST: "COMPLETED,NO_SHOW",
  CLOSED: "DECLINED,WITHDRAWN,EXPIRED,CANCELLED,COMPLETED,NO_SHOW",
  ALL: "",
};

/**
 * The host's stay inbox. Every stay starts as an enquiry: the host sees who is asking,
 * calls them, and marks the enquiry Booked or Not available. The guest is told either way.
 *
 * The filter rides in `?status=`, so a filtered view is a link a host can keep. The sheet
 * looks its record up in the unfiltered list, so changing the filter cannot blank it.
 */
export function PartnerStayEnquiriesWorkspace() {
  const t = useT();
  const sections = useStaySections();
  const qc = useQueryClient();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const queryStatus = searchParams?.get("status") ?? "";
  const filter = ENQUIRY_FILTERS.includes(queryStatus as EnquiryFilter)
    ? (queryStatus as EnquiryFilter)
    : "OPEN";

  function setFilter(next: EnquiryFilter) {
    const params = new URLSearchParams(searchParams?.toString() ?? "");
    if (next === "OPEN") params.delete("status");
    else params.set("status", next);
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  const statuses = ENQUIRY_FILTER_STATUSES[filter];
  const enquiries = usePagedList(["partner-stays", "enquiries", statuses], (cursor) =>
    fetchPartnerStayEnquiriesPage(cursor, statuses || undefined),
  );
  // The "To call" count comes from its own first page, so it is right on every tab.
  const open = useQuery({
    queryKey: ["partner-stays", "enquiries", "open-count"],
    queryFn: () => fetchPartnerStayEnquiriesPage(undefined, ENQUIRY_FILTER_STATUSES.OPEN),
  });

  const invalidate = () => void qc.invalidateQueries({ queryKey: ["partner-stays"] });

  // Booked / Not available straight from the card: the host has just hung up and records the
  // outcome without opening Details. Both still confirm, because both message the guest.
  const [booking, setBooking] = useState<StayEnquiry | null>(null);
  const [declining, setDeclining] = useState<StayEnquiry | null>(null);
  const [draft, setDraft] = useState<BookingDraft>(emptyBookingDraft());
  const [note, setNote] = useState("");
  // The room the guest asked about comes first, so the first free one is the likely answer.
  const rooms = useBookableRooms(booking?.property, booking?.unit);
  const monthly = usePropertyIsMonthly(booking?.property) || booking?.price_period === "MONTH";
  const bookingDraft = withDefaultRoom(draft, rooms);
  const closeQuick = () => {
    setBooking(null);
    setDeclining(null);
    setNote("");
    setDraft(emptyBookingDraft());
  };

  const act = useMutation({
    mutationFn: ({
      id,
      action,
      note,
      booking,
    }: {
      id: string;
      action: "booked" | "not_available" | "cancel";
      note?: string;
      booking?: BookingBody;
    }) => {
      if (action === "booked")
        return confirmPartnerStayEnquiry(
          id,
          booking ?? { room_id: null, bed: null, check_in: null, check_out: null },
        );
      if (action === "not_available") return respondPartnerStayEnquiry(id, note ?? "", true);
      return cancelPartnerStayEnquiry(id);
    },
    onSuccess: () => {
      closeQuick();
      invalidate();
    },
  });

  const rows = enquiries.items;
  const openCount = open.data
    ? `${open.data.results.length}${open.data.next ? "+" : ""}`
    : "";

  const selected = selectedId
    ? enquiries.items.find((enquiry) => enquiry.id === selectedId) ?? null
    : null;

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-6">
      <h1 className="text-2xl font-extrabold text-navy-900">{t("stays.enquiries.heading")}</h1>

      <SectionNav label={t("stays.sections.ariaLabel")} items={sections} />

      <Card>
        <div className="flex flex-wrap gap-2" role="tablist" aria-label={t("stays.enquiries.filterAria")}>
          {ENQUIRY_FILTERS.map((option) => (
            <button
              key={option}
              type="button"
              role="tab"
              aria-selected={filter === option}
              onClick={() => setFilter(option)}
              className={`rounded-full px-3 py-1 text-xs font-bold transition ${
                filter === option
                  ? "bg-action text-white"
                  : "border border-line bg-surface text-text-secondary hover:text-navy-900"
              }`}
            >
              {t(FILTER_LABELS[option])}
              {option === "OPEN" && openCount && openCount !== "0" ? ` (${openCount})` : ""}
            </button>
          ))}
        </div>

        {enquiries.isLoading ? <p className="mt-3 text-sm text-text-secondary">{t("common.loading")}</p> : null}
        {enquiries.error ? (
          <p className="mt-3 text-sm text-danger-text">{friendlyErrorMessage(enquiries.error)}</p>
        ) : null}
        {filter !== "CONFIRMED" && filter !== "PAST" && !enquiries.isLoading && !enquiries.error && rows.length === 0 ? (
          <EmptyState
            compact
            className="mt-3"
            title={
              filter === "OPEN" ? t("stays.enquiries.emptyOpen") : t("stays.enquiries.emptyOther")
            }
            description={t("stays.enquiries.emptyDescription")}
          />
        ) : null}

        {filter === "CONFIRMED" ? (
          <div className="mt-3">
            <StayBookingsList tab="current" />
          </div>
        ) : null}
        {filter === "PAST" ? (
          <div className="mt-3">
            <StayBookingsList tab="past" />
          </div>
        ) : null}

        <ul className="mt-3 flex flex-col gap-3">
          {(filter === "CONFIRMED" || filter === "PAST" ? [] : rows).map((enquiry) => (
            <li key={enquiry.id}>
              <div className="flex flex-col gap-2 rounded-card border border-line p-3 sm:flex-row sm:items-center sm:justify-between">
                <button
                  type="button"
                  onClick={() => setSelectedId(enquiry.id)}
                  className="flex-1 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
                >
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-navy-900">
                      {enquiry.customer_name || t("stays.sheet.guest")}
                    </span>
                    <Badge tone={stayEnquiryTone(enquiry.status)}>
                      {stayEnquiryStatusLabel(enquiry.status, t)}
                    </Badge>
                  </span>
                  <span className="block text-sm text-text-secondary">
                    {enquiry.property_title} · {enquiry.unit_name ?? t("stays.bookings.fallbackRoom")}
                  </span>
                  <span className="block text-sm text-text-secondary">
                    {t("stays.enquiries.from", { date: formatDate(`${enquiry.check_in}T12:00:00`) })}
                    {enquiry.stay_length
                      ? ` · ${stayLengthLabel(enquiry.stay_length, enquiry.price_period, t)}`
                      : ""}
                    {` · ${
                      (enquiry as { adult_count?: number }).adult_count !== undefined
                        ? adultsAndChildren(
                            (enquiry as { adult_count?: number }).adult_count!,
                            (enquiry as { child_count?: number }).child_count,
                            t,
                          )
                        : t("stays.guests.count", { count: enquiry.guest_count ?? 1 })
                    }`}
                  </span>
                  <span className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-text-link">
                    {t("common.details")}
                    <ChevronRight className="size-3.5" aria-hidden />
                  </span>
                </button>
                {OPEN.has(enquiry.status ?? "") ? (
                  <div className="flex flex-wrap gap-2 sm:flex-col sm:items-stretch lg:flex-row">
                    {enquiry.customer_phone ? (
                      <a
                        href={`tel:${enquiry.customer_phone}`}
                        className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-control bg-action px-4 py-2 text-sm font-bold text-action-text shadow-sm hover:bg-action-hover sm:flex-none"
                      >
                        <Phone className="size-4" aria-hidden />
                        {t("stays.enquiries.call")}
                      </a>
                    ) : null}
                    <Button
                      variant="secondary"
                      onClick={() => {
                        act.reset();
                        setDraft(emptyBookingDraft(enquiry.check_in, enquiry.check_out));
                        setBooking(enquiry);
                      }}
                    >
                      <Check className="size-4" aria-hidden />
                      {t("stays.enquiryStatus.confirmed")}
                    </Button>
                    <Button
                      variant="ghost"
                      onClick={() => {
                        act.reset();
                        setNote("");
                        setDeclining(enquiry);
                      }}
                    >
                      <X className="size-4" aria-hidden />
                      {t("stays.enquiryStatus.declined")}
                    </Button>
                  </div>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
        {filter === "CONFIRMED" || filter === "PAST" ? null : (
          <LoadMore hasMore={enquiries.hasMore} loading={enquiries.loadingMore} onLoadMore={enquiries.loadMore} />
        )}
      </Card>

      <StayEnquiryDetailSheet
        enquiry={selected}
        onOpenChange={(open) => {
          if (!open) {
            setSelectedId(null);
            act.reset();
          }
        }}
        onBooked={(id, roomId) => {
          // The sheet offers a room only: book it for the enquiry's own dates.
          const enquiry = enquiries.items.find((row) => row.id === id);
          if (!enquiry) return;
          act.reset();
          setDraft({ ...emptyBookingDraft(enquiry.check_in, enquiry.check_out), roomId: roomId ?? "" });
          setSelectedId(null);
          setBooking(enquiry);
        }}
        onNotAvailable={(id, note) => act.mutate({ id, action: "not_available", note })}
        onCancelBooking={(id) => act.mutate({ id, action: "cancel" })}
        isPending={act.isPending}
        actionError={act.error ? friendlyErrorMessage(act.error) : null}
      />

      <Dialog
        open={booking !== null}
        onOpenChange={(next) => !next && closeQuick()}
        title={t("stays.enquiry.bookingConfirmed")}
        description={
          booking
            ? t("stays.enquiries.bookDialogBody", {
                name: booking.customer_name || t("stays.enquiries.theGuest"),
                property: booking.property_title,
              })
            : undefined
        }
        footer={
          <>
            <Button variant="ghost" disabled={act.isPending} onClick={closeQuick}>
              {t("stays.enquiry.notYet")}
            </Button>
            <Button
              loading={act.isPending}
              loadingLabel={t("stays.visitingHours.saving")}
              disabled={!bookingDraft.checkIn || (rooms.length > 0 && !bookingDraft.roomId)}
              onClick={() =>
                booking && act.mutate({ id: booking.id, action: "booked", booking: draftBody(bookingDraft) })
              }
            >
              {t("stays.enquiry.confirmBooked")}
            </Button>
          </>
        }
      >
        <BookingFields rooms={rooms} draft={bookingDraft} onChange={setDraft} monthly={monthly} />
        {act.error ? (
          <p role="alert" className="mt-2 text-sm text-danger-text">
            {friendlyErrorMessage(act.error)}
          </p>
        ) : null}
      </Dialog>

      <Dialog
        open={declining !== null}
        onOpenChange={(next) => !next && closeQuick()}
        title={t("stays.enquiries.declineTitle")}
        description={
          declining
            ? t("stays.enquiries.declineBody", {
                name: declining.customer_name || t("stays.enquiries.theGuest"),
              })
            : undefined
        }
        footer={
          <>
            <Button variant="ghost" disabled={act.isPending} onClick={closeQuick}>
              {t("common.back")}
            </Button>
            <Button
              variant="danger"
              loading={act.isPending}
              loadingLabel={t("stays.enquiries.sending")}
              onClick={() =>
                declining && act.mutate({ id: declining.id, action: "not_available", note: note.trim() })
              }
            >
              {t("stays.enquiry.tellGuest")}
            </Button>
          </>
        }
      >
        <Field label={t("stays.enquiry.noteLabel")} showOptional>
          <Textarea
            value={note}
            rows={3}
            maxLength={480}
            onChange={(event) => setNote(event.target.value)}
            placeholder={t("stays.enquiries.notePlaceholder")}
          />
        </Field>
        {act.error ? (
          <p role="alert" className="mt-2 text-sm text-danger-text">
            {friendlyErrorMessage(act.error)}
          </p>
        ) : null}
      </Dialog>
    </div>
  );
}
