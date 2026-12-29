"use client";

import { groupPaymentBadge, tracksRefunds, visitPaymentBadge, type RefundBadge } from "@vsolve/query";
import { Badge, buttonStyles } from "@vsolve/ui";
import { CalendarClock, ChevronRight, Clock } from "lucide-react";
import Link from "next/link";

import { formatServiceDuration } from "@/features/checkout/view/duration";
import { Money } from "@/features/checkout/view/money";
import { useVisit, type Visit, type VisitStatus } from "@/features/visit/queries";
import { CoinsRewardRow } from "@/features/coins/view/coins-reward-row";
import { useBookingRefunds } from "@/features/payment/refund-queries";
import { VisitActions } from "@/features/visit/view/visit-actions";
import { bookingVisitHref } from "@/lib/routes";

import { bookingTitle } from "../model/booking-phase";
import { newestBookingStatus, type BookingGroup, type FulfilmentUnit } from "../queries";
import {
  arrivalWindow,
  cleanServiceLabel,
  formatBookingDate,
  linePresentationLabel,
} from "./booking-format";
import { VisitChip } from "./group-status";
import { MockProfessionalCard } from "./mock-professional-card";
import { ProfessionalCard } from "./professional-card";
import { ServiceAddress, type BookingServiceAddress } from "./service-address";
import { showsStartCode, VisitStartCode } from "./visit-start-code";

/**
 * Where this visit has got to, from whichever read the page holds is newer, and the visit read.
 *
 * `useVisit` is the same cached query the start-code card and the visit actions
 * already read, so this adds no request — it only stops the chip and the code
 * waiting on the group read when the visit read has already moved on.
 */
function useLiveBookingStatus(
  unit: FulfilmentUnit,
  groupReadAt: number,
): { bookingStatus: VisitStatus | null; visit: Visit | undefined } {
  const visit = useVisit(unit.booking_id);
  const bookingStatus = newestBookingStatus(
    { status: unit.booking_status, readAt: groupReadAt },
    visit.data === undefined ? null : { status: visit.data.status, readAt: visit.dataUpdatedAt },
  );
  return { bookingStatus, visit: visit.data };
}

function ProfessionalBlock({ unit, isPaid }: { unit: FulfilmentUnit; isPaid: boolean }) {
  if (unit.professional && isPaid) return <ProfessionalCard professional={unit.professional} embedded />;

  if (unit.professional || unit.status === "HELD" || unit.status === "PAYMENT_PENDING") {
    return <MockProfessionalCard professional={unit.professional} />;
  }

  return null;
}

function RecoveryNote({ unit }: { unit: FulfilmentUnit }) {
  if (unit.status !== "RECOVERY_REQUIRED") return null;
  return (
    <p className="rounded-control bg-surface-sunken p-3 text-sm leading-6 text-text-secondary">
      Your professional had to step back. We are assigning someone else now — if we cannot,
      this visit is cancelled and refunded in full automatically.
    </p>
  );
}

/**
 * What a paid visit card says below its header (S1): when, how long, the start code while it
 * shows, who is coming, and the way into the visit page. Prices live in the payment card, and the
 * answer to "is the work done?" lives on the visit page, where the next-step bar leads.
 */
function VisitCardBody({
  unit,
  groupId,
  isPaid,
  address,
  bookingStatus,
  visit,
}: {
  unit: FulfilmentUnit;
  groupId: string;
  isPaid: boolean;
  address?: BookingServiceAddress;
  bookingStatus: VisitStatus | null;
  visit: Visit | undefined;
}) {
  return (
    <>
      <div className="space-y-1.5 text-sm text-text-secondary">
        <p className="flex items-center gap-2">
          <CalendarClock className="size-4 shrink-0" aria-hidden />
          <span>
            <time dateTime={unit.starts_at}>{formatBookingDate(unit.starts_at)}</time> · {arrivalWindow(unit)}
          </span>
        </p>
        <p className="flex items-center gap-2">
          <Clock className="size-4 shrink-0" aria-hidden />
          <span>About {formatServiceDuration(unit.estimated_duration_minutes)} of work</span>
        </p>
      </div>

      <ServiceAddress address={address} />

      {unit.booking_id && bookingStatus && showsStartCode(bookingStatus) ? (
        <VisitStartCode bookingId={unit.booking_id} status={bookingStatus} />
      ) : null}

      <div className="border-t border-line pt-4">
        <ProfessionalBlock unit={unit} isPaid={isPaid} />
      </div>

      <RecoveryNote unit={unit} />

      {visit?.status === "COMPLETED" ? <CoinsRewardRow visit={visit} /> : null}

      {unit.booking_id ? (
        <Link
          href={bookingVisitHref(groupId, unit.booking_id)}
          prefetch={false}
          className="flex min-h-11 items-center justify-between border-t border-line pt-3 text-sm font-semibold text-text-link hover:underline"
        >
          Visit details
          <ChevronRight className="size-4" aria-hidden />
        </Link>
      ) : null}
    </>
  );
}

/** Left column of a one-visit paid booking. */
export function SingleVisitDetailCard({
  unit,
  groupId,
  isPaid,
  address,
  groupReadAt,
}: {
  unit: FulfilmentUnit;
  groupId: string;
  isPaid: boolean;
  address?: BookingServiceAddress;
  /** When the group read this unit came from was fetched (`dataUpdatedAt`). */
  groupReadAt: number;
}) {
  const { bookingStatus, visit } = useLiveBookingStatus(unit, groupReadAt);

  return (
    <article className="rounded-2xl border border-line bg-surface p-5 sm:p-6 shadow-xs space-y-4">
      <div className="flex items-start justify-between gap-3">
        <h1 className="min-w-0 text-xl font-bold text-navy-900">{bookingTitle({ units: [unit] })}</h1>
        <VisitChip unit={unit} bookingStatus={bookingStatus} visit={visit} />
      </div>

      <VisitCardBody unit={unit} groupId={groupId} isPaid={isPaid} address={address} bookingStatus={bookingStatus} visit={visit} />

      {visit ? <VisitActions visit={visit} /> : null}
    </article>
  );
}

/** One visit of a multi-visit paid booking. */
export function MultiVisitOverviewCard({
  unit,
  index,
  total,
  groupId,
  isPaid,
  address,
  groupReadAt,
}: {
  unit: FulfilmentUnit;
  index: number;
  total: number;
  groupId: string;
  isPaid: boolean;
  address?: BookingServiceAddress;
  /** When the group read this unit came from was fetched (`dataUpdatedAt`). */
  groupReadAt: number;
}) {
  const { bookingStatus, visit } = useLiveBookingStatus(unit, groupReadAt);

  return (
    <li className="rounded-2xl border border-line bg-surface p-5 shadow-xs space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wider text-text-muted">
            Visit {index + 1} of {total}
          </p>
          <h3 className="text-base font-bold text-navy-900">{bookingTitle({ units: [unit] })}</h3>
        </div>
        <VisitChip unit={unit} bookingStatus={bookingStatus} visit={visit} />
      </div>

      <VisitCardBody unit={unit} groupId={groupId} isPaid={isPaid} address={address} bookingStatus={bookingStatus} visit={visit} />
    </li>
  );
}

/** "Paid", or where the refund is. Nothing while a cancelled visit's refund is still being read. */
function PaymentBadge({ badge }: { badge: RefundBadge | null }) {
  if (badge === null) return null;
  if (badge.label !== "Paid") return <Badge tone={badge.tone}>{badge.label}</Badge>;
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-emerald-700 border border-emerald-200">
      ✓ Paid
    </span>
  );
}

/** A cancelled visit can carry a fee, so a scheduled booking does not promise all of it back. */
function refundPromise(group: BookingGroup | null): string {
  return tracksRefunds(group)
    ? "If you cancel, your refund follows the cancellation policy"
    : "100% money back guarantee on cancellation";
}

function PaymentLineRow({ line }: { line: FulfilmentUnit["lines"][number] }) {
  const baseLabel = linePresentationLabel(line);
  const cleanLabel = cleanServiceLabel(baseLabel, line.quantity);
  return (
    <li className="flex justify-between items-start gap-3 text-xs">
      <span className="text-text-secondary">
        {cleanLabel}
        {line.kind === "SERVICE" && line.quantity > 1 ? (
          <span className="font-medium text-text"> × {line.quantity}</span>
        ) : null}
      </span>
      <span className="shrink-0 tabular-nums font-medium text-text">
        <Money value={line.amount} />
      </span>
    </li>
  );
}

function ReceiptLink({ groupId, orderId }: { groupId: string; orderId: string | null }) {
  if (orderId === null) return null;
  return (
    <Link
      href={`/bookings/${groupId}/receipt`}
      className={`${buttonStyles({
        className: "w-full justify-center h-11 text-sm font-bold bg-navy-900 hover:bg-navy-800 text-white shadow-xs gap-1.5",
      })}`}
    >
      <span>📄</span>
      <span>View your receipt</span>
    </Link>
  );
}

/** Right-column payment summary for one paid visit. */
export function PaidVisitPaymentCard({
  unit,
  group,
  groupId,
  orderId,
}: {
  unit: FulfilmentUnit;
  group: BookingGroup | null;
  groupId: string;
  orderId: string | null;
}) {
  const badge = visitPaymentBadge(unit, group, useBookingRefunds(group));
  const displayLines = unit.lines.filter(
    (line) => (line.amount?.amount_paise ?? 0) > 0 || line.kind === "SERVICE",
  );
  return (
    <aside className="rounded-2xl border border-line bg-surface p-5 sm:p-6 shadow-sm space-y-5 max-h-[calc(100vh-7rem)] overflow-y-auto">
      <div className="flex items-center justify-between border-b border-line pb-3">
        <div>
          <h2 className="text-base font-bold text-navy-900">
            Payment summary
          </h2>
          {badge?.label === "Paid" ? <p className="text-xs text-text-secondary mt-0.5">Paid in full</p> : null}
        </div>
        <PaymentBadge badge={badge} />
      </div>
      <ul className="space-y-2 text-sm">
        {displayLines.map((line) => (
          <PaymentLineRow key={line.id} line={line} />
        ))}
      </ul>
      <div className="rounded-xl bg-orange-50/70 border border-orange-200/60 p-4 flex items-baseline justify-between">
        <span className="text-xs font-bold text-orange-950 uppercase tracking-wide">Visit total</span>
        <span className="text-2xl font-black text-navy-950 tabular-nums">
          <Money value={unit.total} />
        </span>
      </div>
      <ReceiptLink groupId={groupId} orderId={orderId} />
      <div className="pt-3 border-t border-line/60 space-y-2 text-[11px] text-text-secondary">
        <div className="flex items-center gap-2">
          <span className="text-emerald-600 font-bold">🔒</span>
          <span>Paid securely via Razorpay</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-emerald-600 font-bold">🛡️</span>
          <span>{refundPromise(group)}</span>
        </div>
      </div>
    </aside>
  );
}

/** Right-column payment summary for a paid multi-visit booking. */
export function PaidGroupPaymentCard({ group }: { group: BookingGroup }) {
  const currency = group.units[0]?.total.currency ?? "INR";
  const totalPaise = group.units.reduce((sum, unit) => sum + unit.total.amount_paise, 0);
  const refunds = useBookingRefunds(group);
  const badge = groupPaymentBadge(group, refunds);

  return (
    <aside className="rounded-2xl border border-line bg-surface p-5 sm:p-6 shadow-sm space-y-5 max-h-[calc(100vh-7rem)] overflow-y-auto">
      <div className="flex items-center justify-between border-b border-line pb-3">
        <div>
          <h2 className="text-base font-bold text-navy-900">
            Payment summary
          </h2>
          <p className="text-xs text-text-secondary mt-0.5">
            {group.units.length} {group.units.length === 1 ? "visit" : "visits"}
            {badge?.label === "Paid" ? " · Paid in full" : null}
          </p>
        </div>
        <PaymentBadge badge={badge} />
      </div>

      <div className="space-y-3">
        {group.units.map((unit, index) => {
          // Omit zero-amount adjustments like "Minimum visit charge ₹0"
          const displayLines = unit.lines.filter(
            (line) => (line.amount?.amount_paise ?? 0) > 0 || line.kind === "SERVICE",
          );
          return (
            <div
              key={unit.id}
              className="rounded-xl border border-line/60 bg-surface-sunken/60 p-3.5 space-y-2 text-xs"
            >
              <div className="flex items-center justify-between font-semibold text-text border-b border-line/40 pb-1.5">
                <span className="text-action font-bold">Visit {index + 1}</span>
                {badge === null ? (
                  <PaymentBadge badge={visitPaymentBadge(unit, group, refunds)} />
                ) : (
                  <span className="text-[11px] text-text-secondary font-normal">
                    {unit.arrival_window_minutes} min window
                  </span>
                )}
              </div>
              <ul className="space-y-1.5 text-text">
                {displayLines.map((line) => (
                  <PaymentLineRow key={line.id} line={line} />
                ))}
              </ul>
              <div className="flex justify-between items-baseline pt-1.5 border-t border-line/40 font-semibold text-text">
                <span className="text-text-secondary">Visit {index + 1} total</span>
                <span className="tabular-nums font-bold">
                  <Money value={unit.total} />
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Grand Total */}
      <div className="rounded-xl bg-orange-50/70 border border-orange-200/60 p-4 flex items-baseline justify-between">
        <div>
          <span className="text-xs font-bold text-orange-950 uppercase tracking-wide">Booking total</span>
          <p className="text-[11px] text-orange-800">Taxes & fees included</p>
        </div>
        <span className="text-2xl font-black text-navy-950 tabular-nums">
          <Money
            value={{ amount_paise: totalPaise, currency }}
          />
        </span>
      </div>

      <ReceiptLink groupId={group.id} orderId={group.order_id} />

      {/* Trust & Guarantee */}
      <div className="pt-3 border-t border-line/60 space-y-2 text-[11px] text-text-secondary">
        <div className="flex items-center gap-2">
          <span className="text-emerald-600 font-bold">🔒</span>
          <span>Paid securely via Razorpay</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-emerald-600 font-bold">🛡️</span>
          <span>{refundPromise(group)}</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-emerald-600 font-bold">💬</span>
          <span>24/7 customer support available</span>
        </div>
      </div>
    </aside>
  );
}
