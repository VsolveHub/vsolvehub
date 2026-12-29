"use client";

import {
  isRefundMoving,
  refundView,
  refundsToShow,
  tracksRefunds,
  type RefundDetail,
  type RefundRow,
  type RefundView,
} from "@vsolve/query";
import { Button, ErrorState, Skeleton } from "@vsolve/ui";
import { CheckCircle2, Clock, Info, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";

import { bookingTitle } from "@/features/bookings/model/booking-phase";
import type { BookingGroup } from "@/features/bookings/queries";
import { formatBookingDate } from "@/features/bookings/view/booking-format";
import { Money } from "@/features/checkout/view/money";

import { useBookingRefunds } from "../refund-queries";
import { ReferenceRow } from "./reference-row";

/**
 * Where the Customer's money is, on the booking page, the visit page and the receipt.
 *
 * It appears by itself once a visit has something to say. The words come from `refundView`, which
 * the app uses too, and every amount is the server's.
 */

const MARKS: Record<RefundView["tone"], { icon: ReactNode; className: string }> = {
  success: { icon: <CheckCircle2 className="size-5" aria-hidden />, className: "bg-success-surface text-success-text" },
  warning: { icon: <TriangleAlert className="size-5" aria-hidden />, className: "bg-warning-surface text-warning-text" },
  info: { icon: <Clock className="size-5" aria-hidden />, className: "bg-info-surface text-info-text" },
  neutral: { icon: <Info className="size-5" aria-hidden />, className: "bg-surface-sunken text-text-secondary" },
};

function RowValue({ row }: { row: RefundRow }) {
  if (row.kind === "money") return <Money value={row.value} />;
  if (row.kind === "date") return <time dateTime={row.value}>{formatBookingDate(row.value)}</time>;
  return row.value;
}

function RefundBlock({ detail, visitLabel }: { detail: RefundDetail; visitLabel: string | null }) {
  const view = refundView(detail);
  const mark = MARKS[view.tone];
  return (
    <div className="space-y-4 py-4 first:pt-0 last:pb-0">
      <div className="flex items-start gap-3" role="status">
        <span className={`flex size-10 shrink-0 items-center justify-center rounded-full ${mark.className}`}>
          {mark.icon}
        </span>
        <div className="min-w-0">
          {visitLabel === null ? null : <p className="text-xs font-semibold text-text-muted">{visitLabel}</p>}
          <h2 className="text-base font-bold text-text">{view.title}</h2>
          <p className="mt-0.5 text-sm leading-6 text-text-secondary">{view.message}</p>
        </div>
      </div>
      {view.rows.length > 0 ? (
        <dl className="space-y-2 text-sm">
          {view.rows.map((row) => {
            const strong = row.kind === "money" && row.strong;
            return (
              <div key={row.key} className="flex items-baseline justify-between gap-4">
                <dt className={strong ? "font-semibold text-text" : "text-text-secondary"}>{row.label}</dt>
                <dd className={`text-right tabular-nums text-text ${strong ? "text-lg font-bold" : "font-medium"}`}>
                  <RowValue row={row} />
                </dd>
              </div>
            );
          })}
        </dl>
      ) : null}
      {view.references.length > 0 ? (
        <dl className="space-y-2 border-t border-line pt-3">
          {view.references.map((reference) => (
            <ReferenceRow key={reference.refund_id} label="Refund ID" value={reference.refund_id} />
          ))}
        </dl>
      ) : null}
    </div>
  );
}

/** Pass `unitId` to show one visit only. Shows nothing when there is nothing to say. */
export function RefundCard({ group, unitId }: { group: BookingGroup; unitId?: string }) {
  const refunds = useBookingRefunds(group);
  if (!tracksRefunds(group)) return null;

  const units = unitId === undefined ? group.units : group.units.filter((unit) => unit.id === unitId);
  // Only a paid visit that was cancelled is owed an answer. Any other read can fail quietly.
  const isOwedAnswer = group.order_id !== null && units.some((unit) => unit.booking_status === "CANCELLED");
  const frame = "rounded-2xl border border-line bg-surface p-5 shadow-xs";

  if (refunds.isError) {
    return isOwedAnswer ? (
      <ErrorState
        severity="warning"
        title="We could not load your refund details"
        message="Your refund is not affected. Check your connection and try again."
        actionLabel="Try again"
        onAction={() => void refunds.refetch()}
      />
    ) : null;
  }
  if (refunds.summary === undefined) {
    return isOwedAnswer ? <Skeleton className="h-40 w-full rounded-2xl" /> : null;
  }

  const details = refundsToShow(refunds.summary, unitId);
  if (details.length === 0) return null;

  function visitLabel(detail: RefundDetail): string | null {
    const index = group.units.findIndex((unit) => unit.id === detail.fulfilment_unit_id);
    const unit = group.units[index];
    if (unitId !== undefined || group.units.length < 2 || unit === undefined) return null;
    return `Visit ${index + 1} · ${bookingTitle({ units: [unit] })}`;
  }

  return (
    <section aria-label="Refund" className={frame}>
      <div className="divide-y divide-line">
        {details.map((detail) => (
          <RefundBlock key={detail.fulfilment_unit_id ?? "unassigned"} detail={detail} visitLabel={visitLabel(detail)} />
        ))}
      </div>
      {isRefundMoving(refunds.summary) ? (
        <Button
          variant="outline"
          size="sm"
          className="mt-4"
          onClick={() => void refunds.refetch()}
          loading={refunds.isFetching}
          loadingLabel="Checking"
        >
          Refresh
        </Button>
      ) : null}
    </section>
  );
}
