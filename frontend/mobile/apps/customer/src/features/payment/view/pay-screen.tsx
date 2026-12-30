// Ported from frontend/apps/customer/features/payment/view/payment-workspace.tsx
import { describeError, useServerCountdown } from "@vsolve/query/native";
import { ActionBar, AppHeader, Badge, Button, ErrorState, Screen, Skeleton, Spinner, Text } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { useEffect, useState, type ReactNode } from "react";
import { AppState, View } from "react-native";

import { CancellationLadder } from "@/features/booking/view/cancellation-ladder";
import { useBookingGroup, type BookingGroup } from "@/features/bookings/queries";
import { canReconcile } from "@/features/payment/model/outcome";
import { isProviderUnreachable, useReconcilePayment } from "@/features/payment/queries";
import { useBookingPayment } from "@/features/payment/use-booking-payment";

import { PayBox } from "./pay-box";

/**
 * The payment screen for one Booking Group.
 *
 * It pays through `useBookingPayment`, as the booking screen does, so a retry, a payment a coupon
 * covers in full and a payment still being confirmed behave the same on both.
 */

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
          router.replace(bookingPageHref(groupId) as never);
        }
      }}
    />
  );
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

function Framed({ groupId, children }: { groupId: string; children: ReactNode }) {
  return (
    <Screen header={<PaymentHeader groupId={groupId} />} contentClassName="px-4 pt-4">
      {children}
    </Screen>
  );
}

export function PayScreen({ groupId }: { groupId: string }) {
  const router = useRouter();
  const groupQuery = useBookingGroup(groupId);
  const group = groupQuery.data ?? null;
  // Paid: the booking screen is the one screen for a booking once money has moved.
  const isDone = group !== null && group.order_id !== null && group.recovery_action !== "PAYMENT_REQUIRED";

  useEffect(() => {
    if (isDone) router.replace(bookingPageHref(groupId) as never);
  }, [isDone, groupId, router]);

  if (groupQuery.isPending || isDone) {
    return (
      <Framed groupId={groupId}>
        <PaymentSkeleton />
      </Framed>
    );
  }

  if (group === null) {
    return (
      <Framed groupId={groupId}>
        <ErrorState
          severity="warning"
          title="We could not open this booking"
          message={
            groupQuery.isError ? describeError(groupQuery.error, "read").message : "This booking could not be found."
          }
          actionLabel="Back to my bookings"
          onAction={() => router.replace("/bookings" as never)}
        />
      </Framed>
    );
  }

  // The server decides whether payment is due.
  if (group.recovery_action !== "PAYMENT_REQUIRED") {
    return (
      <Framed groupId={groupId}>
        <ErrorState
          severity="info"
          title="This booking is not waiting for payment"
          message="Nothing is due right now. Your booking page has the current status."
          actionLabel="Back to this booking"
          onAction={() => router.replace(bookingPageHref(groupId) as never)}
        />
      </Framed>
    );
  }

  if (group.checkout_id === null) {
    return (
      <Framed groupId={groupId}>
        <ErrorState
          severity="warning"
          title="We cannot open payment for this booking"
          message="The booking exists but we could not reach its payment. Please contact support with this page open."
        />
      </Framed>
    );
  }

  return (
    <PaymentForm
      group={group}
      onReread={async () => {
        await groupQuery.refetch();
      }}
    />
  );
}

function PaymentForm({ group, onReread }: { group: BookingGroup; onReread: () => Promise<void> }) {
  const payment = useBookingPayment(group);
  const { attempt, box, reference, state, refresh } = payment;
  const reconcile = useReconcilePayment();
  const countdown = useServerCountdown(attempt?.expires_at ?? null);
  const [refreshing, setRefreshing] = useState(false);

  // The provider can take the customer out of the app (a UPI app, a bank): re-read on return.
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") refresh();
    });
    return () => subscription.remove();
  }, [refresh]);

  const onRefresh = async () => {
    setRefreshing(true);
    refresh();
    await onReread();
    setRefreshing(false);
  };

  if (payment.isChecking) {
    return (
      <Framed groupId={group.id}>
        <PaymentSkeleton />
      </Framed>
    );
  }

  if (payment.checkError !== null && attempt === null) {
    return (
      <Framed groupId={group.id}>
        <ErrorState
          severity="warning"
          title="We could not check your payment"
          message={describeError(payment.checkError, "read").message}
          actionLabel="Try again"
          onAction={refresh}
        />
      </Framed>
    );
  }

  const isUnconfirmed = state === "check" || state === "confirming";
  const label =
    box.preview?.to_pay_paise === 0 ? "Confirm" : state === "not-charged" ? "Try payment again" : "Continue to payment";

  return (
    <Screen
      scroll
      refreshing={refreshing}
      onRefresh={onRefresh}
      header={<PaymentHeader groupId={group.id} />}
      contentClassName="px-4 pb-6 pt-2"
      footer={
        isUnconfirmed ? undefined : (
          <ActionBar>
            <Button
              size="lg"
              block
              loading={payment.isPaying}
              disabled={payment.isPaying || !box.ready}
              loadingLabel="Opening payment"
              onPress={payment.handlePay}
            >
              {label}
            </Button>
          </ActionBar>
        )
      }
    >
      <View className="gap-2">
        {countdown !== null && !isUnconfirmed ? (
          <Badge tone={countdown.isExpired ? "danger" : "neutral"}>
            {countdown.isExpired ? "Payment window closed" : `Held for ${countdown.display}`}
          </Badge>
        ) : null}
        <View>
          <Text className="text-lg font-bold text-text">Pay for your booking</Text>
          <Text className="mt-1 text-sm text-text-secondary">
            {group.units.length} {group.units.length === 1 ? "visit" : "visits"}
          </Text>
        </View>
      </View>

      {isUnconfirmed ? (
        <View className="mt-4 rounded-card border border-line bg-surface-sunken p-4">
          <View className="flex-row items-center gap-2">
            {state === "confirming" ? <Spinner size="sm" /> : null}
            <Text className="min-w-0 flex-1 text-sm font-semibold text-text">
              {state === "confirming" ? "Confirming your payment…" : "We are confirming this payment"}
            </Text>
          </View>
          <Text className="mt-1 text-sm text-text-secondary">
            Do not pay again. If money left your account, we will complete this booking or return it.
          </Text>
          {reconcile.isError ? (
            <Text className="mt-3 text-sm text-critical" accessibilityRole="alert">
              {isProviderUnreachable(reconcile.error)
                ? "We could not reach the payment provider just now. Nothing has changed. Please try again shortly."
                : describeError(reconcile.error, "mutation").message}
            </Text>
          ) : null}
          {state === "check" && attempt !== null && canReconcile(attempt) ? (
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
      ) : (
        <>
          <Text className="mt-3 text-sm text-text-secondary">
            Every visit has a professional committed to it. Paying now confirms the booking; until then the
            professionals are held, not booked.
          </Text>
          {state === "not-charged" ? (
            <Text className="mt-3 text-sm text-text-secondary">
              That payment did not go through. If money left your account, it will be returned to you.
            </Text>
          ) : null}
          {payment.payError !== null ? (
            <Text className="mt-3 text-sm text-critical" accessibilityRole="alert">
              {payment.payError}
            </Text>
          ) : null}
          {reference !== null ? <PayBox box={box} reference={reference} /> : null}
          <View className="mt-4">
            <CancellationLadder />
          </View>
        </>
      )}

      <Text className="mt-4 text-sm text-text-secondary">
        Reference <Text className="font-mono text-sm tabular-nums text-text-secondary">{group.id}</Text>
      </Text>
      {payment.profileDialog}
    </Screen>
  );
}
