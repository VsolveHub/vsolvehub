// Ported from frontend/apps/customer/features/visit/view/visit-panel.tsx
import { getApiClient, useCompleteOrOpenCheckout } from "@vsolve/mobile-core";
import { describeError, isPaymentPreviewChanged, usePaymentBox, type PaymentReference } from "@vsolve/query/native";
import { Badge, Button, Card, ErrorState, Spinner, Text, buttonStyles, formatMoney } from "@vsolve/mobile-ui";
import { useState, type ReactNode } from "react";
import { Linking, Pressable, View } from "react-native";

import { CoinsCelebration } from "@/features/account/view/coins-earned";
import { CoinsRewardRow } from "@/features/account/view/coins-reward-row";
import { useBookingGroup, type FulfilmentUnit } from "@/features/bookings/queries";
import {
  formatBookingDate,
  formatBookingTime,
  serviceLinesOf,
} from "@/features/bookings/view/booking-format";
import { MockProfessionalCard } from "@/features/bookings/view/mock-professional-card";
import { PaidVisitPaymentCard } from "@/features/bookings/view/paid-visit-cards";
import { ProfessionalCard } from "@/features/bookings/view/professional-card";
import { VisitStartCode } from "@/features/bookings/view/visit-start-code";
import { AmountChangedNotice, PayBox } from "@/features/payment/view/pay-box";
import { RefundCard } from "@/features/payment/view/refund-card";
import { CompletionRating } from "@/features/ratings/view/completion-rating";
import {
  isVisitWorkComplete,
  VisitFeedbackForm,
} from "@/features/ratings/view/visit-feedback-form";
import { BookingSupport } from "@/features/support/view/booking-support";

import {
  canRequestStartOtp,
  canRespondToCompletion,
  isChoosingAfterHandBack,
  useApproveAmendment,
  useConfirmCompletion,
  useDeclineAmendment,
  useRequestStartOtp,
  useVisit,
  type ScopeAmendment,
  type Visit,
} from "../queries";
import { CompletionDecision } from "./completion-decision";
import { ThanksForConfirming } from "./thanks-for-confirming";
import { VisitActions } from "./visit-actions";
import { VisitHero } from "./visit-hero";

/** The work and its prices, while the booking behind this visit cannot be read. */
function VisitTasksPaymentCard({ visit }: { visit: Visit }) {
  if (visit.work_tasks.length === 0) return null;

  return (
    <Card className="p-5 shadow-xs">
      <Text className="text-xs font-semibold uppercase tracking-wide text-text-muted">
        Work and prices
      </Text>
      <View className="mt-4 gap-2">
        {visit.work_tasks.map((task) => (
          <View key={task.id} className="flex-row justify-between gap-3">
            <View className="flex-row items-center flex-1 pr-2">
              <Text className="text-sm text-text-secondary">
                {task.label}
                {task.quantity > 1 ? ` × ${task.quantity}` : ""}
              </Text>
              {task.kind === "AMENDMENT" ? (
                <Badge tone="action" className="ml-2">
                  Added
                </Badge>
              ) : null}
            </View>
            <Text className="text-sm tabular-nums text-text font-medium">
              {formatMoney(task.amount_paise)}
            </Text>
          </View>
        ))}
      </View>
    </Card>
  );
}

function StartCodePrompt({ visit }: { visit: Visit }) {
  const requestOtp = useRequestStartOtp();
  const [requested, setRequested] = useState(false);

  return (
    <View className="mt-6 rounded-control bg-surface-sunken p-4 gap-2">
      <Text className="text-sm font-semibold text-text">Your start code</Text>
      <Text className="text-sm leading-6 text-text-secondary">
        {/* The length is the server's (`code_length`), so it is only named once a code exists;
            before that a guessed "4-digit" or "6-digit" was wrong on one side or the other. */}
        {requestOtp.data
          ? `Your ${requestOtp.data.code_length}-digit code is ready. Read it out to your professional so they can start — it is how we confirm the right person is at your door.`
          : "Get your start code and read it out to your professional so they can start — it is how we confirm the right person is at your door."}
      </Text>
      {requestOtp.isError ? (
        <ErrorState
          inline
          className="mt-2"
          title="We could not send the code"
          message="Nothing has changed. Try again in a moment."
        />
      ) : null}
      <View className="mt-2 self-start">
        <Button
          variant={requested ? "outline" : "primary"}
          loading={requestOtp.isPending}
          loadingLabel="Sending"
          onPress={() =>
            requestOtp.mutate(
              { bookingId: visit.id, expectedVersion: visit.version },
              { onSuccess: () => setRequested(true) },
            )
          }
        >
          {requested ? "Send again" : "Send my start code"}
        </Button>
      </View>
    </View>
  );
}

/**
 * A folded card. The kit's Disclosure wraps its children in a Text, which only fits plain text;
 * this follows the receipt's "Booking and order IDs" fold (bookings/view/group-receipt.tsx).
 */
function Fold({ summary, children }: { summary: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <View className="rounded-card border border-line bg-surface px-5 py-2 shadow-xs">
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((current) => !current)}
        className="min-h-11 flex-row items-center gap-1.5"
      >
        <Text className="text-sm text-text-link">{open ? "▾" : "▸"}</Text>
        <Text className="flex-1 text-sm font-semibold text-text-link">{summary}</Text>
      </Pressable>
      {open ? <View className="pb-3 pt-1">{children}</View> : null}
    </View>
  );
}

export function ScopeAmendmentSection({
  amendment,
  bookingId,
  onSettled,
}: {
  amendment: ScopeAmendment;
  bookingId: string;
  /** Read the visit again: the payment may have landed. */
  onSettled: () => void;
}) {
  const approve = useApproveAmendment();
  const decline = useDeclineAmendment();
  const completeOrOpenCheckout = useCompleteOrOpenCheckout();
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState<unknown>(null);
  const busy = approve.isPending || decline.isPending || paying;
  const unpaid = amendment.status === "PROPOSED" || amendment.status === "PAYMENT_PENDING";
  // Also for a change that was approved but not paid: the box then shows what its open payment
  // holds, or prices a new one when the last attempt failed.
  const reference: PaymentReference | null = unpaid
    ? { kind: "SCOPE_AMENDMENT", reference_id: amendment.id }
    : null;
  const box = usePaymentBox(getApiClient(), reference);
  const toPay = box.preview?.to_pay_paise ?? null;

  if (!unpaid) return null;

  async function handleApprove() {
    if (box.funding === null) return;
    setPayError(null);
    try {
      const result = await approve.mutateAsync({
        amendmentId: amendment.id,
        bookingId,
        funding: box.funding,
        needsNewPayment: amendment.status === "PAYMENT_PENDING" && !box.locked,
      });
      setPaying(true);
      await completeOrOpenCheckout(String(result.payment_attempt_id));
    } catch (error) {
      if (!isPaymentPreviewChanged(error)) setPayError(error);
    } finally {
      setPaying(false);
      // Paid, dismissed or refused: the server says where this change stands now.
      void box.refresh();
      onSettled();
    }
  }

  return (
    <View className="mt-6 rounded-control border border-action/40 bg-action-surface/40 p-4 gap-3">
      <View className="flex-row items-center justify-between">
        <Text className="text-sm font-semibold text-text">Extra work requested</Text>
        <Badge tone="warning">
          {amendment.status === "PAYMENT_PENDING" ? "Payment pending" : "Your approval needed"}
        </Badge>
      </View>

      {amendment.reason ? (
        <Text className="text-sm text-text-secondary leading-5">{amendment.reason}</Text>
      ) : null}

      {amendment.lines.length > 0 ? (
        <View className="divide-y divide-line/60 rounded-control border border-line bg-surface p-3 gap-2">
          {amendment.lines.map((line) => (
            <View key={line.id} className="flex-row justify-between items-center py-1">
              <Text className="text-xs text-text">
                {line.label}
                {line.quantity > 1 ? ` × ${line.quantity}` : ""}
              </Text>
              <Text className="text-xs font-semibold text-text">
                {formatMoney(line.amount_paise)}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      <View className="flex-row justify-between items-baseline border-t border-line/60 pt-2">
        <Text className="text-xs font-semibold text-text uppercase">Extra total</Text>
        <Text className="text-base font-bold text-text">
          {formatMoney(amendment.total_paise)}
        </Text>
      </View>

      {reference ? <PayBox box={box} reference={reference} /> : null}

      {isPaymentPreviewChanged(approve.error) ? (
        <AmountChangedNotice />
      ) : payError !== null || decline.isError ? (
        <ErrorState
          inline
          title="We could not finish this"
          message={describeError(payError ?? decline.error, payError !== null ? "financial" : "mutation").message}
        />
      ) : null}

      <View className="flex-row flex-wrap gap-3 mt-1">
        <Button
          loading={approve.isPending || paying}
          loadingLabel={paying ? "Opening checkout" : "Approving"}
          disabled={busy || box.funding === null}
          onPress={() => void handleApprove()}
        >
          {amendment.status === "PAYMENT_PENDING"
            ? toPay === null || toPay === 0
              ? "Finish payment"
              : `Pay ${formatMoney(toPay)}`
            : toPay === null
              ? "Approve and pay"
              : toPay === 0
                ? "Approve and confirm"
                : `Approve and pay ${formatMoney(toPay)}`}
        </Button>
        {amendment.status === "PROPOSED" ? (
          <Button
            variant="outline"
            loading={decline.isPending}
            loadingLabel="Declining"
            disabled={busy}
            onPress={() =>
              decline.mutate({
                amendmentId: amendment.id,
                bookingId,
              })
            }
          >
            Decline
          </Button>
        ) : null}
      </View>
    </View>
  );
}

function ProfessionalBlock({
  unit,
  isPaid,
  partnerDisplayName,
  partnerPhone,
}: {
  unit: FulfilmentUnit | null;
  isPaid: boolean;
  partnerDisplayName: string | null;
  partnerPhone: string | null;
}) {
  return (
    <View className="gap-3">
      {unit !== null && unit.professional && isPaid ? (
        <ProfessionalCard professional={unit.professional} embedded />
      ) : unit !== null && (unit.professional || unit.status === "HELD" || unit.status === "PAYMENT_PENDING") ? (
        <MockProfessionalCard serviceName={unit.lines[0]?.label} />
      ) : partnerDisplayName ? (
        <Text className="text-sm font-semibold text-text">{partnerDisplayName}</Text>
      ) : (
        <Text className="text-sm text-text-secondary">
          Your professional will appear here once they are assigned.
        </Text>
      )}

      {partnerPhone ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Call your professional"
          onPress={() => void Linking.openURL(`tel:${partnerPhone}`)}
          className={buttonStyles({ variant: "outline", className: "w-full sm:w-auto" })}
        >
          <Text className="text-sm font-semibold text-text">Call your professional</Text>
        </Pressable>
      ) : null}
    </View>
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
      <Card className="flex-row items-center gap-2 p-6">
        <Spinner size="sm" />
        <Text className="text-sm text-text-secondary">Loading this visit…</Text>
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
  // One dialog at a time (iOS shows only one Modal): the rating waits for the thanks sheet and
  // the coins celebration.
  const otherDialogOpen = thanksOpen || celebrating;
  const details = (
      <View className={deciding ? undefined : "rounded-card border border-line bg-surface p-5 shadow-xs"}>
        <VisitHero visit={data} />
        {data.status === "COMPLETED" ? <CoinsRewardRow visit={data} className="mt-4" /> : null}

        {unit?.booking_id ? (
          <View className="mt-4">
            <VisitStartCode bookingId={unit.booking_id} status={data.status} />
          </View>
        ) : null}

        {data.status === "RECOVERY_REQUIRED" ? (
          isChoosingAfterHandBack(data) ? null : (
            <Text className="mt-4 rounded-control bg-surface-sunken p-3 text-sm leading-6 text-text-secondary">
              Your professional had to step back. We are assigning someone else now — if we cannot,
              this visit is cancelled and refunded in full automatically.
            </Text>
          )
        ) : (
          <View className="mt-6">
            <Text className="text-xs font-semibold uppercase tracking-wide text-text-muted">
              Professional
            </Text>
            <View className="mt-2">
              {groupQuery.isPending && unit === null && !data.partner_display_name ? (
                <Text className="text-sm text-text-secondary">Loading professional details…</Text>
              ) : (
                <ProfessionalBlock
                  unit={unit}
                  isPaid={isPaid}
                  partnerDisplayName={data.partner_display_name}
                  partnerPhone={data.partner_phone}
                />
              )}
            </View>
          </View>
        )}

        <View className="mt-6 border-t border-line pt-5">
          <Text className="text-xs font-semibold uppercase tracking-wide text-text-muted">
            Schedule
          </Text>
          <View className="mt-3 flex-row flex-wrap gap-x-3 gap-y-3">
            <View className="w-[46%] grow">
              <Text className="text-xs font-semibold uppercase tracking-wide text-text-muted">Date</Text>
              <Text className="mt-0.5 text-sm font-medium text-text">
                {formatBookingDate(startsAt)}
              </Text>
            </View>
            <View className="w-[46%] grow">
              <Text className="text-xs font-semibold uppercase tracking-wide text-text-muted">Time</Text>
              <Text className="mt-0.5 text-sm font-medium text-text">
                {formatBookingTime(startsAt)}
              </Text>
            </View>
            {unit !== null ? (
              <View className="w-[46%] grow">
                <Text className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                  Arrival window
                </Text>
                <Text className="mt-0.5 text-sm font-medium text-text">
                  {unit.arrival_window_minutes} min
                </Text>
              </View>
            ) : null}
            <View className="w-[46%] grow">
              <Text className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                Estimated work
              </Text>
              <Text className="mt-0.5 text-sm font-medium text-text">
                about {unit?.estimated_duration_minutes ?? data.estimated_duration_minutes} min
              </Text>
            </View>
          </View>
        </View>

        {unit !== null && services.length > 0 ? (
          <View className="mt-6 border-t border-line pt-5">
            <Text className="text-xs font-semibold uppercase tracking-wide text-text-muted">
              Service
            </Text>
            <View className="mt-2 gap-1">
              {services.map((line) => (
                <Text key={line.id} className="text-sm text-text">
                  {line.label}
                  {line.quantity > 1 ? (
                    <Text className="text-text-secondary"> × {line.quantity}</Text>
                  ) : null}
                </Text>
              ))}
            </View>
          </View>
        ) : null}

        {data.active_amendment ? (
          <ScopeAmendmentSection
            amendment={data.active_amendment}
            bookingId={data.id}
            onSettled={() => void visit.refetch()}
          />
        ) : null}

        {canRequestStartOtp(data) ? <StartCodePrompt visit={data} /> : null}

        <VisitActions visit={data} />
      </View>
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
            <Card className="p-5 shadow-xs">
              <View className="flex-row items-center gap-2">
                <Spinner size="sm" />
                <Text className="text-sm text-text-secondary">Loading payment summary…</Text>
              </View>
            </Card>
          );

  return (
    <View className="gap-4">
      {deciding ? <CompletionDecision visit={data} confirm={confirm} /> : null}
      {group !== null && unit !== null ? <RefundCard group={group} unitId={unit.id} /> : null}
      {deciding ? <Fold summary="Visit details">{details}</Fold> : details}
      {showPaymentColumn ? (deciding ? <Fold summary="Payment summary">{payment}</Fold> : payment) : null}

      <BookingSupport reference={groupId ?? data.id} />

      {isVisitWorkComplete(data.status) && !otherDialogOpen ? (
        <>
          <VisitFeedbackForm bookingId={data.id} isComplete />
          <CompletionRating subject="booking" id={data.id} isComplete />
        </>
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
    </View>
  );
}

