// Ported from frontend/apps/customer/features/crew/view/crew-dispatch-panel.tsx (its phone layout)
import { useCompleteOrOpenCheckout } from "@vsolve/mobile-core";
import { Badge, Button, ConfirmAction, Disclosure, Skeleton, Text, buttonStyles, formatMoney } from "@vsolve/mobile-ui";
import {
  coinsLabel,
  feeRefundView,
  type PaymentSummary,
  bookingFeePhase,
  bookingPhase,
  canCancelBooking,
  canCheckOutBookingFee,
  isBookingFeeNotChargeable,
  useServerCountdown,
  type BookingFeePhase,
  type RateCardBookingPhase,
} from "@vsolve/query/native";
import { Link, useRouter } from "expo-router";
import { useState, type ReactNode } from "react";
import { Pressable, View } from "react-native";

import { AccessRefusal } from "@/features/access/view/access-refusal";
import { recordLegalAcceptance } from "@/features/legal/acceptance";
import { AcceptanceNotice } from "@/features/legal/acceptance-notice";
import { TalkToUs } from "@/features/support/view/talk-to-us";
import { engagementHref, engagementListHref } from "@/lib/routes";

import {
  confirmedCrewName,
  toBookingView,
  toCascadeView,
  toFeeMoneyView,
  toRateTermsView,
  type BookingView,
  type CascadeView,
  type FeeMoneyView,
  type RateTermsView,
} from "../adapters";
import {
  useCancelBooking,
  useCancelUnmatchedRequest,
  useRateCardState,
  useRetryCrewSearch,
  useStartBookingFeeCheckout,
} from "../queries";
import { heldOfferMoment } from "../model/held-offer";
import { CascadeStrip } from "./cascade-strip";
import { HeldOfferPanel } from "./held-offer";
import { MatchingScreen } from "./matching-screen";
import { NoCrewScreen } from "./no-crew-screen";
import { OfferHeldScreen } from "./offer-held-screen";
import { RateTermsLink } from "./rate-terms-sheet";
import { useCrewBookingTerms } from "./use-crew-booking-terms";
import { feeAmountChangedNotice, useFeePayBox } from "./use-fee-pay-box";

/**
 * The A3 instant booking on `/requests/[id]`: the cascade holding state, the held offer (the
 * only moment the booking fee is payable), the confirmed booking, and the money, truthfully.
 *
 * On a phone, waiting for a crew, a crew found (pay to confirm) and running out of crews are
 * whole screens rather than panels — single-purpose moments with one control. The request page
 * hands the screen over for those three (`presentation="screen"`); every other phase is a panel.
 */
export interface CrewDispatchPanelProps {
  requirementId: string;
  supportAction?: ReactNode;
  /** The request's own facts, for the waiting summary. */
  requestFacts?: { addressLine: string | null; startsOn: string | null };
  /** The service being booked. Titles the phone screens' own header. */
  serviceName?: string;
  presentation?: "screen" | "panel";
}

/** Whether a phase is one the phone draws as a whole screen. */
export function isFullScreenCrewPhase(phase: RateCardBookingPhase | null): boolean {
  return phase === "matching" || phase === "offer_held" || phase === "exhausted";
}

export function CrewDispatchPanel({
  requirementId,
  supportAction,
  requestFacts,
  serviceName = "Your request",
  presentation = "panel",
}: CrewDispatchPanelProps) {
  const router = useRouter();
  const rateQuery = useRateCardState(requirementId);
  const cancel = useCancelBooking();
  const retrySearch = useRetryCrewSearch();
  const cancelUnmatched = useCancelUnmatchedRequest();
  const feeCheckout = useStartBookingFeeCheckout();
  const completeOrOpenCheckout = useCompleteOrOpenCheckout();
  const termsDocuments = useCrewBookingTerms(requirementId);

  const [confirming, setConfirming] = useState<"cancel" | null>(null);
  const [handoffError, setHandoffError] = useState<unknown>(null);
  const [isHandingOff, setIsHandingOff] = useState(false);
  const state = rateQuery.data ?? null;
  // With the other hooks, above the early returns: whether the held offer's clock has run out.
  const holdCountdown = useServerCountdown(state?.booking?.hold_expires_at ?? null);
  const feeBox = useFeePayBox(
    requirementId,
    state !== null &&
      bookingPhase(state) === "offer_held" &&
      !(holdCountdown !== null && holdCountdown.isExpired),
  );

  if (rateQuery.isPending) {
    return (
      <View accessibilityLabel="Loading your crew booking">
        <Skeleton className="h-32 w-full" />
      </View>
    );
  }

  if (rateQuery.isError || state === null) {
    return (
      <AccessRefusal
        error={rateQuery.error ?? new Error("No crew booking")}
        attempting="see your crew booking"
        onRetry={() => void rateQuery.refetch()}
        supportAction={supportAction}
        inline={false}
      />
    );
  }

  const phase: RateCardBookingPhase = bookingPhase(state);
  const feePhase: BookingFeePhase = bookingFeePhase(state);
  const booking = state.booking === null ? null : toBookingView(state.booking);
  const fee = state.booking_fee === null ? null : toFeeMoneyView(state.booking_fee);
  const crewName = confirmedCrewName(state);
  const feeAttemptId = state.booking_fee?.payment_attempt_id ?? null;
  const canResumePendingFee = feeAttemptId !== null;

  const feePaymentPending = feeCheckout.isPending || isHandingOff;
  const moment = heldOfferMoment({
    feePhase,
    canCheckOut: canCheckOutBookingFee(state),
    holdExpired: holdCountdown !== null && holdCountdown.isExpired,
  });

  /**
   * Opens the checkout and stays on this screen whatever happens, then re-reads the server: a
   * charge in flight shows "Continue payment", a failure offers a retry, a lapsed hold says so.
   * It used to send the Customer to the booking-fee route, which once the hold had lapsed drew
   * the held offer above "nobody is holding this job".
   */
  const handOffFee = async (paymentAttemptId: string) => {
    setHandoffError(null);
    setIsHandingOff(true);
    try {
      await completeOrOpenCheckout(paymentAttemptId);
    } catch (error) {
      setHandoffError(error);
    } finally {
      setIsHandingOff(false);
      void rateQuery.refetch();
    }
  };

  const startFeePayment = () => {
    if (state.booking === null || feeBox.funding === null) return;
    feeCheckout.mutate(
      {
        requirementId,
        bookingId: state.booking.id,
        isRetryAfterFailure: feePhase === "failed",
        funding: feeBox.funding,
      },
      {
        onSuccess: (checkout) => {
          // Paying under the terms notice is the acceptance; record exactly what it named.
          recordLegalAcceptance(
            termsDocuments.map((document) => document.slug),
            "booking",
          );
          void handOffFee(String(checkout.payment_attempt_id));
        },
        // A refusal usually means the hold moved on under the button; the re-read shows where to.
        onError: () => {
          void rateQuery.refetch();
          void feeBox.refresh();
        },
      },
    );
  };

  // No instant booking was ever made on this request: the quote surface owns the screen.
  if (phase === "unbooked" || booking === null) return null;

  const cancelConfirm = (
    <CancelBookingConfirm
      open={confirming === "cancel"}
      onOpenChange={(open) => setConfirming(open ? "cancel" : null)}
      feeLabel={booking.bookingFeeLabel}
      onConfirm={() => {
        cancel.mutate({ requirementId });
        setConfirming(null);
      }}
      isPending={cancel.isPending}
    />
  );

  if (presentation === "screen" && phase === "matching") {
    return (
      <>
        <MatchingScreen
          serviceName={serviceName}
          cascade={toCascadeView(state.cascade ?? null)}
          terms={toRateTermsView(booking)}
          crewLine={crewLineOf(booking, requestFacts?.startsOn ?? null)}
          onBack={() => router.push("/requests" as never)}
          onCancel={canCancelBooking(state) ? () => setConfirming("cancel") : undefined}
          isCancelling={cancel.isPending}
          notice={<AccessRefusal error={cancel.error} attempting="cancel this request" />}
        />
        {cancelConfirm}
      </>
    );
  }

  if (presentation === "screen" && phase === "offer_held") {
    return (
      <>
        <OfferHeldScreen
          title={serviceName}
          booking={booking}
          crewName={crewName}
          crewLine={crewLineOf(booking, requestFacts?.startsOn ?? null)}
          terms={toRateTermsView(booking)}
          moment={moment}
          canResumePendingFee={canResumePendingFee}
          isPaymentPending={feePaymentPending}
          onPay={startFeePayment}
          onResumePending={() => {
            if (feeAttemptId !== null) void handOffFee(feeAttemptId);
          }}
          onBack={() => router.push("/requests" as never)}
          onCancel={canCancelBooking(state) ? () => setConfirming("cancel") : undefined}
          isCancelling={cancel.isPending}
          termsNotice={<AcceptanceNotice action="paying" documents={termsDocuments} />}
          payBox={feeBox.payBox}
          payText={feeBox.label(moment, booking.bookingFeeLabel)}
          payDisabled={feeBox.funding === null}
          notice={
            <PaymentRefusal error={feeCheckout.error ?? handoffError ?? cancel.error} supportAction={supportAction} />
          }
        />
        {cancelConfirm}
      </>
    );
  }

  if (presentation === "screen" && phase === "exhausted") {
    return (
      <NoCrewScreen
        serviceName={serviceName}
        onBack={() => router.push("/requests" as never)}
        onSearchWider={() => retrySearch.mutate({ requirementId })}
        talkToUsMessage={noCrewSupportMessage(serviceName, requirementId)}
        onCancel={() => cancelUnmatched.mutate({ requirementId })}
        isPending={retrySearch.isPending || cancelUnmatched.isPending}
        notice={
          <AccessRefusal
            error={retrySearch.error ?? cancelUnmatched.error}
            attempting="keep looking for a crew"
            supportAction={supportAction}
          />
        }
      />
    );
  }

  return (
    <View className={phase === "cancelled" ? "gap-2" : "gap-4"}>
      {phase === "matching" ? (
        <View className="gap-4">
          <CascadeHolding
            booking={booking}
            cascade={toCascadeView(state.cascade ?? null)}
            terms={toRateTermsView(booking)}
          />
          <WaitingRail
            booking={booking}
            requestFacts={requestFacts}
            onCancel={canCancelBooking(state) ? () => setConfirming("cancel") : null}
            isCancelling={cancel.isPending}
          />
        </View>
      ) : null}

      {phase === "offer_held" ? (
        <HeldOfferPanel
          booking={booking}
          crewName={crewName}
          moment={moment}
          canResumePendingFee={canResumePendingFee}
          isPaymentPending={feePaymentPending}
          onPay={startFeePayment}
          onResumePending={() => {
            if (feeAttemptId !== null) void handOffFee(feeAttemptId);
          }}
          termsNotice={<AcceptanceNotice action="paying" documents={termsDocuments} />}
          payBox={feeBox.payBox}
          payText={feeBox.label(moment, booking.bookingFeeLabel)}
          payDisabled={feeBox.funding === null}
        />
      ) : null}

      {phase === "confirmed" ? (
        <CrewConfirmed booking={booking} crewName={crewName} engagementId={state.engagement_id ?? null} />
      ) : null}

      {phase === "exhausted" ? (
        <NobodyAccepted
          isPending={retrySearch.isPending || cancelUnmatched.isPending}
          error={retrySearch.error ?? cancelUnmatched.error}
          onRetry={() => retrySearch.mutate({ requirementId })}
          talkToUsMessage={noCrewSupportMessage(serviceName, requirementId)}
          onCancel={() => cancelUnmatched.mutate({ requirementId })}
          supportAction={supportAction}
        />
      ) : null}

      {phase === "fell_back" ? <FallbackHandoff booking={booking} /> : null}

      {phase === "cancelled" ? (
        <Text className="text-sm text-text-secondary">No crew is coming.</Text>
      ) : null}

      {fee !== null ? <FeeOutcome phase={feePhase} fee={fee} summary={state.payment_summary} /> : null}

      {phase !== "fell_back" ? <RateTermsLink terms={toRateTermsView(booking)} /> : null}

      {canCancelBooking(state) ? (
        <View className="flex-row">
          <Button variant="outline" onPress={() => setConfirming("cancel")} disabled={cancel.isPending}>
            Cancel this booking
          </Button>
        </View>
      ) : null}

      <PaymentRefusal error={feeCheckout.error ?? handoffError ?? cancel.error} supportAction={supportAction} />

      {cancelConfirm}
    </View>
  );
}

/** "Finding your crew", widening honestly — and nothing to press. */
function CascadeHolding({
  booking,
  cascade,
  terms,
}: {
  booking: BookingView;
  cascade: CascadeView | null;
  terms: RateTermsView;
}) {
  return (
    <View className="gap-3" accessibilityLiveRegion="polite">
      <View>
        <Text accessibilityRole="header" className="text-xl font-bold text-text">
          Finding your crew
        </Text>
        <Text className="mt-1 text-sm text-text-secondary">
          {`${booking.headcount} ${booking.headcount === 1 ? "person" : "people"} · ${booking.days} ${
            booking.days === 1 ? "day" : "days"
          }`}
        </Text>
      </View>

      {cascade !== null && cascade.hasOffersOut ? (
        <Text className="text-sm leading-6 text-text">
          {`${cascade.offersOut} ${cascade.offersOut === 1 ? "supervisor" : "supervisors"} nearby ${
            cascade.offersOut === 1 ? "has" : "have"
          } this. First to accept gets it.`}
        </Text>
      ) : null}

      {cascade !== null ? <CascadeStrip cascade={cascade} /> : null}

      <Text className="text-sm font-semibold text-text">₹0 charged so far</Text>
      <Text className="text-sm leading-6 text-text-secondary">
        We’ll message you when someone accepts. You can close this.
      </Text>
      <View>
        <RateTermsLink terms={terms} />
      </View>
    </View>
  );
}

/** The cancel confirmation. Both outcomes are stated: the free window is the server's call. */
function CancelBookingConfirm({
  open,
  onOpenChange,
  feeLabel,
  onConfirm,
  isPending,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  feeLabel: string;
  onConfirm: () => void;
  isPending: boolean;
}) {
  return (
    <ConfirmAction
      open={open}
      onOpenChange={onOpenChange}
      title="Cancel this crew booking"
      consequence={
        <Text className="text-sm leading-6 text-text-secondary">
          No crew will come.{" "}
          <Text className="font-semibold text-text">
            {`Inside the free window the ${feeLabel} fee comes back in full`}
          </Text>
          ; after it, the fee is forfeited. We tell you which as soon as you confirm.
        </Text>
      }
      confirmLabel="Cancel the booking"
      onConfirm={onConfirm}
      pending={isPending}
      destructive
    />
  );
}

/** What the Customer asked for, what it comes to, and the one control. */
function WaitingRail({
  booking,
  requestFacts,
  onCancel,
  isCancelling,
}: {
  booking: BookingView;
  requestFacts?: { addressLine: string | null; startsOn: string | null };
  onCancel: (() => void) | null;
  isCancelling: boolean;
}) {
  const rows = [
    {
      label: "Crew",
      value: `${booking.headcount} ${booking.headcount === 1 ? "person" : "people"} · ${booking.days} ${
        booking.days === 1 ? "day" : "days"
      }`,
    },
    requestFacts?.startsOn ? { label: "From", value: requestFacts.startsOn } : null,
    requestFacts?.addressLine ? { label: "Where", value: requestFacts.addressLine } : null,
  ].filter((row): row is { label: string; value: string } => row !== null);

  return (
    <View className="gap-3">
      <View className="rounded-card border border-line bg-surface p-4">
        <Text className="text-sm font-bold text-text">Your request</Text>
        <View className="mt-2 gap-1">
          {rows.map((row) => (
            <View key={row.label} className="flex-row justify-between gap-3">
              <Text className="text-sm text-text-secondary">{row.label}</Text>
              <Text className="min-w-0 flex-1 text-right text-sm font-medium text-text">{row.value}</Text>
            </View>
          ))}
        </View>
      </View>

      <Text className="text-sm font-semibold text-text">₹0 charged so far</Text>

      {onCancel !== null ? (
        <Button variant="ghost" onPress={onCancel} disabled={isCancelling}>
          Cancel this request
        </Button>
      ) : null}
    </View>
  );
}

/** The fallback handoff: what happened, that it cost nothing, then the quote surface takes over. */
function FallbackHandoff({ booking }: { booking: BookingView }) {
  return (
    <View className="rounded-card border border-warning-line bg-warning-surface p-4">
      <View className="flex-row flex-wrap items-start justify-between gap-2">
        <Text className="min-w-0 flex-1 font-semibold text-text">
          No supervisor took this at our published rate
        </Text>
        <Badge tone="warning">Now collecting quotes</Badge>
      </View>
      <Text className="mt-2 text-sm leading-6 text-text">
        Professionals will now send you their own quotes and you choose one.
      </Text>
      <Text className="mt-2 text-sm font-semibold leading-6 text-text">Nothing has been charged.</Text>
      <View className="mt-2">
        <Disclosure summary="What happened?">
          <Text className="text-sm leading-6 text-text-secondary">
            {`We widened the search ${
              booking.wave > 1 ? `${booking.wave} times` : "as far as we could"
            } and no supervisor took the job at the published rate. Rather than promise a crew we cannot confirm, we moved this request to the quote route. Your request, dates and everything you told us carried across.`}
          </Text>
        </Disclosure>
      </View>
    </View>
  );
}


/** A confirmed booking, said once — and then handed over to the booking itself. */
function CrewConfirmed({
  booking,
  crewName,
  engagementId,
}: {
  booking: BookingView;
  crewName: string | null;
  engagementId: string | null;
}) {
  return (
    <View className="rounded-card border border-success-line bg-success-surface p-4">
      <View className="flex-row flex-wrap items-center justify-between gap-3">
        <Text className="min-w-0 flex-1 text-sm text-text">
          {`✅ Booked · ${crewName ?? "A supervisor"} · ${
            booking.headcount === 1 ? "1 person" : `${booking.headcount} people`
          }`}
        </Text>
        <Link
          href={(engagementId === null ? engagementListHref("lead_only") : engagementHref(engagementId)) as never}
          asChild
        >
          <Pressable accessibilityRole="button" className={buttonStyles({ variant: "outline", size: "sm" })}>
            <Text className="text-sm font-semibold text-text">Open booking</Text>
          </Pressable>
        </Link>
      </View>
    </View>
  );
}

/** What happened to the booking fee, in the server's own figures. */
function FeeOutcome({
  phase,
  fee,
  summary,
}: {
  phase: BookingFeePhase;
  fee: FeeMoneyView;
  summary: PaymentSummary | null;
}) {
  if (phase === "forfeited") {
    return (
      <View className="rounded-card border border-warning-line bg-warning-surface p-4">
        <View className="flex-row flex-wrap items-start justify-between gap-2">
          <Text className="min-w-0 flex-1 font-semibold text-text">
            {summary !== null && summary.customer_paid_paise > 0
              ? `The ${formatMoney(summary.customer_paid_paise)} you paid was not returned`
              : "Your booking fee was not returned"}
          </Text>
          <Badge tone="warning">Forfeited</Badge>
        </View>
        <Text className="mt-2 text-sm leading-6 text-text">
          {`The crew travelled and could not work, so the ${fee.amountLabel} booking fee was split:`}
        </Text>
        <View className="mt-3 overflow-hidden rounded-card border border-warning-line bg-surface">
          {fee.travelCompensationLabel !== null ? (
            <View className="flex-row items-baseline justify-between gap-3 p-3">
              <Text className="min-w-0 flex-1 text-sm text-text-secondary">
                To the supervisor, for the journey his team made
              </Text>
              <Text className="font-medium tabular-nums text-text">{fee.travelCompensationLabel}</Text>
            </View>
          ) : null}
          {fee.platformShareLabel !== null ? (
            <View
              className={`flex-row items-baseline justify-between gap-3 p-3 ${
                fee.travelCompensationLabel !== null ? "border-t border-warning-line" : ""
              }`}
            >
              <Text className="min-w-0 flex-1 text-sm text-text-secondary">Kept by Vsolve</Text>
              <Text className="font-medium tabular-nums text-text">{fee.platformShareLabel}</Text>
            </View>
          ) : null}
        </View>
        <ReceiptLine fee={fee} />
      </View>
    );
  }

  if (phase === "refunded" && summary !== null) {
    const refund = feeRefundView(summary);
    return (
      <View className="rounded-card border border-info-line bg-info-surface p-4">
        <View className="flex-row flex-wrap items-start justify-between gap-2">
          <Text className="min-w-0 flex-1 font-semibold text-text">{refund.title}</Text>
          {refund.badge !== null ? <Badge tone={refund.badge.tone}>{refund.badge.label}</Badge> : null}
        </View>
        <Text className="mt-2 text-sm leading-6 text-text">{refund.message}</Text>
        {refund.rows.map((row) => (
          <View key={row.key} className="mt-1 flex-row items-baseline justify-between gap-3">
            <Text className="min-w-0 flex-1 text-sm text-text">{row.label}</Text>
            <Text className="text-sm font-medium tabular-nums text-text">{formatMoney(row.paise)}</Text>
          </View>
        ))}
        {summary.coins_returned > 0 ? (
          <Text className="mt-1 text-sm text-text">{`${coinsLabel(summary.coins_returned)} returned`}</Text>
        ) : null}
        <ReceiptLine fee={fee} />
      </View>
    );
  }

  if (phase === "earned") {
    return (
      <View className="rounded-card border border-line bg-surface p-4">
        <Text className="font-semibold text-text">Your crew arrived</Text>
        <Text className="mt-1 text-sm leading-6 text-text-secondary">
          {`The ${fee.amountLabel} booking fee is settled; pay the crew each day directly.`}
        </Text>
        <ReceiptLine fee={fee} />
      </View>
    );
  }

  if (phase === "failed") {
    return (
      <View className="rounded-card border border-danger-line bg-danger-surface p-4">
        <Text className="font-semibold text-text">That payment did not go through</Text>
        <Text className="mt-1 text-sm leading-6 text-text-secondary">
          If money left your account, we will complete this or return it. Pay again only if no money left your account.
        </Text>
      </View>
    );
  }

  return null;
}

/** The receipt reference, when one exists. Not called an invoice. */
function ReceiptLine({ fee }: { fee: FeeMoneyView }) {
  if (fee.receiptNumber === null) return null;
  return (
    <Text className="mt-3 text-sm text-text-muted">
      Receipt <Text className="tabular-nums">{fee.receiptNumber}</Text>
    </Text>
  );
}

/**
 * Nobody accepted: keep looking first, talk to us second, cancel last and quiet. "Get quotes
 * instead" was the second until 1 Dec 2026; partners have no crew quote form (owner).
 */
function NobodyAccepted({
  isPending,
  error,
  onRetry,
  talkToUsMessage,
  onCancel,
  supportAction,
}: {
  isPending: boolean;
  error: unknown;
  onRetry: () => void;
  /** What "Talk to us" opens the support chat with: which request this is. */
  talkToUsMessage: string;
  onCancel: () => void;
  supportAction?: ReactNode;
}) {
  const [confirmingCancel, setConfirmingCancel] = useState(false);

  return (
    <View className="rounded-card border border-warning-line bg-warning-surface p-4">
      <View className="items-center gap-1 py-2">
        <Text className="text-2xl">😕</Text>
        <Text className="font-semibold text-text">No one free at this rate</Text>
        <Text className="text-sm text-text-secondary">Nothing charged.</Text>
      </View>

      <View className="mt-3 gap-2">
        <Button block onPress={onRetry} loading={isPending} loadingLabel="Widening the search">
          Search wider (same rate)
        </Button>
        <TalkToUs block message={talkToUsMessage} />
        <Button block variant="ghost" onPress={() => setConfirmingCancel(true)} disabled={isPending}>
          Cancel
        </Button>
      </View>

      <Text className="mt-3 text-center text-sm leading-6 text-text-secondary">
        Our team can help you find a crew. Nothing is charged to ask.
      </Text>

      <View className="mt-3">
        <AccessRefusal error={error} attempting="update your request" supportAction={supportAction} />
      </View>

      <ConfirmAction
        open={confirmingCancel}
        onOpenChange={setConfirmingCancel}
        title="Cancel this request?"
        consequence="Nothing has been charged and nothing will be."
        confirmLabel="Cancel the request"
        cancelLabel="Keep it open"
        onConfirm={() => {
          onCancel();
          setConfirmingCancel(false);
        }}
        pending={isPending}
        destructive
      />
    </View>
  );
}

/**
 * The message "Talk to us" opens the support chat with after nobody accepted. Carries the
 * request's id so the team can find it without asking the Customer to read one out.
 */
function noCrewSupportMessage(serviceName: string, requirementId: string): string {
  return `Hi V Solve Hub, no one was free at the published rate for my request: ${serviceName} (${requirementId}). Can you help?`;
}

/**
 * A refused payment or cancel, said once. A refused fee checkout is not repeated here: it almost
 * always means the hold moved on, and the re-read already shows the offer as ended.
 */
function PaymentRefusal({ error, supportAction }: { error: unknown; supportAction?: ReactNode }) {
  if (isBookingFeeNotChargeable(error)) return null;
  const amountChanged = feeAmountChangedNotice(error);
  if (amountChanged) return amountChanged;
  return <AccessRefusal error={error} attempting="confirm this payment" supportAction={supportAction} />;
}

/** "4 people · 3 days · from Mon" — the waiting screen's one summary line. */
export function crewLineOf(booking: BookingView, startsOn: string | null): string {
  const people = `${booking.headcount} ${booking.headcount === 1 ? "person" : "people"}`;
  const days = `${booking.days} ${booking.days === 1 ? "day" : "days"}`;
  return startsOn === null ? `${people} · ${days}` : `${people} · ${days} · from ${startsOn}`;
}
