"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { friendlyErrorMessage, usePagedList } from "@vsolve/query";
import { Badge, Button, Card, LoadMore, formatDate, formatMoney, useT } from "@vsolve/ui";
import { request } from "@vsolve/api-client";
import { getApiClient } from "@/lib/api/browser";
import { ChevronRight } from "lucide-react";
import { useState } from "react";

import {
  fetchPartnerStayReservationsPage,
  partnerStayReservationAction,
  type StayReservation,
  type StayReservationAction,
} from "@/features/stays/queries";
import { useStaySections } from "@/features/stays/view/stay-sections";
import {
  StayReservationDetailSheet,
  stayReservationStatusLabel,
  stayReservationTone,
} from "@/features/stays/view/stay-record-sheets";
import { SectionNav } from "@/features/workspace/view/section-nav";
import { StayBookingsList } from "@/features/stays/view/stay-bookings-list";

/**
 * Everyone booked into the host's rooms (proposal 0034): Current and Past tabs of dated
 * bookings from enquiries, visits and "+ Add booking", then paid online reservations, shown
 * only when the host has any (stays launch enquiry-only).
 *
 * Paid stay reservations — the part of a host's stay inbox that has money in it.
 *
 * Split out of `stays-workspace.tsx` alongside enquiries. The card every row
 * opens carries the guest's name, number, the amounts and the check-in history,
 * which is the information a host needs in front of them at the desk — so the
 * row is a summary and the sheet holds the commands, rather than the row
 * offering "Check in" against a name it does not show.
 */
export function PartnerStayBookingsWorkspace() {
  const t = useT();
  const sections = useStaySections();
  const qc = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tab, setTab] = useState<"current" | "past">("current");

  const reservations = usePagedList(["partner-stays", "reservations"], (cursor) =>
    fetchPartnerStayReservationsPage(cursor),
  );

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ["partner-stays"] });
  };

  const reservationAction = useMutation({
    mutationFn: ({
      id,
      action,
      reason,
      depositReturnPaise,
      depositDeductionReason,
    }: {
      id: string;
      action: StayReservationAction;
      reason?: string;
      depositReturnPaise?: number;
      depositDeductionReason?: string;
    }) => partnerStayReservationAction(id, action, reason, depositReturnPaise, depositDeductionReason),
    onSuccess: invalidate,
  });
  const approval = useMutation({ mutationFn: ({ id, decision }: { id: string; decision: "accept" | "decline" }) => request(() => getApiClient().POST("/api/v1/partner/stays/reservations/{reservation_id}/approval/{decision}", { params: { path: { reservation_id: id, decision } } })), onSuccess: invalidate });

  const selected: StayReservation | null = selectedId
    ? reservations.items.find((row) => row.id === selectedId) ?? null
    : null;

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-action">{t("stays.bookings.eyebrow")}</p>
        <h1 className="mt-1 text-2xl font-extrabold text-navy-900">{t("stays.bookings.heading")}</h1>
        <p className="mt-1 text-sm text-text-secondary">
          {t("stays.bookings.intro")}
        </p>
      </div>

      <SectionNav label={t("stays.sections.ariaLabel")} items={sections} />

      <div role="tablist" aria-label={t("stays.bookings.heading")} className="flex gap-2">
        {(["current", "past"] as const).map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={`min-h-10 rounded-full border px-4 text-sm font-semibold ${
              tab === key
                ? "border-navy-900 bg-navy-900 text-white"
                : "border-line bg-surface text-navy-900 hover:bg-surface-muted"
            }`}
          >
            {key === "current" ? t("stays.bookings.tabCurrent") : t("stays.bookings.tabPast")}
          </button>
        ))}
      </div>
      <StayBookingsList key={tab} tab={tab} />

      {reservations.items.length > 0 || reservations.error ? (
      <Card>
        <h2 className="mb-3 text-base font-bold text-navy-900">{t("stays.bookings.paidHeading")}</h2>
        {approval.error ? <p role="alert" className="text-sm text-danger-text">{friendlyErrorMessage(approval.error)}</p> : null}
        {reservations.isLoading ? <p className="text-sm text-text-secondary">{t("common.loading")}</p> : null}
        {reservations.error ? (
          <p className="text-sm text-danger-text">{friendlyErrorMessage(reservations.error)}</p>
        ) : null}

        <ul className="flex flex-col gap-3">
          {reservations.items.map((reservation) => (
            <li key={reservation.id}>
              {reservation.space ? <p className="mb-2 text-xs font-semibold text-amber-800">Test booking · sandbox only</p> : null}
              {reservation.status === "AWAITING_APPROVAL" ? <div className="mb-2 flex items-center justify-between gap-3 rounded-control border border-line bg-surface-sunken p-3"><span className="text-sm">Owner approval requested</span><div className="flex gap-2"><Button size="sm" disabled={approval.isPending} onClick={() => approval.mutate({ id: reservation.id, decision: "accept" })}>Accept</Button><Button size="sm" variant="outline" disabled={approval.isPending} onClick={() => approval.mutate({ id: reservation.id, decision: "decline" })}>Decline</Button></div></div> : null}
              <button
                type="button"
                onClick={() => setSelectedId(reservation.id)}
                className="w-full rounded-card border border-line p-3 text-left transition hover:border-line-strong hover:bg-surface-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
              >
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-navy-900">
                    {reservation.property_title ?? t("stays.bookings.fallbackStay")} ·{" "}
                    {reservation.unit_name ?? t("stays.bookings.fallbackRoom")}
                    {reservation.space ? ` · ${reservation.room_number} · ${reservation.space_label}` : ""}
                  </span>
                  <Badge tone={stayReservationTone(reservation.status)}>
                    {stayReservationStatusLabel(reservation.status, t)}
                  </Badge>
                </span>
                <span className="block text-sm text-text-secondary">
                  {formatDate(`${reservation.check_in}T12:00:00`)} –{" "}
                  {formatDate(`${reservation.check_out}T12:00:00`)}
                  {typeof reservation.total_paise === "number"
                    ? ` · ${formatMoney(reservation.total_paise)}`
                    : ""}
                </span>
                <span className="mt-1 block text-sm text-text-secondary">
                  {t("stays.bookings.guest", { name: reservation.guest_name || reservation.customer_name || "—" })}
                  {reservation.customer_phone ? ` · ${reservation.customer_phone}` : ""}
                </span>
                <span className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-text-link">
                  {t("stays.bookings.view")}
                  <ChevronRight className="size-3.5" aria-hidden />
                </span>
              </button>
            </li>
          ))}
        </ul>
        <LoadMore
          hasMore={reservations.hasMore}
          loading={reservations.loadingMore}
          onLoadMore={reservations.loadMore}
        />
      </Card>
      ) : null}

      <StayReservationDetailSheet
        reservation={selected}
        onOpenChange={(open) => {
          if (!open) {
            setSelectedId(null);
            reservationAction.reset();
          }
        }}
        onCheckIn={(id) => reservationAction.mutate({ id, action: "check_in" })}
        onCheckOut={(id, depositReturnPaise, depositDeductionReason) => reservationAction.mutate({ id, action: "check_out", depositReturnPaise, depositDeductionReason })}
        onNoShow={(id) => reservationAction.mutate({ id, action: "no_show" })}
        onCancel={(id, reason) => reservationAction.mutate({ id, action: "cancel", reason })}
        isPending={reservationAction.isPending}
        actionError={
          reservationAction.error ? friendlyErrorMessage(reservationAction.error) : null
        }
      />
    </div>
  );
}
