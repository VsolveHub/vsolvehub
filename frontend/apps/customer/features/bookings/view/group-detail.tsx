"use client";

import { useQueries } from "@tanstack/react-query";
import { couponLabel, describeError, isPaid as hasPayment, useServerCountdown } from "@vsolve/query";
import { Button, Dialog, ErrorState, Skeleton, Textarea, buttonStyles } from "@vsolve/ui";
import { CalendarClock, ChevronLeft, Clock, UserCheck } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { WhatsAppUpdatesPrompt } from "@/features/account/view/whatsapp-updates-prompt";
import { formatServiceDuration } from "@/features/checkout/view/duration";
import { CoinsCelebration } from "@/features/coins/view/coins-earned";
import { Money } from "@/features/checkout/view/money";
import { CustomerPushPromptCard } from "@/features/notifications/view/CustomerPushPromptCard";
import { useBookingPayment } from "@/features/payment/use-booking-payment";
import { PayBox } from "@/features/payment/view/pay-box";
import { PaymentTotals } from "@/features/payment/view/payment-totals";
import { RefundCard } from "@/features/payment/view/refund-card";
import {
  canShowVisitFeedback,
  CompletedVisitsFeedback,
  VisitFeedbackForm,
} from "@/features/ratings/view/visit-feedback-form";
import { BookingSupport } from "@/features/support/view/booking-support";
import { visitQuery } from "@/features/visit/queries";
import { claimViewport } from "@/lib/focus-mode";

import {
  bookingPhase,
  bookingTitle,
  canPay,
  holdDeadline,
  isPaidGroup,
  type BookingPhase,
} from "../model/booking-phase";
import { CANCEL_FEEDBACK_MAX, CANCEL_REASONS } from "../model/cancel-reasons";
import {
  hasLiveVisit,
  isCancellationRefused,
  isGroupVersionConflict,
  isPartnerOnTheWayOrBeyond,
  isTerminal,
  useBookingGroup,
  useCancelBookingGroup,
  type BookingGroup,
  type CancelReason,
  type FulfilmentUnit,
} from "../queries";
import { StatusHero } from "./booking-hero";
import {
  arrivalWindow,
  cleanServiceLabel,
  formatBookingDate,
  formatBookingWhen,
  linePresentationLabel,
  serviceLinesOf,
} from "./booking-format";
import { GROUP_STATUS_LABELS, UnitStatusBadge } from "./group-status";
import { NextStepBar } from "./next-step-bar";
import { PaidCelebration } from "./paid-celebration";
import {
  MultiVisitOverviewCard,
  PaidGroupPaymentCard,
  PaidVisitPaymentCard,
  SingleVisitDetailCard,
} from "./paid-visit-cards";
import { ServiceAddress, type BookingServiceAddress } from "./service-address";

/**
 * One Booking Group, in every state it can be in (redesigned with the app, owner decision
 * 2026-11-29): a one-line next step, a status card, each visit, the payment,
 * help, and the way out.
 *
 * ## This screen does not drive anything
 *
 * Confirmation emitted a transactional outbox event; Celery owns every deadline from there. This
 * component polls a read and renders what came back, so closing the tab changes nothing. The
 * legacy `POST /checkouts/{id}/search/advance/` is deliberately never called from here.
 *
 * ## What the Customer is told about the Partner
 *
 * A unit publishes `professional` only once a Booking exists. Before payment the screen says a
 * professional is reserved and nothing more; it never invents a stand-in for someone not named.
 *
 * Paid visits keep their own cards (`paid-visit-cards.tsx`): a one-visit booking's card is its
 * live view, with the start code, the completion decision and reschedule/cancel.
 */

/** After a payment hold ends: how often, and for how long, the booking is re-read. */
const HOLD_ENDED_POLL_MS = 3_000;
const HOLD_ENDED_POLL_FOR_MS = 60_000;

function BackToBookingsLink() {
  return (
    <Link
      href="/activity"
      aria-label="Back to Bookings"
      className="grid size-10 shrink-0 place-items-center rounded-full border border-line bg-surface shadow-xs hover:bg-surface-sunken"
    >
      <ChevronLeft className="size-5" strokeWidth={2.2} aria-hidden />
    </Link>
  );
}

function Header({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <header className="flex items-center gap-3">
      <BackToBookingsLink />
      <div className="min-w-0">
        <h1 className="truncate text-xl font-bold text-navy-950 sm:text-2xl">{title}</h1>
        {subtitle ? <p className="truncate text-xs text-text-secondary sm:text-sm">{subtitle}</p> : null}
      </div>
    </header>
  );
}

/** A visit before payment: what, when, and whether someone is reserved yet. */
function UnitCard({
  unit,
  index,
  total,
  address,
}: {
  unit: FulfilmentUnit;
  index: number;
  total: number;
  address: BookingServiceAddress | undefined;
}) {
  const services = serviceLinesOf(unit);
  const isReserved = unit.professional !== null || unit.status === "HELD" || unit.status === "PAYMENT_PENDING";

  return (
    <li className="rounded-card border border-line bg-surface p-4 shadow-xs">
      {total > 1 ? (
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-text-muted">
            Visit {index + 1} of {total}
          </h3>
          <UnitStatusBadge unit={unit} />
        </div>
      ) : null}

      {services.map((line) => (
        <p key={line.id} className="text-base font-semibold text-text">
          {cleanServiceLabel(line.label, line.quantity)}
          {line.quantity > 1 ? <span className="font-normal text-text-secondary"> × {line.quantity}</span> : null}
        </p>
      ))}

      <div className="mt-2 space-y-1.5 text-sm text-text-secondary">
        <p className="flex items-center gap-2">
          <CalendarClock className="size-4 shrink-0 text-[#756C5E]" aria-hidden />
          <span>
            {formatBookingDate(unit.starts_at)} · arrives {arrivalWindow(unit)}
          </span>
        </p>
        <p className="flex items-center gap-2">
          <Clock className="size-4 shrink-0 text-[#756C5E]" aria-hidden />
          <span>About {formatServiceDuration(unit.estimated_duration_minutes)} of work</span>
        </p>
      </div>

      <ServiceAddress address={address} />

      {isReserved ? (
        <div className="mt-3 flex items-start gap-2.5 border-t border-line/70 pt-3">
          <UserCheck className="mt-0.5 size-[18px] shrink-0 text-emerald-700" aria-hidden />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-text">Professional reserved</p>
            <p className="text-xs text-text-secondary">Name and contact unlock after payment.</p>
          </div>
        </div>
      ) : null}

      {unit.status === "RECOVERY_REQUIRED" ? (
        <p className="mt-3 rounded-xl bg-surface-sunken p-3 text-sm leading-6 text-text-secondary">
          Your professional had to step back. We are assigning someone else now — if we cannot, this
          visit is cancelled and refunded in full automatically.
        </p>
      ) : null}
    </li>
  );
}

type Line = FulfilmentUnit["lines"][number];

/** A ₹0 minimum-visit top-up is not a charge (the cart and checkout leave it out too). */
function isShown(line: Line): boolean {
  return !(line.kind === "MINIMUM_VISIT_ADJUSTMENT" && line.amount.amount_paise === 0);
}

function lineLabel(line: Line): string {
  return line.kind === "SERVICE" ? cleanServiceLabel(line.label, line.quantity) : linePresentationLabel(line);
}

/** What the booking costs while nobody can pay yet: the bill, the coupon, and what is left to pay. */
function PendingTotals({ pending }: { pending: NonNullable<BookingGroup["pending_payment"]> }) {
  const money = (paise: number) => ({ amount_paise: paise, currency: pending.currency });
  const discounted = pending.coupon_discount_paise > 0;
  return (
    <div className="mt-3 space-y-2 border-t border-line pt-3">
      {discounted ? (
        <>
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-text-secondary">Bill total</dt>
            <dd className="shrink-0 tabular-nums text-text"><Money value={money(pending.bill_paise)} /></dd>
          </div>
          <div className="flex items-baseline justify-between gap-3">
            <dt className="min-w-0 wrap-anywhere text-text-secondary">{couponLabel(pending.coupon_code)}</dt>
            <dd className="shrink-0 tabular-nums text-success-text">−<Money value={money(pending.coupon_discount_paise)} /></dd>
          </div>
        </>
      ) : null}
      <div className="flex items-baseline justify-between gap-3">
        <dt className="text-base font-bold text-text">To pay</dt>
        <dd data-numeric className="text-lg font-extrabold tabular-nums text-text">
          <Money value={money(pending.to_pay_paise)} />
        </dd>
      </div>
      {pending.coupon_error ? <p className="text-xs text-critical">{pending.coupon_error}</p> : null}
    </div>
  );
}

/**
 * Pay, where the booking page shows it: in the payment card on a wide screen, pinned to the
 * bottom on a phone. One `useBookingPayment` for both, so they share one attempt, one error and
 * one profile check.
 */
function PayControls({ group }: { group: BookingGroup }) {
  const { handlePay, isPaying, payError, profileDialog, box, reference, state } =
    useBookingPayment(group);
  const toPay = box.preview?.to_pay_paise ?? null;
  const isConfirming = state === "confirming" || state === "check";
  const payLabel = toPay === 0 ? "Confirm" : state === "not-charged" ? "Try again" : "Pay now";

  useEffect(() => claimViewport(), []);

  // While a payment is being confirmed there is no Pay button anywhere, so nobody pays twice.
  const confirmingNotice = (
    <div role="status" className="min-w-0">
      <p className="text-sm font-bold text-navy-950">
        {state === "confirming" ? "Confirming your payment…" : "We are confirming this payment"}
      </p>
      <p className="text-xs text-text-secondary">Do not pay again.</p>
    </div>
  );
  const detailsLink =
    state === "check" ? (
      <Link
        href={`/bookings/${group.id}/pay`}
        className={buttonStyles({ variant: "outline", size: "sm", className: "shrink-0" })}
      >
        Payment details
      </Link>
    ) : null;

  return (
    <>
      {reference && !isConfirming ? <PayBox box={box} reference={reference} /> : null}
      {/* The published fee table lives on the refund policy page (server-rendered from the same
          policy the app shows); a new tab keeps this booking open. */}
      <a
        href="/refund-policy"
        target="_blank"
        rel="noopener"
        className="mt-3 flex min-h-11 items-center justify-between text-sm font-semibold text-text-link hover:underline"
      >
        See cancellation fees
        <span aria-hidden className="text-text-muted">
          ›
        </span>
      </a>
      {payError ? (
        <p className="mt-3 text-center text-xs font-medium text-critical" role="alert">
          {payError}
        </p>
      ) : state === "not-charged" ? (
        <p className="mt-3 text-center text-xs text-text-secondary">
          That payment did not go through. If money left your account, it will be returned to you.
        </p>
      ) : null}

      <div className="mt-4 hidden lg:block">
        {isConfirming ? (
          <div className="flex items-center justify-between gap-3 rounded-xl bg-surface-sunken p-3">
            {confirmingNotice}
            {detailsLink}
          </div>
        ) : (
          <Button
            loading={isPaying}
            disabled={!box.ready}
            loadingLabel="Opening payment..."
            onClick={handlePay}
            className="h-12 w-full justify-center bg-[#EA580C] text-base font-bold text-white hover:bg-[#C2410C]"
          >
            {payLabel}
          </Button>
        )}
      </div>

      <div className="fixed inset-x-0 bottom-0 z-[60] border-t border-line bg-white px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] pt-3 shadow-[0_-4px_20px_rgba(0,0,0,0.08)] lg:hidden">
        <div className="mx-auto flex max-w-lg items-center justify-between gap-4">
          {isConfirming ? (
            <>
              {confirmingNotice}
              {detailsLink}
            </>
          ) : (
            <>
              <div className="min-w-0">
                <p className="text-xs font-medium text-text-secondary">Amount to pay</p>
                <p className="text-2xl font-extrabold tabular-nums text-navy-950">
                  {toPay === null ? "…" : <Money value={{ amount_paise: toPay, currency: "INR" }} />}
                </p>
              </div>
              <Button
                loading={isPaying}
                disabled={!box.ready}
                loadingLabel="Opening..."
                onClick={handlePay}
                className="h-12 shrink-0 bg-[#EA580C] px-7 text-base font-bold text-white hover:bg-[#C2410C]"
              >
                {payLabel}
              </Button>
            </>
          )}
        </div>
      </div>
      {profileDialog}
    </>
  );
}

function PaymentCard({
  group,
  phase,
  holdEnded,
}: {
  group: BookingGroup;
  phase: BookingPhase;
  holdEnded: boolean;
}) {
  const isMultiVisit = group.units.length > 1;
  const askedToPay = phase.kind === "pay" && canPay(group) && !holdEnded;
  const note =
    phase.kind === "pay"
      ? askedToPay
        ? "Pay to confirm your booking."
        : null
      : phase.kind === "searching"
        ? "Not charged yet — you pay once a professional is found."
        : null;

  return (
    <section aria-labelledby="booking-payment-heading" className="rounded-card border border-line bg-surface p-4 shadow-xs sm:p-5">
      <h2 id="booking-payment-heading" className="text-base font-bold text-text">
        Payment
      </h2>

      <dl className="text-sm">
        {group.units.map((unit, index) => (
          <div key={unit.id} className={index === 0 ? "mt-3 space-y-2" : "mt-3 space-y-2 border-t border-line/70 pt-3"}>
            {isMultiVisit ? <p className="text-xs font-semibold text-text-muted">Visit {index + 1}</p> : null}
            {unit.lines.filter(isShown).map((line) => (
              <div key={line.id} className="flex items-start justify-between gap-3">
                <dt className="min-w-0 text-text-secondary">
                  {lineLabel(line)}
                  {line.kind === "SERVICE" && line.quantity > 1 ? ` × ${line.quantity}` : ""}
                </dt>
                <dd data-numeric className="shrink-0 tabular-nums text-text">
                  <Money value={line.amount} />
                </dd>
              </div>
            ))}
          </div>
        ))}

        {!askedToPay && group.pending_payment !== null ? <PendingTotals pending={group.pending_payment} /> : null}
      </dl>
      {/* A payment that arrived after the booking had closed is still the Customer's money. */}
      {hasPayment(group.payment_summary) ? (
        <div className="mt-3 border-t border-line pt-3">
          <PaymentTotals summary={group.payment_summary} />
        </div>
      ) : null}

      {note ? <p className="mt-3 rounded-xl bg-surface-sunken px-3 py-2.5 text-xs leading-relaxed text-text-secondary">{note}</p> : null}

      {askedToPay ? <PayControls group={group} /> : null}
    </section>
  );
}

function BookingReference({ id }: { id: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard?.writeText(id).then(() => setCopied(true));
      }}
      className="min-h-11 text-xs text-text-muted hover:text-text-secondary"
    >
      Booking ref #{id.slice(0, 8).toUpperCase()} · {copied ? "Copied" : "Copy"}
      <span className="sr-only"> (full reference {id})</span>
    </button>
  );
}

/**
 * Confirms a cancel and asks why (contract 1.120.0 keeps the answer with the booking). A reason
 * is required and none is pre-selected, so what is kept is what the customer chose.
 */
function CancelDialog({
  group,
  isOpen,
  isCancelling,
  errorMessage,
  onConfirm,
  onClose,
}: {
  group: BookingGroup;
  isOpen: boolean;
  isCancelling: boolean;
  errorMessage: string | null;
  onConfirm: (reason: CancelReason, feedback: string) => void;
  onClose: () => void;
}) {
  const count = group.units.length;
  const [reason, setReason] = useState<CancelReason | null>(null);
  const [feedback, setFeedback] = useState("");

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(next) => {
        if (!next && !isCancelling) onClose();
      }}
      dismissable={!isCancelling}
      title="Cancel this booking?"
      description={`${count === 1 ? "The visit" : `All ${count} visits`} will be cancelled. If a payment is still being confirmed, it will be returned to you.`}
    >
      <div className="space-y-4">
        <fieldset>
          <legend className="mb-2 text-sm font-semibold text-text">Why are you cancelling?</legend>
          <div className="space-y-1.5">
            {CANCEL_REASONS.map((option) => (
              <label
                key={option.code}
                className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-control border px-3 py-2 text-sm ${
                  reason === option.code ? "border-[#EA580C] bg-[#FFF8F3]" : "border-line bg-surface"
                }`}
              >
                <input
                  type="radio"
                  name="cancel-reason"
                  value={option.code}
                  checked={reason === option.code}
                  disabled={isCancelling}
                  onChange={() => setReason(option.code)}
                  className="accent-[#EA580C]"
                />
                <span className="text-text">{option.label}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div>
          <label htmlFor="cancel-feedback" className="mb-1 block text-sm font-semibold text-text">
            Anything else? (optional)
          </label>
          <Textarea
            id="cancel-feedback"
            rows={2}
            maxLength={CANCEL_FEEDBACK_MAX}
            disabled={isCancelling}
            placeholder="Tell us what went wrong"
            value={feedback}
            onChange={(event) => setFeedback(event.target.value)}
          />
        </div>
        {errorMessage !== null ? (
          <p className="text-sm text-critical" role="alert">
            {errorMessage}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-3 border-t border-line pt-3">
          <Button
            variant="danger"
            disabled={reason === null}
            onClick={() => {
              if (reason !== null) onConfirm(reason, feedback);
            }}
            loading={isCancelling}
            loadingLabel="Cancelling"
          >
            Cancel booking
          </Button>
          <Button variant="outline" onClick={onClose} disabled={isCancelling}>
            Keep it
          </Button>
        </div>
        {reason === null ? <p className="text-xs text-text-muted">Choose a reason to continue.</p> : null}
      </div>
    </Dialog>
  );
}

function describeCancelFailure(error: unknown): string {
  if (isGroupVersionConflict(error)) {
    return "This booking changed while you were deciding, so we did not cancel it. We have reloaded it — check where it is now before trying again.";
  }
  if (isCancellationRefused(error)) {
    return "This booking can no longer be cancelled from here. Please contact support.";
  }
  return describeError(error, "mutation").message;
}

export function BookingGroupDetail({ groupId }: { groupId: string }) {
  const groupQuery = useBookingGroup(groupId);
  const cancelGroup = useCancelBookingGroup();
  const [isCancelOpen, setIsCancelOpen] = useState(false);
  // One dialog at a time: the ratings wait while a celebration shows, and the coins wait for
  // "Booking confirmed". `coinsShowing` starts held: the rating waits until the finished visits'
  // coins have been checked, so "V Coins earned" always comes before "Rate your partner".
  const [paidShowing, setPaidShowing] = useState(false);
  const [coinsShowing, setCoinsShowing] = useState(true);
  const group = groupQuery.data;

  // A booking waiting for payment is not polled (only the customer can move it), so when its
  // hold ends the page re-reads it itself until the server has moved it on, and stops offering
  // Pay meanwhile: paying an ended hold is refused.
  const payDeadline =
    group !== undefined && bookingPhase(group).kind === "pay" && canPay(group)
      ? holdDeadline(group)
      : null;
  const holdCountdown = useServerCountdown(payDeadline, 1000);
  const holdEnded = holdCountdown?.isExpired === true;
  const { refetch } = groupQuery;
  useEffect(() => {
    if (!holdEnded) return;
    const poll = setInterval(() => void refetch(), HOLD_ENDED_POLL_MS);
    const stop = setTimeout(() => clearInterval(poll), HOLD_ENDED_POLL_FOR_MS);
    return () => {
      clearInterval(poll);
      clearTimeout(stop);
    };
  }, [holdEnded, refetch]);

  if (groupQuery.isPending) {
    return (
      <div className="flex flex-col gap-3">
        <Header title="Your booking" />
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-36 w-full" />
      </div>
    );
  }

  if (groupQuery.isError || !group) {
    return (
      <div className="flex flex-col gap-4">
        <Header title="Your booking" />
        <ErrorState
          title="We could not load this booking"
          message={describeError(groupQuery.error, "read").message}
          actionLabel="Try again"
          onAction={() => void groupQuery.refetch()}
        />
      </div>
    );
  }

  const phase = bookingPhase(group);
  const isPaid = isPaidGroup(group);
  const isPartnerOnTheWay = isPartnerOnTheWayOrBeyond(group);
  const canCancel = !isTerminal(group) && !isPartnerOnTheWay;
  // The page polls a live visit, but the customer at the door may not want to wait for the tick.
  const canRefresh = hasLiveVisit(group);
  const showPayBar = phase.kind === "pay" && canPay(group) && !holdEnded;
  const isSinglePaidVisit = isPaid && group.units.length === 1;
  const isMultiPaidVisit = isPaid && group.units.length > 1;
  const isSingleVisitHelp =
    group.units.length === 1 && phase.kind !== "pay" && (isPaid || group.status === "CANCELLED");

  // The one visit to ask about, or null; tested here so the id handed on is a real one.
  const feedbackUnit = isSinglePaidVisit ? group.units[0] : undefined;
  const singleVisitFeedbackId =
    feedbackUnit !== undefined &&
    feedbackUnit.booking_id !== null &&
    canShowVisitFeedback({
      bookingId: feedbackUnit.booking_id,
      isPaid,
      unitStatus: feedbackUnit.status,
      bookingStatus: feedbackUnit.booking_status,
    })
      ? feedbackUnit.booking_id
      : null;

  return (
    <div className={showPayBar ? "space-y-4 pb-28 lg:pb-12" : "space-y-4 pb-20 lg:pb-12"}>
      <Header title={bookingTitle(group)} subtitle={`Requested ${formatBookingWhen(group.created_at)}`} />

      <NextStepBar group={group} />
      <PaidCelebration group={group} onShowingChange={setPaidShowing} />
      <GroupCoinsCelebration group={group} paused={paidShowing} onShowingChange={setCoinsShowing} />

      <div className="space-y-4 lg:grid lg:grid-cols-12 lg:items-start lg:gap-8 lg:space-y-0">
        <div className="min-w-0 space-y-4 lg:col-span-8">
          <StatusHero group={group} phase={phase} />
          <RefundCard group={group} />

          {isSinglePaidVisit && group.units[0] !== undefined ? (
            <SingleVisitDetailCard
              unit={group.units[0]}
              groupId={group.id}
              isPaid={isPaid}
              address={group.service_address}
              groupReadAt={groupQuery.dataUpdatedAt}
            />
          ) : isMultiPaidVisit ? (
            <ul className="flex flex-col gap-3">
              {group.units.map((unit, index) => (
                <MultiVisitOverviewCard
                  key={unit.id}
                  unit={unit}
                  index={index}
                  total={group.units.length}
                  groupId={group.id}
                  isPaid={isPaid}
                  address={group.service_address}
                  groupReadAt={groupQuery.dataUpdatedAt}
                />
              ))}
            </ul>
          ) : (
            <ul className="flex flex-col gap-3">
              {group.units.map((unit, index) => (
                <UnitCard
                  key={unit.id}
                  unit={unit}
                  index={index}
                  total={group.units.length}
                  address={group.service_address}
                />
              ))}
            </ul>
          )}

          <CustomerPushPromptCard bookingId={groupId} />
          <WhatsAppUpdatesPrompt />
        </div>

        <div className="min-w-0 space-y-4 lg:sticky lg:top-24 lg:col-span-4 lg:self-start">
          {isSinglePaidVisit && group.units[0] !== undefined ? (
            <PaidVisitPaymentCard
              unit={group.units[0]}
              group={group}
              groupId={group.id}
              orderId={group.order_id}
            />
          ) : isMultiPaidVisit ? (
            <PaidGroupPaymentCard group={group} />
          ) : (
            <PaymentCard group={group} phase={phase} holdEnded={holdEnded} />
          )}

          <BookingSupport reference={group.id} variant={isSingleVisitHelp ? "faq" : "compact"} />

          {cancelGroup.isError && !isCancelOpen ? (
            <p className="text-sm text-critical" role="alert">
              {describeCancelFailure(cancelGroup.error)}
            </p>
          ) : null}

          <div className="flex flex-col items-center gap-1">
            {canRefresh ? (
              <button
                type="button"
                onClick={() => void groupQuery.refetch()}
                disabled={groupQuery.isFetching}
                className={buttonStyles({ variant: "outline", size: "sm" })}
              >
                Refresh now
              </button>
            ) : null}
            {canCancel ? (
              <button
                type="button"
                onClick={() => setIsCancelOpen(true)}
                className="min-h-11 px-4 text-sm font-semibold text-danger-text hover:underline"
              >
                Cancel booking
              </button>
            ) : null}
            <BookingReference id={group.id} />
          </div>
        </div>
      </div>

      {paidShowing || coinsShowing ? null : (
        <>
          {singleVisitFeedbackId === null ? null : <VisitFeedbackForm bookingId={singleVisitFeedbackId} isComplete />}
          {isMultiPaidVisit ? <CompletedVisitsFeedback units={group.units} isPaid={isPaid} /> : null}
        </>
      )}

      {/* Only where a cancel is possible. Kept while open so a cancel that just landed can close it. */}
      {canCancel || isCancelOpen ? (
        <CancelDialog
          group={group}
          isOpen={isCancelOpen}
          isCancelling={cancelGroup.isPending}
          errorMessage={cancelGroup.isError ? describeCancelFailure(cancelGroup.error) : null}
          onConfirm={(reason, feedback) =>
            cancelGroup.mutate(
              { groupId: group.id, expectedVersion: group.version, reason, feedback },
              { onSuccess: () => setIsCancelOpen(false) },
            )
          }
          onClose={() => {
            cancelGroup.reset();
            setIsCancelOpen(false);
          }}
        />
      ) : null}
    </div>
  );
}

export { GROUP_STATUS_LABELS };

/** "V Coins earned" for this booking's finished visits, one at a time (same cached reads as the cards). */
function GroupCoinsCelebration({
  group,
  paused,
  onShowingChange,
}: {
  group: BookingGroup;
  paused: boolean;
  onShowingChange: (showing: boolean) => void;
}) {
  const finished = group.units
    .filter((unit) => unit.booking_status === "COMPLETED")
    .map((unit) => unit.booking_id)
    .filter((id): id is string => id !== null);
  const reads = useQueries({ queries: finished.map((id) => visitQuery(id)) });

  return (
    <CoinsCelebration
      visits={reads.map((read) => read.data)}
      paused={paused}
      checking={reads.some((read) => read.isPending)}
      onShowingChange={onShowingChange}
    />
  );
}
