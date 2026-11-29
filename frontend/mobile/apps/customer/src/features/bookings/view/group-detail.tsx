// Ported from frontend/apps/customer/features/bookings/view/group-detail.tsx, redesigned for the
// phone (owner decision 2026-11-29): one screen for every state of a booking.
import { describeError, useServerCountdown } from "@vsolve/query/native";
import { Button, Dialog, ErrorState, Sheet, Skeleton, Spinner, Text, Textarea } from "@vsolve/mobile-ui";
import * as Clipboard from "expo-clipboard";
import { Link, useRouter } from "expo-router";
import { CalendarClock, ChevronLeft, ChevronRight, Clock, UserCheck } from "lucide-react-native";
import { useEffect, useState, type ReactNode } from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CancellationLadder } from "@/features/booking/view/cancellation-ladder";
import { formatServiceDuration } from "@/features/checkout/view/duration";
import { useBookingPayment, type BookingPayment } from "@/features/payment/use-booking-payment";
import { CheckoutLoyaltyOptions } from "@/features/payment/view/checkout-loyalty-options";
import { Money } from "@/features/payment/view/money";
import { BookingSupport } from "@/features/support/view/booking-support";
import { bookingVisitHref } from "@/lib/routes";

import {
  bookingPhase,
  bookingTitle,
  canPay,
  holdDeadline,
  isPaidGroup,
  trackerStep,
  type BookingPhase,
} from "../model/booking-phase";
import { CANCEL_FEEDBACK_MAX, CANCEL_REASONS } from "../model/cancel-reasons";
import {
  type CancelReason,
  isCancellationRefused,
  isGroupVersionConflict,
  isPartnerOnTheWayOrBeyond,
  isTerminal,
  useBookingGroup,
  useCancelBookingGroup,
  type BookingGroup,
  type FulfilmentUnit,
} from "../queries";
import { ProgressTracker, StatusHero } from "./booking-hero";
import {
  cleanServiceLabel,
  formatBookingDate,
  formatBookingTime,
  formatBookingWhen,
  linePresentationLabel,
  serviceLinesOf,
} from "./booking-format";
import { UnitStatusBadge } from "./group-status";
import { ProfessionalCard } from "./professional-card";
import { VisitProgress } from "./visit-progress";
import { VisitStartCode } from "./visit-start-code";

const ICON_INK = "#756C5E";
/** After a payment hold ends: how often, and for how long, the booking is re-read. */
const HOLD_ENDED_POLL_MS = 3_000;
const HOLD_ENDED_POLL_FOR_MS = 60_000;
const LIVE_VISIT_STATUSES: readonly string[] = ["EN_ROUTE", "ARRIVED", "IN_PROGRESS"];

function Header({ title, subtitle }: { title: string; subtitle?: string }) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  return (
    <View
      style={{ paddingTop: Math.max(insets.top, 24) + 6 }}
      className="flex-row items-center gap-3 border-b border-line/70 bg-canvas px-4 pb-3"
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Back to bookings"
        onPress={() => router.push("/activity" as never)}
        className="size-10 items-center justify-center rounded-full border border-line bg-surface shadow-xs active:bg-surface-sunken"
      >
        <ChevronLeft size={20} color="#0B1B3D" />
      </Pressable>
      <View className="min-w-0 flex-1">
        <Text className="text-lg font-bold text-navy-950" numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text className="text-xs text-text-secondary" numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
    </View>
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

function arrivalWindow(unit: FulfilmentUnit): string {
  const end = new Date(Date.parse(unit.starts_at) + unit.arrival_window_minutes * 60_000).toISOString();
  return `${formatBookingTime(unit.starts_at)} – ${formatBookingTime(end)}`;
}

/** Who is coming: the real professional once paid, a reserved place before, nothing while searching. */
function ProfessionalRow({ unit, isPaid }: { unit: FulfilmentUnit; isPaid: boolean }) {
  if (unit.professional && isPaid) {
    return (
      <View className="mt-3 border-t border-line/70 pt-3">
        <Text className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-text-muted">Your professional</Text>
        <ProfessionalCard professional={unit.professional} embedded />
      </View>
    );
  }
  if (unit.professional || unit.status === "HELD" || unit.status === "PAYMENT_PENDING") {
    return (
      <View className="mt-3 flex-row items-start gap-2.5 border-t border-line/70 pt-3">
        <UserCheck size={18} color="#047857" />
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
}: {
  group: BookingGroup;
  unit: FulfilmentUnit;
  index: number;
  isPaid: boolean;
}) {
  const total = group.units.length;
  const services = serviceLinesOf(unit);
  const isLive = unit.booking_status !== null && LIVE_VISIT_STATUSES.includes(unit.booking_status);

  return (
    <View className="rounded-2xl border border-line bg-surface p-4 shadow-xs">
      {total > 1 ? (
        <View className="mb-2 flex-row items-center justify-between gap-2">
          <Text className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
            Visit {index + 1} of {total}
          </Text>
          <UnitStatusBadge unit={unit} />
        </View>
      ) : null}

      {services.map((line) => (
        <Text key={line.id} className="text-base font-semibold text-text">
          {cleanServiceLabel(line.label, line.quantity)}
          {line.quantity > 1 ? <Text className="font-normal text-text-secondary"> × {line.quantity}</Text> : null}
        </Text>
      ))}

      <View className="mt-2 gap-1.5">
        <InfoRow icon={<CalendarClock size={16} color={ICON_INK} />}>
          {formatBookingDate(unit.starts_at)} · arrives {arrivalWindow(unit)}
        </InfoRow>
        <InfoRow icon={<Clock size={16} color={ICON_INK} />}>
          About {formatServiceDuration(unit.estimated_duration_minutes)} of work
        </InfoRow>
      </View>

      <ProfessionalRow unit={unit} isPaid={isPaid} />

      {unit.status === "RECOVERY_REQUIRED" ? (
        <Text className="mt-3 rounded-xl bg-surface-sunken p-3 text-sm leading-6 text-text-secondary">
          Your professional had to step back. We are assigning someone else now — if we cannot, this visit is
          cancelled and refunded in full automatically.
        </Text>
      ) : null}

      {isLive && unit.booking_status ? (
        <View className="mt-3">
          <VisitProgress status={unit.booking_status} />
        </View>
      ) : null}
      {unit.booking_id && unit.booking_status ? (
        <View className="mt-3">
          <VisitStartCode bookingId={unit.booking_id} status={unit.booking_status} />
        </View>
      ) : null}

      {unit.booking_id ? (
        <Link href={bookingVisitHref(group.id, unit.booking_id) as never} asChild>
          <Pressable
            accessibilityRole="link"
            className="mt-3 min-h-11 flex-row items-center justify-between border-t border-line/70 pt-3"
          >
            <Text className="text-sm font-semibold text-text-link">Track this visit</Text>
            <ChevronRight size={18} color="#0B1B3D" />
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
        <ChevronRight size={18} color="#0B1B3D" />
      </Pressable>
      <Sheet open={open} onOpenChange={setOpen} title="If you cancel">
        <CancellationLadder />
      </Sheet>
    </>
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
  const currency = group.units[0]?.total.currency ?? "INR";
  // The sum of the visit totals the server sent, as the paid booking card always showed it.
  const totalPaise = group.units.reduce((sum, unit) => sum + unit.total.amount_paise, 0);

  const note = isPaid
    ? null
    : phase.kind === "pay"
      ? canPay(group)
        ? "Not charged yet. Pay to confirm your booking."
        : "Not charged yet."
      : phase.kind === "searching"
        ? "Not charged yet — you pay once a professional is found."
        : null;

  return (
    <View className="rounded-2xl border border-line bg-surface p-4 shadow-xs">
      <View className="flex-row items-center justify-between gap-2">
        <Text className="text-base font-bold text-text">Payment</Text>
        {isPaid ? (
          <View className="rounded-full bg-emerald-50 px-2.5 py-0.5">
            <Text className="text-xs font-bold text-emerald-700">Paid</Text>
          </View>
        ) : null}
      </View>

      {group.units.map((unit, index) => (
        <View key={unit.id} className={index === 0 ? "mt-3 gap-2" : "mt-3 gap-2 border-t border-line/70 pt-3"}>
          {isMultiVisit ? <Text className="text-xs font-semibold text-text-muted">Visit {index + 1}</Text> : null}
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
      ))}

      <View className="mt-3 flex-row items-baseline justify-between border-t border-line pt-3">
        <Text className="text-base font-bold text-text">Total</Text>
        <Money value={{ amount_paise: totalPaise, currency }} className="text-lg font-extrabold tabular-nums text-text" />
      </View>

      {note ? (
        <View className="mt-3 rounded-xl bg-surface-sunken px-3 py-2.5">
          <Text className="text-xs leading-relaxed text-text-secondary">{note}</Text>
        </View>
      ) : null}

      {payment !== null ? (
        <>
          <CheckoutLoyaltyOptions loyalty={payment.loyalty} />
          <CancellationFeesLink />
        </>
      ) : null}

      {group.order_id !== null ? (
        <Link href={`/bookings/${group.id}/receipt` as never} asChild>
          <Pressable accessibilityRole="link" className="mt-3 min-h-11 flex-row items-center justify-between">
            <Text className="text-sm font-semibold text-text-link">View receipt</Text>
            <ChevronRight size={18} color="#0B1B3D" />
          </Pressable>
        </Link>
      ) : null}
    </View>
  );
}

/**
 * Pay, pinned to the bottom. "Pay now" opens Razorpay straight away (no separate payment page);
 * after it closes the bar says what happened, and never offers Pay while a payment is being
 * confirmed, so nobody pays twice.
 */
function PayBar({ group, payment }: { group: BookingGroup; payment: BookingPayment }) {
  const insets = useSafeAreaInsets();
  const currency = group.units[0]?.total.currency ?? "INR";
  const totalPaise = group.units.reduce((sum, unit) => sum + unit.total.amount_paise, 0);
  const frame = "absolute bottom-0 left-0 right-0 border-t border-line bg-surface px-4 pt-3 shadow-raised";

  if (payment.state === "confirming" || payment.state === "check") {
    return (
      <View style={{ paddingBottom: Math.max(insets.bottom, 12) }} className={frame}>
        <View className="flex-row items-center justify-between gap-4">
          <View className="min-w-0 flex-1">
            <Text className="text-sm font-bold text-navy-950">
              {payment.state === "confirming" ? "Confirming your payment…" : "We are confirming this payment"}
            </Text>
            <Text className="text-xs text-text-secondary">Do not pay again.</Text>
          </View>
          {payment.state === "confirming" ? (
            <Spinner size="sm" />
          ) : (
            <Link href={`/bookings/${group.id}/pay` as never} asChild>
              <Pressable
                accessibilityRole="link"
                className="min-h-11 shrink-0 items-center justify-center rounded-xl border border-line-strong bg-white px-5 active:bg-[#F2EFE9]"
              >
                <Text className="text-sm font-bold text-[#0B1B3D]">Payment details</Text>
              </Pressable>
            </Link>
          )}
        </View>
      </View>
    );
  }

  return (
    <View style={{ paddingBottom: Math.max(insets.bottom, 12) }} className={frame}>
      {payment.payError !== null ? (
        <Text className="mb-2 text-xs text-critical" accessibilityRole="alert">
          {payment.payError}
        </Text>
      ) : payment.state === "not-charged" ? (
        <Text className="mb-2 text-xs text-text-secondary">
          That payment did not go through and you have not been charged.
        </Text>
      ) : null}
      <View className="flex-row items-center justify-between gap-4">
        <View className="min-w-0 flex-1">
          <Text className="text-xs font-medium text-text-secondary">Amount to pay</Text>
          <Money value={{ amount_paise: totalPaise, currency }} className="text-2xl font-extrabold tabular-nums text-navy-950" />
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: payment.isPaying, busy: payment.isPaying }}
          disabled={payment.isPaying}
          onPress={payment.handlePay}
          className={
            payment.isPaying
              ? "min-h-12 shrink-0 flex-row items-center justify-center gap-2 rounded-xl bg-[#C2410C] px-6"
              : "min-h-12 shrink-0 flex-row items-center justify-center gap-2 rounded-xl bg-[#EA580C] px-7 active:bg-[#C2410C]"
          }
        >
          {payment.isPaying ? <Spinner size="sm" /> : null}
          <Text className="text-base font-bold text-white">
            {payment.isPaying ? "Opening…" : payment.state === "not-charged" ? "Try again" : "Pay now"}
          </Text>
        </Pressable>
      </View>
    </View>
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
      description={`${count === 1 ? "The visit" : `All ${count} visits`} will be cancelled. Nothing has been charged, so there is nothing to refund.`}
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
                    ? "min-h-11 flex-row items-center gap-3 rounded-xl border-2 border-[#EA580C] bg-[#FFF8F3] px-3 py-2"
                    : "min-h-11 flex-row items-center gap-3 rounded-xl border border-line bg-surface px-3 py-2"
                }
              >
                <View
                  className={
                    selected
                      ? "size-4 items-center justify-center rounded-full border-2 border-[#EA580C]"
                      : "size-4 rounded-full border border-line-strong"
                  }
                >
                  {selected ? <View className="size-2 rounded-full bg-[#EA580C]" /> : null}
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
 * One booking, in every state it can be in: a status card with the one next step, a progress
 * tracker, each visit, the payment, and the way out. The server's poll keeps it current; pull
 * to refresh asks now.
 */
export function GroupDetail({ groupId }: { groupId: string }) {
  const insets = useSafeAreaInsets();
  const groupQuery = useBookingGroup(groupId);
  const cancelGroup = useCancelBookingGroup();
  const [isCancelOpen, setIsCancelOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const group = groupQuery.data;

  // A booking waiting for payment is not polled (only the customer can move it), so when its
  // hold ends the screen re-reads it itself until the server has moved it on, and stops offering
  // Pay meanwhile: paying an ended hold is refused.
  const payDeadline =
    group !== undefined && bookingPhase(group).kind === "pay" && canPay(group) ? holdDeadline(group) : null;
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
      <View className="flex-1 bg-canvas">
        <Header title="Your booking" />
        <View className="gap-3 px-4 pt-4">
          <Skeleton className="h-40 w-full" />
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-36 w-full" />
        </View>
      </View>
    );
  }

  if (groupQuery.isError || !group) {
    return (
      <View className="flex-1 bg-canvas">
        <Header title="Your booking" />
        <View className="px-4 pt-4">
          <ErrorState
            title="We could not load this booking"
            message={describeError(groupQuery.error, "read").message}
            actionLabel="Try again"
            onAction={() => void groupQuery.refetch()}
          />
        </View>
      </View>
    );
  }

  const phase = bookingPhase(group);
  const step = trackerStep(phase);
  const isPaid = isPaidGroup(group);
  const canCancel = !isTerminal(group) && !isPartnerOnTheWayOrBeyond(group);
  const showPayBar = phase.kind === "pay" && canPay(group) && !holdEnded;

  const onRefresh = async () => {
    setRefreshing(true);
    await groupQuery.refetch();
    setRefreshing(false);
  };

  const screen = (payment: BookingPayment | null) => (
    <View className="flex-1 bg-canvas">
      <Header title={bookingTitle(group)} subtitle={`Requested ${formatBookingWhen(group.created_at)}`} />
      <ScrollView
        className="flex-1"
        contentContainerClassName="gap-3 px-4 pt-4"
        contentContainerStyle={{ paddingBottom: (payment !== null ? 140 : 24) + Math.max(insets.bottom, 12) }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={["#EA580C"]} tintColor="#EA580C" />
        }
      >
        <StatusHero group={group} phase={phase} />

        {step !== null ? (
          <View className="rounded-2xl border border-line bg-surface px-2 py-3">
            <ProgressTracker step={step} />
          </View>
        ) : null}

        {group.units.map((unit, index) => (
          <VisitCard key={unit.id} group={group} unit={unit} index={index} isPaid={isPaid} />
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
      </ScrollView>

      {payment !== null ? <PayBar group={group} payment={payment} /> : null}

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
    </View>
  );

  return showPayBar ? <WithPayment group={group}>{screen}</WithPayment> : screen(null);
}
