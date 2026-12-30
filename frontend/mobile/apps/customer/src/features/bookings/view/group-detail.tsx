// Ported from frontend/apps/customer/features/bookings/view/group-detail.tsx, redesigned for the
// phone (owner decision 2026-11-29): one screen for every state of a booking.
import { useQueries } from "@tanstack/react-query";
import {
  couponLabel,
  describeError,
  groupPaymentBadge,
  isPaid as hasPayment,
  tracksRefunds,
  useServerCountdown,
  visitPaymentBadge,
} from "@vsolve/query/native";
import {
  ActionBar,
  AppHeader,
  Badge,
  Button,
  COLOR_TOKENS,
  Dialog,
  ErrorState,
  Screen,
  Sheet,
  Skeleton,
  Spinner,
  Text,
  Textarea,
} from "@vsolve/mobile-ui";
import * as Clipboard from "expo-clipboard";
import { Link, useRouter } from "expo-router";
import { CalendarClock, ChevronRight, Clock, UserCheck } from "lucide-react-native";
import { useEffect, useState, type ReactNode } from "react";
import { Pressable, View } from "react-native";

import { CoinsCelebration } from "@/features/account/view/coins-earned";
import { CoinsRewardRow } from "@/features/account/view/coins-reward-row";
import { CancellationLadder } from "@/features/booking/view/cancellation-ladder";
import { formatServiceDuration } from "@/features/checkout/view/duration";
import { useBookingPayment, type BookingPayment } from "@/features/payment/use-booking-payment";
import { useBookingRefunds } from "@/features/payment/refund-queries";
import { PayBox } from "@/features/payment/view/pay-box";
import { PaymentTotals } from "@/features/payment/view/payment-totals";
import { RefundCard } from "@/features/payment/view/refund-card";
import { Money } from "@/features/payment/view/money";
import { CompletedVisitsFeedback } from "@/features/ratings/view/visit-feedback-form";
import { BookingSupport } from "@/features/support/view/booking-support";
import { useVisit, visitQuery } from "@/features/visit/queries";
import { bookingVisitHref } from "@/lib/routes";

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
  type CancelReason,
  isCancellationRefused,
  isGroupVersionConflict,
  isPartnerOnTheWayOrBeyond,
  isTerminal,
  newestBookingStatus,
  useBookingGroup,
  useCancelBookingGroup,
  type BookingGroup,
  type FulfilmentUnit,
} from "../queries";
import { StatusHero } from "./booking-hero";
import { NextStepBar } from "./next-step-bar";
import { PaidCelebration } from "./paid-celebration";
import {
  arrivalWindow,
  cleanServiceLabel,
  formatBookingDate,
  formatBookingWhen,
  linePresentationLabel,
} from "./booking-format";
import { VisitChip } from "./group-status";
import { ProfessionalCard } from "./professional-card";
import { ServiceAddress } from "./service-address";
import { VisitStartCode } from "./visit-start-code";

const ICON_INK = COLOR_TOKENS.textMuted;
/** After a payment hold ends: how often, and for how long, the booking is re-read. */
const HOLD_ENDED_POLL_MS = 3_000;
const HOLD_ENDED_POLL_FOR_MS = 60_000;

function Header({ title, subtitle }: { title: string; subtitle?: string }) {
  const router = useRouter();
  return (
    <AppHeader
      title={title}
      subtitle={subtitle}
      backLabel="Back to bookings"
      onBack={() => router.push("/activity" as never)}
    />
  );
}

function InfoRow({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <View className="flex-row items-center gap-2">
      {icon}
      <Text className="min-w-0 flex-1 text-sm text-text-secondary">{children}</Text>
    </View>
  );
}

/** Who is coming: the real professional once paid, a reserved place before, nothing while searching. */
function ProfessionalRow({ unit, isPaid }: { unit: FulfilmentUnit; isPaid: boolean }) {
  if (unit.professional && isPaid) {
    return (
      <View className="mt-3 border-t border-line/70 pt-3">
        <Text className="mb-2 text-xs font-semibold uppercase tracking-wider text-text-muted">Your professional</Text>
        <ProfessionalCard professional={unit.professional} embedded />
      </View>
    );
  }
  if (unit.professional || unit.status === "HELD" || unit.status === "PAYMENT_PENDING") {
    return (
      <View className="mt-3 flex-row items-start gap-2.5 border-t border-line/70 pt-3">
        <UserCheck size={18} color={COLOR_TOKENS.successText} />
        <View className="min-w-0 flex-1">
          <Text className="text-sm font-semibold text-text">Professional reserved</Text>
          <Text className="text-xs text-text-secondary">Name and contact unlock after payment.</Text>
        </View>
      </View>
    );
  }
  return null;
}

function VisitCard({
  group,
  unit,
  index,
  isPaid,
  groupReadAt,
}: {
  group: BookingGroup;
  unit: FulfilmentUnit;
  index: number;
  isPaid: boolean;
  /** When the group read this unit came from was fetched (`dataUpdatedAt`). */
  groupReadAt: number;
}) {
  const total = group.units.length;
  // The same cached read the next-step bar uses: the chip follows whichever read is newer.
  const visit = useVisit(unit.booking_id);
  const bookingStatus = newestBookingStatus(
    { status: unit.booking_status, readAt: groupReadAt },
    visit.data === undefined ? null : { status: visit.data.status, readAt: visit.dataUpdatedAt },
  );

  return (
    <View className="rounded-2xl border border-line bg-surface p-4 shadow-xs">
      {total > 1 ? (
        <Text className="mb-1 text-xs font-semibold uppercase tracking-wider text-text-muted">
          Visit {index + 1} of {total}
        </Text>
      ) : null}

      <View className="flex-row items-start justify-between gap-2">
        <Text accessibilityRole="header" className="flex-1 text-base font-semibold text-text">
          {bookingTitle({ units: [unit] })}
        </Text>
        <VisitChip unit={unit} bookingStatus={bookingStatus} visit={visit.data} />
      </View>

      <View className="mt-2 gap-1.5">
        <InfoRow icon={<CalendarClock size={16} color={ICON_INK} />}>
          {formatBookingDate(unit.starts_at)} · arrives {arrivalWindow(unit)}
        </InfoRow>
        <InfoRow icon={<Clock size={16} color={ICON_INK} />}>
          About {formatServiceDuration(unit.estimated_duration_minutes)} of work
        </InfoRow>
      </View>

      <ServiceAddress address={group.service_address} />

      <ProfessionalRow unit={unit} isPaid={isPaid} />

      {unit.status === "RECOVERY_REQUIRED" ? (
        <Text className="mt-3 rounded-xl bg-surface-sunken p-3 text-sm leading-6 text-text-secondary">
          Your professional had to step back. We are assigning someone else now — if we cannot, this visit is
          cancelled and refunded in full automatically.
        </Text>
      ) : null}

      {unit.booking_id && bookingStatus ? (
        <View className="mt-3">
          <VisitStartCode bookingId={unit.booking_id} status={bookingStatus} />
        </View>
      ) : null}

      {visit.data?.status === "COMPLETED" ? <CoinsRewardRow visit={visit.data} className="mt-3" /> : null}

      {unit.booking_id ? (
        <Link href={bookingVisitHref(group.id, unit.booking_id) as never} asChild>
          <Pressable
            accessibilityRole="link"
            className="mt-3 min-h-11 flex-row items-center justify-between border-t border-line/70 pt-3"
          >
            <Text className="text-sm font-semibold text-text-link">Visit details</Text>
            <ChevronRight size={18} color={COLOR_TOKENS.text} />
          </Pressable>
        </Link>
      ) : null}
    </View>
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

/** The fee table that used to be its own payment screen, one tap away instead of in the way. */
function CancellationFeesLink() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable
        accessibilityRole="button"
        onPress={() => setOpen(true)}
        className="mt-2 min-h-11 flex-row items-center justify-between"
      >
        <Text className="text-sm font-semibold text-text-link">See cancellation fees</Text>
        <ChevronRight size={18} color={COLOR_TOKENS.text} />
      </Pressable>
      <Sheet open={open} onOpenChange={setOpen} title="If you cancel">
        <CancellationLadder />
      </Sheet>
    </>
  );
}

/** What the booking costs while nobody can pay yet: the bill, the coupon, and what is left to pay. */
function PendingTotals({ pending }: { pending: NonNullable<BookingGroup["pending_payment"]> }) {
  const money = (paise: number) => ({ amount_paise: paise, currency: pending.currency });
  return (
    <View className="mt-3 gap-2 border-t border-line pt-3">
      {pending.coupon_discount_paise > 0 ? (
        <>
          <View className="flex-row items-baseline justify-between gap-3">
            <Text className="min-w-0 flex-1 text-sm text-text-secondary">Bill total</Text>
            <Money value={money(pending.bill_paise)} className="shrink-0 text-sm tabular-nums text-text" />
          </View>
          <View className="flex-row items-baseline justify-between gap-3">
            <Text className="min-w-0 flex-1 text-sm text-text-secondary">{couponLabel(pending.coupon_code)}</Text>
            <Text className="shrink-0 text-sm tabular-nums text-success-text">
              −<Money value={money(pending.coupon_discount_paise)} className="text-sm tabular-nums text-success-text" />
            </Text>
          </View>
        </>
      ) : null}
      <View className="flex-row items-baseline justify-between">
        <Text className="text-base font-bold text-text">To pay</Text>
        <Money value={money(pending.to_pay_paise)} className="text-lg font-extrabold tabular-nums text-text" />
      </View>
      {pending.coupon_error ? <Text className="text-xs text-critical">{pending.coupon_error}</Text> : null}
    </View>
  );
}

function PaymentCard({
  group,
  phase,
  isPaid,
  payment,
}: {
  group: BookingGroup;
  phase: BookingPhase;
  isPaid: boolean;
  payment: BookingPayment | null;
}) {
  const isMultiVisit = group.units.length > 1;
  const refunds = useBookingRefunds(group);
  // Null when the visits differ (each then shows its own) or a refund is still being read.
  const badge = isPaid ? groupPaymentBadge(group, refunds) : null;

  const note = isPaid
    ? null
    : phase.kind === "pay"
      ? canPay(group)
        ? "Pay to confirm your booking."
        : null
      : phase.kind === "searching"
        ? "Not charged yet — you pay once a professional is found."
        : null;

  return (
    <View className="rounded-2xl border border-line bg-surface p-4 shadow-xs">
      <View className="flex-row items-center justify-between gap-2">
        <Text className="text-base font-bold text-text">Payment</Text>
        {badge !== null ? <Badge tone={badge.tone}>{badge.label}</Badge> : null}
      </View>

      {group.units.map((unit, index) => {
        const visitBadge = isPaid && isMultiVisit && badge === null ? visitPaymentBadge(unit, group, refunds) : null;
        return (
          <View key={unit.id} className={index === 0 ? "mt-3 gap-2" : "mt-3 gap-2 border-t border-line/70 pt-3"}>
            {isMultiVisit ? (
              <View className="flex-row items-center justify-between gap-2">
                <Text className="text-xs font-semibold text-text-muted">Visit {index + 1}</Text>
                {visitBadge !== null ? <Badge tone={visitBadge.tone}>{visitBadge.label}</Badge> : null}
              </View>
            ) : null}
            {unit.lines.filter(isShown).map((line) => (
              <View key={line.id} className="flex-row items-start justify-between gap-3">
                <Text className="min-w-0 flex-1 text-sm text-text-secondary">
                  {lineLabel(line)}
                  {line.kind === "SERVICE" && line.quantity > 1 ? ` × ${line.quantity}` : ""}
                </Text>
                <Money value={line.amount} className="shrink-0 text-sm tabular-nums text-text" />
              </View>
            ))}
          </View>
        );
      })}

      {hasPayment(group.payment_summary) ? (
        <View className="mt-3 border-t border-line pt-3">
          {/* The refund card above says what came back; without one, this does. */}
          <PaymentTotals summary={group.payment_summary} showsReturned={!isPaid} />
        </View>
      ) : group.pending_payment !== null && (phase.kind !== "pay" || !canPay(group)) ? (
        <PendingTotals pending={group.pending_payment} />
      ) : null}

      {note ? (
        <View className="mt-3 rounded-xl bg-surface-sunken px-3 py-2.5">
          <Text className="text-xs leading-relaxed text-text-secondary">{note}</Text>
        </View>
      ) : null}

      {payment !== null ? (
        <>
          {payment.reference && payment.state !== "confirming" && payment.state !== "check" ? (
            <PayBox box={payment.box} reference={payment.reference} />
          ) : null}
          <CancellationFeesLink />
        </>
      ) : null}

      {group.order_id !== null ? (
        <Link href={`/bookings/${group.id}/receipt` as never} asChild>
          <Pressable accessibilityRole="link" className="mt-3 min-h-11 flex-row items-center justify-between">
            <Text className="text-sm font-semibold text-text-link">View receipt</Text>
            <ChevronRight size={18} color={COLOR_TOKENS.text} />
          </Pressable>
        </Link>
      ) : null}
    </View>
  );
}

/**
 * Pay, pinned to the bottom. "Pay now" opens the payment straight away (no separate payment page);
 * after it closes the bar says what happened, and never offers Pay while a payment is being
 * confirmed, so nobody pays twice.
 */
function PayBar({ group, payment }: { group: BookingGroup; payment: BookingPayment }) {
  const toPay = payment.box.preview?.to_pay_paise ?? null;

  if (payment.state === "confirming" || payment.state === "check") {
    return (
      <ActionBar>
        <View className="flex-row flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <View className="min-w-0 flex-1">
            <Text className="text-sm font-bold text-navy-900">
              {payment.state === "confirming" ? "Confirming your payment…" : "We are confirming this payment"}
            </Text>
            <Text className="text-xs text-text-secondary">Do not pay again.</Text>
          </View>
          {payment.state === "confirming" ? (
            <Spinner size="sm" />
          ) : (
            <Link href={`/bookings/${group.id}/pay` as never} asChild>
              <Button variant="outline" accessibilityRole="link">
                Payment details
              </Button>
            </Link>
          )}
        </View>
      </ActionBar>
    );
  }

  return (
    <ActionBar
      label="Amount to pay"
      amount={toPay === null ? "…" : <Money value={{ amount_paise: toPay, currency: "INR" }} />}
      notice={
        payment.payError !== null ? (
          <Text className="text-xs text-critical" accessibilityRole="alert">
            {payment.payError}
          </Text>
        ) : payment.state === "not-charged" ? (
          <Text className="text-xs text-text-secondary">
            That payment did not go through. If money left your account, it will be returned to you.
          </Text>
        ) : null
      }
    >
      <Button
        size="lg"
        block
        disabled={payment.isPaying || !payment.box.ready}
        loading={payment.isPaying}
        loadingLabel="Opening the payment"
        onPress={payment.handlePay}
      >
        {toPay === 0 ? "Confirm" : payment.state === "not-charged" ? "Try again" : "Pay now"}
      </Button>
    </ActionBar>
  );
}

/** The one payment for a payable booking, so the card's coins/wallet choice and the bar agree. */
function WithPayment({
  group,
  children,
}: {
  group: BookingGroup;
  children: (payment: BookingPayment) => ReactNode;
}) {
  const payment = useBookingPayment(group);
  return (
    <>
      {children(payment)}
      {payment.profileDialog}
    </>
  );
}

function BookingReference({ id }: { id: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Copy booking reference"
      onPress={() => {
        void Clipboard.setStringAsync(id).then(() => setCopied(true));
      }}
      className="min-h-11 items-center justify-center"
    >
      <Text className="text-xs text-text-muted">
        Booking ref #{id.slice(0, 8).toUpperCase()} · {copied ? "Copied" : "Tap to copy"}
      </Text>
    </Pressable>
  );
}

/**
 * Confirms a cancel and asks why. A reason is required and none is pre-selected, so what is kept
 * with the booking is what the customer chose; the note is optional.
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
      <View className="gap-4">
        <View accessibilityRole="radiogroup" accessibilityLabel="Why are you cancelling?" className="gap-1.5">
          <Text className="mb-1 text-sm font-semibold text-text">Why are you cancelling?</Text>
          {CANCEL_REASONS.map((option) => {
            const selected = reason === option.code;
            return (
              <Pressable
                key={option.code}
                accessibilityRole="radio"
                accessibilityState={{ selected, disabled: isCancelling }}
                disabled={isCancelling}
                onPress={() => setReason(option.code)}
                className={
                  selected
                    ? "min-h-11 flex-row items-center gap-3 rounded-xl border-2 border-action bg-action-surface px-3 py-2"
                    : "min-h-11 flex-row items-center gap-3 rounded-xl border border-line bg-surface px-3 py-2"
                }
              >
                <View
                  className={
                    selected
                      ? "size-4 items-center justify-center rounded-full border-2 border-action"
                      : "size-4 rounded-full border border-line-strong"
                  }
                >
                  {selected ? <View className="size-2 rounded-full bg-action" /> : null}
                </View>
                <Text className="flex-1 text-sm text-text">{option.label}</Text>
              </Pressable>
            );
          })}
        </View>
        <View>
          <Text className="mb-1 text-sm font-semibold text-text">Anything else? (optional)</Text>
          <Textarea
            rows={2}
            maxLength={CANCEL_FEEDBACK_MAX}
            editable={!isCancelling}
            placeholder="Tell us what went wrong"
            value={feedback}
            onChangeText={setFeedback}
          />
        </View>
        {errorMessage !== null ? (
          <Text className="text-sm text-critical" accessibilityRole="alert">
            {errorMessage}
          </Text>
        ) : null}
        <View className="flex-row flex-wrap gap-3">
          <Button
            variant="danger"
            disabled={reason === null}
            onPress={() => {
              if (reason !== null) onConfirm(reason, feedback);
            }}
            loading={isCancelling}
            loadingLabel="Cancelling"
          >
            Cancel booking
          </Button>
          <Button variant="outline" onPress={onClose} disabled={isCancelling}>
            Keep it
          </Button>
        </View>
        {reason === null ? <Text className="text-xs text-text-muted">Choose a reason to continue.</Text> : null}
      </View>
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

/**
 * One booking, in every state it can be in: a one-line next step, a status card, each visit,
 * the payment, and the way out. The server's poll keeps it current; pull
 * to refresh asks now.
 */
export function GroupDetail({ groupId }: { groupId: string }) {
  const groupQuery = useBookingGroup(groupId);
  const cancelGroup = useCancelBookingGroup();
  const [isCancelOpen, setIsCancelOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  // One dialog at a time (iOS shows only one Modal): the ratings wait while a celebration shows,
  // and the coins wait for "Booking confirmed". `coinsShowing` starts held: the rating waits until
  // the finished visits' coins have been checked, so "V Coins earned" always comes first.
  const [paidShowing, setPaidShowing] = useState(false);
  const [coinsShowing, setCoinsShowing] = useState(true);
  const group = groupQuery.data;

  // A booking waiting for payment is not polled (only the customer can move it), so when its
  // hold ends the screen re-reads it itself until the server has moved it on, and stops offering
  // Pay meanwhile: paying an ended hold is refused.
  const payDeadline =
    group !== undefined && bookingPhase(group).kind === "pay" && canPay(group) ? holdDeadline(group) : null;
  const holdCountdown = useServerCountdown(payDeadline, 1000);
  const holdEnded = holdCountdown?.isExpired === true;
  const { refetch } = groupQuery;
  const refunds = useBookingRefunds(group);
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
      <Screen header={<Header title="Your booking" />}>
        <View className="gap-3 px-4 pt-4">
          <Skeleton className="h-40 w-full" />
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-36 w-full" />
        </View>
      </Screen>
    );
  }

  if (groupQuery.isError || !group) {
    return (
      <Screen header={<Header title="Your booking" />}>
        <View className="px-4 pt-4">
          <ErrorState
            title="We could not load this booking"
            message={describeError(groupQuery.error, "read").message}
            actionLabel="Try again"
            onAction={() => void groupQuery.refetch()}
          />
        </View>
      </Screen>
    );
  }

  const phase = bookingPhase(group);
  const isPaid = isPaidGroup(group);
  const canCancel = !isTerminal(group) && !isPartnerOnTheWayOrBeyond(group);
  const showPayBar = phase.kind === "pay" && canPay(group) && !holdEnded;

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([groupQuery.refetch(), ...(tracksRefunds(group) ? [refunds.refetch()] : [])]);
    setRefreshing(false);
  };

  const screen = (payment: BookingPayment | null) => (
    <Screen
      scroll
      refreshing={refreshing}
      onRefresh={onRefresh}
      contentClassName="gap-3 px-4 pb-6 pt-4"
      header={<Header title={bookingTitle(group)} subtitle={`Requested ${formatBookingWhen(group.created_at)}`} />}
      footer={payment !== null ? <PayBar group={group} payment={payment} /> : undefined}
    >
        <NextStepBar group={group} />
        <PaidCelebration group={group} onShowingChange={setPaidShowing} />
        <GroupCoinsCelebration group={group} paused={paidShowing} onShowingChange={setCoinsShowing} />

        <StatusHero group={group} phase={phase} />
        <RefundCard group={group} />

        {group.units.map((unit, index) => (
          <VisitCard
            key={unit.id}
            group={group}
            unit={unit}
            index={index}
            isPaid={isPaid}
            groupReadAt={groupQuery.dataUpdatedAt}
          />
        ))}

        <PaymentCard group={group} phase={phase} isPaid={isPaid} payment={payment} />

        <BookingSupport reference={group.id} />

        {cancelGroup.isError && !isCancelOpen ? (
          <Text className="text-sm text-critical" accessibilityRole="alert">
            {describeCancelFailure(cancelGroup.error)}
          </Text>
        ) : null}

        <View className="items-center pt-1">
          {canCancel ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => setIsCancelOpen(true)}
              className="min-h-11 items-center justify-center px-4"
            >
              <Text className="text-sm font-semibold text-danger-text">Cancel booking</Text>
            </Pressable>
          ) : null}
          <BookingReference id={group.id} />
        </View>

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

      {/* Ported from the website's booking page: the rating questions for the next completed visit
          the server still has a question about (one at a time). */}
      {paidShowing || coinsShowing ? null : <CompletedVisitsFeedback units={group.units} isPaid={isPaid} />}
    </Screen>
  );

  return showPayBar ? <WithPayment group={group}>{screen}</WithPayment> : screen(null);
}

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
