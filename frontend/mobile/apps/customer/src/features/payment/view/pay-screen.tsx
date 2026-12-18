// Ported from frontend/apps/customer/features/payment/view/payment-workspace.tsx
import type { Schemas } from "@vsolve/api-client";
import { getApiClient, handoffTarget, RazorpayCheckout } from "@vsolve/mobile-core";
import {
  describeError,
  isPaymentPreviewChanged,
  usePaymentBox,
  useServerCountdown,
  type PaymentReference,
} from "@vsolve/query/native";
import { ActionBar, AppHeader, Badge, Button, ErrorState, formatMoney, Screen, Skeleton, Text } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { AppState, View } from "react-native";

import { useProfileCompletionGate } from "@/features/account/view/profile-completion-dialog";
import { markPayStarted } from "@/features/bookings/model/celebrations";
import { useBookingGroup, type BookingGroup } from "@/features/bookings/queries";
import { Money } from "@/features/payment/view/money";
import { canReconcile, paymentPhase, type PaymentAttempt } from "@/features/payment/model/outcome";
import {
  isNoAttemptStarted,
  isProviderUnreachable,
  serverNow,
  useCheckoutPayment,
  usePaymentAttempt,
  useReconcilePayment,
  useStartPayment,
  type PaymentAllocation,
} from "@/features/payment/queries";
import { AmountChangedNotice, PayBox } from "./pay-box";
import { CancellationLadder } from "@/features/booking/view/cancellation-ladder";

const ALLOCATION_KIND_LABEL: Record<Schemas["QuoteLineKindEnum"], string> = {
  SERVICE: "Service",
  MINIMUM_VISIT_ADJUSTMENT: "Minimum visit charge",
  PLATFORM_FEE_ALLOCATION: "Platform fee",
  TAX: "Taxes (CGST + SGST)",
};

function allocationLabel(allocation: PaymentAllocation, group: BookingGroup): string {
  const unit = group.units.find((candidate) => candidate.id === allocation.fulfilment_unit_id);
  const line = unit?.lines.find((candidate) => candidate.id === allocation.fulfilment_line_id);
  const kindName = line === undefined ? null : ALLOCATION_KIND_LABEL[line.kind];
  const name = kindName ?? line?.label ?? `Item ${allocation.position + 1}`;
  if (group.units.length > 1 && unit !== undefined) {
    return `Visit ${unit.position + 1} · ${name}`;
  }
  return name;
}

function AllocationList({ attempt, group }: { attempt: PaymentAttempt; group: BookingGroup }) {
  if (attempt.allocations.length === 0) return null;
  return (
    <View className="mt-4 gap-1">
      {attempt.allocations.map((allocation) => (
        <View key={allocation.id} className="flex-row justify-between gap-3">
          <Text className="text-sm text-text-secondary">{allocationLabel(allocation, group)}</Text>
          <Money value={allocation.amount} className="shrink-0 text-sm tabular-nums text-text-secondary" />
        </View>
      ))}
    </View>
  );
}

function bookingPageHref(groupId: string): string {
  return `/bookings/${groupId}`;
}

function PaymentHeader({ groupId }: { groupId: string }) {
  const router = useRouter();
  return (
    <AppHeader
      title="Payment"
      backLabel="Back to booking"
      onBack={() => {
        if (router.canGoBack()) {
          router.back();
        } else {
          router.replace(`/bookings/${groupId}` as never);
        }
      }}
    />
  );
}

function shouldReturnToBooking(group: BookingGroup | null, attempt: PaymentAttempt | null): boolean {
  if (attempt !== null && paymentPhase(attempt, serverNow()) === "paid") return true;
  return group !== null && group.order_id !== null && group.recovery_action !== "PAYMENT_REQUIRED";
}

function PaymentSkeleton() {
  return (
    <View className="gap-3">
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-24 w-full" />
      <Skeleton className="h-11 w-40" />
    </View>
  );
}

export function PayScreen({ groupId }: { groupId: string }) {
  const router = useRouter();
  const groupQuery = useBookingGroup(groupId);
  const group = groupQuery.data ?? null;
  const checkoutId = group?.checkout_id ?? null;
  const checkoutPayment = useCheckoutPayment(checkoutId);
  const startPayment = useStartPayment();
  const [startedId, setStartedId] = useState<string | null>(null);
  const attemptId = startedId ?? checkoutPayment.data?.id ?? (startPayment.data as any)?.id ?? null;
  const attemptQuery = usePaymentAttempt(attemptId);
  const reconcile = useReconcilePayment();
  const [isHandingOff, setIsHandingOff] = useState(false);
  const [handoffError, setHandoffError] = useState<string | null>(null);
  const profileGate = useProfileCompletionGate("payment");

  const reference: PaymentReference | null =
    checkoutId !== null && group?.recovery_action === "PAYMENT_REQUIRED"
      ? { kind: "CHECKOUT", reference_id: checkoutId }
      : null;
  const box = usePaymentBox(getApiClient(), reference);
  const refreshBox = box.refresh;

  const attempt = attemptQuery.data ?? checkoutPayment.data ?? startPayment.data ?? null;
  const countdown = useServerCountdown(attempt?.expires_at ?? null);
  const returnToBooking = shouldReturnToBooking(group, attempt);
  const handoff = attempt ? handoffTarget(attempt) : null;

  useEffect(() => {
    if (!returnToBooking) return;
    router.replace(bookingPageHref(groupId) as never);
  }, [returnToBooking, groupId, router]);

  const [refreshing, setRefreshing] = useState(false);
  const refreshAttempt = useCallback(() => {
    void attemptQuery.refetch();
    void checkoutPayment.refetch();
    void groupQuery.refetch();
    void refreshBox();
  }, [attemptQuery, checkoutPayment, groupQuery, refreshBox]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await Promise.all([attemptQuery.refetch(), checkoutPayment.refetch(), groupQuery.refetch()]);
    setRefreshing(false);
  }, [attemptQuery, checkoutPayment, groupQuery]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") refreshAttempt();
    });
    return () => subscription.remove();
  }, [refreshAttempt]);

  function handlePay(current: PaymentAttempt) {
    // Lets the booking screen say "Booking confirmed" once this payment lands.
    markPayStarted(groupId);
    const target = handoffTarget(current);
    if (target === null) {
      setHandoffError(
        "This payment cannot be opened in your browser. Please contact support with this page open.",
      );
      return;
    }
    setHandoffError(null);
    setIsHandingOff(true);
  }

  async function handleStartPayment() {
    if (group === null || checkoutId === null || group.checkout_version === null) return;
    if (box.preview === null || box.funding === null) return;
    markPayStarted(groupId);
    setHandoffError(null);
    try {
      const created = await startPayment.mutateAsync({
        checkoutId,
        expectedCheckoutVersion: group.checkout_version,
        groupId: group.id,
        walletAmountPaise: box.preview.wallet.applied_paise,
        coinBurnAmount: box.funding.coin_burn_amount,
        couponCode: box.funding.coupon_code,
        expectedToPayPaise: box.funding.expected_to_pay_paise,
      });
      setStartedId(created.id);
    } catch (error) {
      if (isPaymentPreviewChanged(error)) void refreshBox();
      // The relevant mutation owns the visible error while the screen stays retryable.
    }
  }

  const framed = (body: ReactNode) => (
    <Screen header={<PaymentHeader groupId={groupId} />} contentClassName="px-4 pt-4">
      {body}
    </Screen>
  );

  if (groupQuery.isPending) return framed(<PaymentSkeleton />);

  if (group === null) {
    return framed(
      <ErrorState
        severity="warning"
        title="We could not open this booking"
        message={
          groupQuery.isError ? describeError(groupQuery.error, "read").message : "This booking could not be found."
        }
        actionLabel="Back to my bookings"
        onAction={() => router.replace("/bookings" as never)}
      />,
    );
  }

  if (returnToBooking) return framed(<PaymentSkeleton />);

  if (group.recovery_action !== "PAYMENT_REQUIRED" && group.order_id === null) {
    return framed(
      <ErrorState
        severity="info"
        title="This booking is not waiting for payment"
        message="Nothing is due right now. Your booking page has the current status."
        actionLabel="Back to this booking"
        onAction={() => router.replace(bookingPageHref(groupId) as never)}
      />,
    );
  }

  if (checkoutId === null) {
    return framed(
      <ErrorState
        severity="warning"
        title="We cannot open payment for this booking"
        message="The booking exists but we could not reach its payment. Nothing has been charged. Please contact support with this page open."
      />,
    );
  }

  const noAttemptYet = checkoutPayment.isError && isNoAttemptStarted(checkoutPayment.error);

  if (checkoutPayment.isPending && !noAttemptYet && startPayment.data == null && attempt == null) {
    return framed(<PaymentSkeleton />);
  }

  if (checkoutPayment.isError && !noAttemptYet && attempt == null) {
    return framed(
      <ErrorState
        severity="warning"
        title="We could not check your payment"
        message={describeError(checkoutPayment.error, "read").message}
        actionLabel="Try again"
        onAction={refreshAttempt}
      />,
    );
  }

  if (attempt === null) {
    return (
      <Screen
        scroll
        refreshing={refreshing}
        onRefresh={onRefresh}
        header={<PaymentHeader groupId={groupId} />}
        contentClassName="px-4 pb-6 pt-2"
        footer={
          <ActionBar>
            <Button
              size="lg"
              block
              loading={startPayment.isPending}
              disabled={!box.ready}
              loadingLabel="Opening payment"
              onPress={() => profileGate.run(() => void handleStartPayment())}
            >
              {box.preview?.to_pay_paise === 0 ? "Confirm" : "Continue to payment"}
            </Button>
          </ActionBar>
        }
      >
        <Text className="text-lg font-bold text-text">Pay for your booking</Text>
        <Text className="mt-1 text-sm text-text-secondary">
          Every visit has a professional committed to it. Paying now confirms the booking; until then the professionals are held, not booked.
        </Text>
        {isPaymentPreviewChanged(startPayment.error) ? (
          <View className="mt-4">
            <AmountChangedNotice />
          </View>
        ) : startPayment.isError ? (
          <Text className="mt-4 text-sm text-critical" accessibilityRole="alert">
            {describeError(startPayment.error, "mutation").message}
          </Text>
        ) : null}
        {reference ? <PayBox box={box} reference={reference} /> : null}

      <View className="mt-4">
        <CancellationLadder />
      </View>
        {profileGate.dialog}
      </Screen>
    );
  }

  const phase = paymentPhase(attempt, serverNow());

  const canPayNow = phase === "awaiting-customer" || phase === "awaiting-provider" || phase === "not-charged";

  return (
    <Screen
      scroll
      refreshing={refreshing}
      onRefresh={onRefresh}
      header={<PaymentHeader groupId={groupId} />}
      contentClassName="px-4 pb-6 pt-2"
      footer={
        canPayNow ? (
          <ActionBar>
            <Button
              size="lg"
              block
              loading={isHandingOff}
              loadingLabel="Opening payment"
              onPress={() => profileGate.run(() => handlePay(attempt))}
            >
              {phase === "not-charged" ? "Try payment again" : "Continue to payment"}
            </Button>
          </ActionBar>
        ) : undefined
      }
    >
      <View className="gap-2">
        {countdown !== null && phase !== "paid" ? (
          <Badge tone={countdown.isExpired ? "danger" : "neutral"}>
            {countdown.isExpired ? "Payment window closed" : `Held for ${countdown.display}`}
          </Badge>
        ) : null}
        <View>
          <Text className="text-lg font-bold text-text">
            {phase === "paid" ? "Your booking is paid for" : "Pay for your booking"}
          </Text>
          <Text className="mt-1 text-sm text-text-secondary">
            {group.units.length} {group.units.length === 1 ? "visit" : "visits"}
          </Text>
        </View>
      </View>

      <View className="mt-4 rounded-card border border-line-strong bg-surface p-4">
        <View className="flex-row items-baseline justify-between gap-3">
          <Text className="min-w-0 flex-1 text-base font-semibold text-text">Amount</Text>
          <Money value={attempt.amount} className="shrink-0 text-xl font-bold tabular-nums text-text" />
        </View>
        {(attempt.coin_discount_paise ?? 0) > 0 || (attempt.wallet_reserved_paise ?? 0) > 0 ? (
          <View className="mt-3 border-t border-line pt-3 gap-1">
            {(attempt.coin_discount_paise ?? 0) > 0 ? (
              <View className="flex-row flex-wrap justify-between gap-x-3 gap-y-1">
                <Text className="text-sm text-text-secondary">Paid with V Coins</Text>
                <Text className="text-sm tabular-nums text-success-text">
                  −{formatMoney(attempt.coin_discount_paise!)}
                </Text>
              </View>
            ) : null}
            {(attempt.wallet_reserved_paise ?? 0) > 0 ? (
              <View className="flex-row flex-wrap justify-between gap-x-3 gap-y-1">
                <Text className="text-sm text-text-secondary">From your wallet</Text>
                <Text className="text-sm tabular-nums text-text-secondary">
                  −{formatMoney(attempt.wallet_reserved_paise!)}
                </Text>
              </View>
            ) : null}
            <View className="flex-row flex-wrap justify-between gap-x-3 gap-y-1">
              <Text className="text-sm font-semibold text-text">
                {phase === "paid" ? "Paid online" : "Left to pay online"}
              </Text>
              <Text className="text-sm font-semibold tabular-nums text-text">
                {formatMoney(attempt.razorpay_amount_paise)}
              </Text>
            </View>
          </View>
        ) : null}
        <AllocationList attempt={attempt} group={group} />
      </View>
      {reference && box.locked && phase !== "paid" ? (
        <PayBox box={box} reference={reference} />
      ) : null}

      {phase === "paid" ? (
        <View className="mt-4">
          <Text className="text-sm text-text-secondary">Your payment is confirmed and your booking is going ahead.</Text>
        </View>
      ) : null}

      {phase === "ambiguous" ? (
        <View className="mt-4 rounded-card border border-line bg-surface-sunken p-4">
          <Text className="text-sm font-semibold text-text">We are confirming this payment</Text>
          <Text className="mt-1 text-sm text-text-secondary">
            Your bank has responded but we have not yet been able to confirm the payment with our provider. Do not pay again — if money left your account it is accounted for, and we will complete or return it.
          </Text>
          {reconcile.isError ? (
            <Text className="mt-3 text-sm text-critical" accessibilityRole="alert">
              {isProviderUnreachable(reconcile.error)
                ? "We could not reach the payment provider just now. Nothing has changed. Please try again shortly."
                : describeError(reconcile.error, "mutation").message}
            </Text>
          ) : null}
          {canReconcile(attempt) ? (
            <View className="mt-4">
              <Button
                variant="outline"
                loading={reconcile.isPending}
                loadingLabel="Checking"
                onPress={() => reconcile.mutate(attempt.id)}
              >
                Check again
              </Button>
            </View>
          ) : null}
        </View>
      ) : null}

      {phase === "not-charged" ? (
        <Text className="mt-4 text-sm text-text-secondary">
          That payment did not go through and you have not been charged. Your professionals are held until the time above.
        </Text>
      ) : null}

      {phase === "expired" ? (
        <ErrorState
          severity="warning"
          title="This payment window has closed"
          message="You have not been charged. The professionals who were held for this booking have been released, so it needs to be planned again."
          actionLabel="Start again"
          onAction={() => undefined}
        />
      ) : null}

      {phase === "preparing" ? (
        <Text className="mt-4 text-sm text-text-secondary">We are setting up your payment. This takes a moment.</Text>
      ) : null}

      {phase === "awaiting-provider" ? (
        <Text className="mt-4 text-sm text-text-secondary">
          This payment cannot be completed in the browser on this environment.
        </Text>
      ) : null}

      {handoffError !== null ? (
        <Text className="mt-4 text-sm text-critical" accessibilityRole="alert">
          {handoffError}
        </Text>
      ) : null}

      <Text className="mt-4 text-sm text-text-secondary">
        Reference <Text className="font-mono text-sm tabular-nums text-text-secondary">{group.id}</Text>
      </Text>

      {isHandingOff && handoff ? (
        <RazorpayCheckout
          publicKey={handoff.publicKey}
          providerOrderId={handoff.providerOrderId}
          amountPaise={handoff.amountPaise}
          currency={handoff.currency}
          onEnded={() => {
            setIsHandingOff(false);
            refreshAttempt();
          }}
        />
      ) : null}
      {profileGate.dialog}
    </Screen>
  );
}
