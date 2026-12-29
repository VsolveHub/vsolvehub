"use client";

import { Badge, Button, Card, Disclosure, ErrorState, Spinner, buttonStyles, formatMoney } from "@vsolve/ui";
import { useState } from "react";

import { useBookingGroup, type FulfilmentUnit } from "@/features/bookings/queries";
import {
  formatBookingDate,
  formatBookingTime,
  serviceLinesOf,
} from "@/features/bookings/view/booking-format";
import { PaidVisitPaymentCard } from "@/features/bookings/view/paid-visit-cards";
import { RefundCard } from "@/features/payment/view/refund-card";
import { ProfessionalCard } from "@/features/bookings/view/professional-card";
import { VisitChip } from "@/features/bookings/view/group-status";
import { MockProfessionalCard } from "@/features/bookings/view/mock-professional-card";
import { VisitStartCode } from "@/features/bookings/view/visit-start-code";
import { Money } from "@/features/checkout/view/money";
import { CoinsCelebration } from "@/features/coins/view/coins-earned";
import { CoinsRewardRow } from "@/features/coins/view/coins-reward-row";
import {
  isVisitWorkComplete,
  VisitFeedbackForm,
} from "@/features/ratings/view/visit-feedback-form";
import { BookingSupport } from "@/features/support/view/booking-support";

import {
  canRequestStartOtp,
  canRespondToCompletion,
  isChoosingAfterHandBack,
  useConfirmCompletion,
  useRequestStartOtp,
  useVisit,
  type Visit,
} from "../queries";
import { CompletionDecision } from "./completion-decision";
import { ThanksForConfirming } from "./thanks-for-confirming";
import { VisitActions } from "./visit-actions";
import { LATE_VISIT_DESCRIPTION, VISIT_STATUS_DESCRIPTIONS, VisitStatusBadge, isVisitLate } from "./visit-status";

/**
 * Confirm and Report sit side by side.
 *
 * A completion report offers exactly two answers and neither is the default.
 * Making Confirm the prominent one and Report a quiet link would be the platform
 * nudging a customer past a problem it has an interest in not hearing about.
 *
 * Nothing here claims an outcome before the server does. Every mutation re-reads.
 * An ambiguous failure leaves the panel showing what Django last said plus an
 * honest error, never an optimistic transition.
 */

function VisitTasksPaymentCard({ visit }: { visit: Visit }) {
  if (visit.work_tasks.length === 0) return null;

  const currency = visit.work_tasks[0]?.currency ?? "INR";
  const totalPaise = visit.work_tasks.reduce((sum, task) => sum + task.amount_paise, 0);

  return (
    <aside className="rounded-card border border-line bg-surface p-5 shadow-xs lg:sticky lg:top-24">
      <h2 className="text-xs font-semibold uppercase tracking-wide text-text-muted">
        Payment summary
      </h2>
      <ul className="mt-4 flex flex-col gap-2 text-sm">
        {visit.work_tasks.map((task) => (
          <li key={task.id} className="flex justify-between gap-3">
            <span className="text-text-secondary">
              {task.label}
              {task.quantity > 1 ? ` × ${task.quantity}` : ""}
              {task.kind === "AMENDMENT" ? (
                <Badge tone="action" className="ml-2">
                  Added
                </Badge>
              ) : null}
            </span>
            <span data-numeric className="shrink-0 tabular-nums text-text">
              {formatMoney(task.amount_paise)}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-4 flex justify-between border-t border-line pt-3 text-sm font-semibold text-text">
        <span>Visit total</span>
        <Money
          value={{ amount_paise: totalPaise, currency }}
          className="tabular-nums"
        />
      </p>
    </aside>
  );
}

function StartCodePrompt({ visit }: { visit: Visit }) {
  const requestOtp = useRequestStartOtp();
  const [requested, setRequested] = useState(false);

  return (
    <section aria-labelledby="visit-start-code" className="mt-6 rounded-control bg-surface-sunken p-4">
      <h3 id="visit-start-code" className="text-sm font-semibold text-text">
        Your start code
      </h3>
      <p className="mt-1 text-sm leading-6 text-text-secondary">
        {/* The length is the server's (`code_length`), so it is only named once a code exists;
            before that a guessed "4-digit" or "6-digit" was wrong on one side or the other. */}
        {requestOtp.data
          ? `Your ${requestOtp.data.code_length}-digit code is ready. Read it out to your professional so they can start — it is how we confirm the right person is at your door.`
          : "Get your start code and read it out to your professional so they can start — it is how we confirm the right person is at your door."}
      </p>
      {requestOtp.isError ? (
        <ErrorState
          inline
          className="mt-3"
          title="We could not send the code"
          message="Nothing has changed. Try again in a moment."
        />
      ) : null}
      <Button
        className="mt-3"
        variant={requested ? "outline" : "primary"}
        loading={requestOtp.isPending}
        loadingLabel="Sending"
        onClick={() =>
          requestOtp.mutate(
            { bookingId: visit.id, expectedVersion: visit.version },
            { onSuccess: () => setRequested(true) },
          )
        }
      >
        {requested ? "Send again" : "Send my start code"}
      </Button>
    </section>
  );
}

function ProfessionalBlock({
  unit,
  isPaid,
  partnerDisplayName,
}: {
  unit: FulfilmentUnit | null;
  isPaid: boolean;
  partnerDisplayName: string | null;
}) {
  if (unit !== null && unit.professional && isPaid) {
    return <ProfessionalCard professional={unit.professional} embedded />;
  }

  if (
    unit !== null &&
    (unit.professional || unit.status === "HELD" || unit.status === "PAYMENT_PENDING")
  ) {
    return <MockProfessionalCard professional={unit.professional} />;
  }

  if (partnerDisplayName) {
    return <p className="text-sm font-semibold text-text">{partnerDisplayName}</p>;
  }

  return (
    <p className="text-sm text-text-secondary">
      Your professional will appear here once they are assigned.
    </p>
  );
}

export function VisitPanel({
  bookingId,
  groupId,
}: {
  bookingId: string;
  groupId?: string;
}) {
  const visit = useVisit(bookingId);
  const groupQuery = useBookingGroup(groupId ?? null);
  // Here, not in the decision card: a confirm that succeeds removes the card, and the thanks
  // sheet still has to open.
  const confirm = useConfirmCompletion();
  const [thanksClosed, setThanksClosed] = useState(false);
  const [celebrating, setCelebrating] = useState(false);

  if (visit.isPending) {
    return (
      <Card className="flex items-center gap-2 p-6 text-text-secondary">
        <Spinner size="sm" />
        Loading this visit…
      </Card>
    );
  }

  if (visit.isError || !visit.data) {
    return (
      <ErrorState
        title="We could not load this visit"
        message="Nothing has changed. Check your connection and try again."
        actionLabel="Try again"
        onAction={() => void visit.refetch()}
      />
    );
  }

  const data = visit.data;
  const group = groupQuery.data ?? null;
  const unit = group?.units.find((candidate) => candidate.booking_id === data.id) ?? null;
  const services = unit !== null ? serviceLinesOf(unit) : [];
  const startsAt = unit?.starts_at ?? data.scheduled_start;
  const isPaid =
    group !== null &&
    (group.order_id !== null || group.status === "BOOKED" || group.status === "COMPLETED");
  const showPaymentColumn =
    unit !== null ||
    data.work_tasks.length > 0 ||
    (groupId !== undefined && groupQuery.isPending);

  // While the work waits for the Customer's answer, the answer comes first and the rest folds away.
  const deciding = canRespondToCompletion(data);
  const thanksOpen = confirm.isSuccess && !thanksClosed;
  // One dialog at a time: the rating waits for the thanks sheet and the coins celebration.
  const otherDialogOpen = thanksOpen || celebrating;
  const details = (
    <article className={deciding ? undefined : "rounded-card border border-line bg-surface p-5 shadow-xs"}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          {unit !== null ? (
            <VisitChip unit={unit} bookingStatus={data.status} visit={data} />
          ) : (
            <VisitStatusBadge status={data.status} late={isVisitLate(data)} />
          )}
          <p className="mt-2 text-sm leading-6 text-text-secondary">
            {isVisitLate(data) ? LATE_VISIT_DESCRIPTION : VISIT_STATUS_DESCRIPTIONS[data.status]}
          </p>
        </div>
      </div>

      {data.status === "COMPLETED" ? <CoinsRewardRow visit={data} className="mt-4" /> : null}

      {/* The visit read, like the chip above it: the group read can lag behind it, and a
          code left up after work has started invites someone to read it out again. */}
      {unit?.booking_id ? (
        <div className="mt-4">
          <VisitStartCode bookingId={unit.booking_id} status={data.status} />
        </div>
      ) : null}

      {data.status === "RECOVERY_REQUIRED" ? (
        isChoosingAfterHandBack(data) ? null : (
          <p className="mt-4 rounded-control bg-surface-sunken p-3 text-sm leading-6 text-text-secondary">
            Your professional had to step back. We are assigning someone else now — if we cannot,
            this visit is cancelled and refunded in full automatically.
          </p>
        )
      ) : (
        <section className="mt-6" aria-labelledby="visit-professional">
          <h2 id="visit-professional" className="text-xs font-semibold uppercase tracking-wide text-text-muted">
            Professional
          </h2>
          <div className="mt-2">
            {groupQuery.isPending && unit === null && !data.partner_display_name ? (
              <p className="text-sm text-text-secondary">Loading professional details…</p>
            ) : (
              <ProfessionalBlock
                unit={unit}
                isPaid={isPaid}
                partnerDisplayName={data.partner_display_name}
              />
            )}
            {/* The server sends the number only from two hours before the
                visit until it ends — the same window the professional gets
                yours — so its presence is the whole rule. */}
            {data.partner_phone ? (
              <a
                href={`tel:${data.partner_phone}`}
                className={buttonStyles({ variant: "outline", className: "mt-3 w-full sm:w-auto" })}
              >
                Call your professional
              </a>
            ) : null}
          </div>
        </section>
      )}

      <section className="mt-6 border-t border-line pt-5" aria-labelledby="visit-schedule">
        <h2 id="visit-schedule" className="text-xs font-semibold uppercase tracking-wide text-text-muted">
          Schedule
        </h2>
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-4">
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-text-muted">Date</dt>
            <dd className="mt-0.5 font-medium text-text">
              <time dateTime={startsAt}>{formatBookingDate(startsAt)}</time>
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-text-muted">Time</dt>
            <dd className="mt-0.5 font-medium text-text">
              <time dateTime={startsAt}>{formatBookingTime(startsAt)}</time>
            </dd>
          </div>
          {unit !== null ? (
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                Arrival window
              </dt>
              <dd className="mt-0.5 font-medium text-text">{unit.arrival_window_minutes} min</dd>
            </div>
          ) : null}
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-text-muted">
              Estimated work
            </dt>
            <dd className="mt-0.5 font-medium text-text">
              about {unit?.estimated_duration_minutes ?? data.estimated_duration_minutes} min
            </dd>
          </div>
        </dl>
      </section>

      {unit !== null && services.length > 0 ? (
        <section className="mt-6 border-t border-line pt-5" aria-labelledby="visit-service">
          <h2 id="visit-service" className="text-xs font-semibold uppercase tracking-wide text-text-muted">
            Service
          </h2>
          <ul className="mt-2 flex flex-col gap-1 text-sm text-text">
            {services.map((line) => (
              <li key={line.id}>
                {line.label}
                {line.quantity > 1 ? (
                  <span className="text-text-secondary"> × {line.quantity}</span>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {canRequestStartOtp(data) ? <StartCodePrompt visit={data} /> : null}

      <VisitActions visit={data} />
    </article>
  );
  const payment = unit !== null ? (
              <PaidVisitPaymentCard
                unit={unit}
                group={group}
                groupId={groupId ?? group?.id ?? ""}
                orderId={group?.order_id ?? null}
              />
            ) : data.work_tasks.length > 0 ? (
              <VisitTasksPaymentCard visit={data} />
            ) : (
              <aside className="rounded-card border border-line bg-surface p-5 shadow-xs">
                <div className="flex items-center gap-2 text-sm text-text-secondary">
                  <Spinner size="sm" />
                  Loading payment summary…
                </div>
              </aside>
            );

  return (
    <div className="flex flex-col gap-4">
      <div
        className={
          showPaymentColumn
            ? "lg:grid lg:grid-cols-12 lg:gap-8 items-start space-y-4 lg:space-y-0"
            : undefined
        }
      >
        <div className={showPaymentColumn ? "lg:col-span-8 min-w-0 space-y-4" : "space-y-4"}>
          {deciding ? <CompletionDecision visit={data} confirm={confirm} /> : null}
          {group !== null && unit !== null ? <RefundCard group={group} unitId={unit.id} /> : null}
          {deciding ? (
            <div className="rounded-card border border-line bg-surface px-5 py-3 shadow-xs">
              <Disclosure summary="Visit details">{details}</Disclosure>
            </div>
          ) : (
            details
          )}
        </div>

        {showPaymentColumn ? (
          <div className="min-w-0 lg:col-span-4">
            {deciding ? (
              <div className="rounded-card border border-line bg-surface px-5 py-3 shadow-xs">
                <Disclosure summary="Payment summary">{payment}</Disclosure>
              </div>
            ) : (
              payment
            )}
          </div>
        ) : null}
      </div>

      <BookingSupport reference={groupId ?? data.id} />

      {isVisitWorkComplete(data.status) && !otherDialogOpen ? (
        <VisitFeedbackForm bookingId={data.id} isComplete />
      ) : null}

      {thanksOpen ? (
        <ThanksForConfirming
          bookingId={data.id}
          name={data.partner_display_name?.trim() || null}
          onClose={() => setThanksClosed(true)}
        />
      ) : null}
      {/* Coins that arrived after the thanks sheet, or an auto-confirmed visit: once, on the next open. */}
      <CoinsCelebration visits={[data]} paused={confirm.isSuccess} onShowingChange={setCelebrating} />
    </div>
  );
}
