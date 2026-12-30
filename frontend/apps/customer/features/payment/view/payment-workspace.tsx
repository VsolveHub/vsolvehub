"use client";

import { describeError, useServerCountdown } from "@vsolve/query";
import { Badge, Button, ErrorState, Skeleton, Spinner } from "@vsolve/ui";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { useBookingGroup, type BookingGroup } from "@/features/bookings/queries";

import { canReconcile } from "../model/outcome";
import { isProviderUnreachable, useReconcilePayment } from "../queries";
import { useBookingPayment } from "../use-booking-payment";
import { PayBox } from "./pay-box";

/**
 * The payment screen for one Booking Group.
 *
 * It pays through `useBookingPayment`, as the booking page does, so a retry, a payment a coupon
 * covers in full and a payment still being confirmed behave the same on both.
 *
 * The provider's window closing means nothing on its own: every outcome here is read from Django.
 * Every figure is the server's too, in the pay box.
 */

function PaymentSkeleton() {
  return (
    <div className="flex flex-col gap-3">
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-24 w-full" />
      <Skeleton className="h-11 w-40" />
    </div>
  );
}

function bookingPageHref(groupId: string): string {
  return `/bookings/${groupId}`;
}

export function PaymentWorkspace({ groupId }: { groupId: string }) {
  const router = useRouter();
  const groupQuery = useBookingGroup(groupId);
  const group = groupQuery.data ?? null;
  // Paid: the booking page is the one page for a booking once money has moved.
  const isDone = group !== null && group.order_id !== null && group.recovery_action !== "PAYMENT_REQUIRED";

  useEffect(() => {
    if (isDone) router.replace(bookingPageHref(groupId));
  }, [isDone, groupId, router]);

  if (groupQuery.isPending || isDone) return <PaymentSkeleton />;

  if (group === null) {
    return (
      <ErrorState
        severity="warning"
        title="We could not open this booking"
        message={
          groupQuery.isError ? describeError(groupQuery.error, "read").message : "This booking could not be found."
        }
        actionLabel="Back to my bookings"
        onAction={() => router.replace("/bookings")}
      />
    );
  }

  // The server decides whether payment is due.
  if (group.recovery_action !== "PAYMENT_REQUIRED") {
    return (
      <ErrorState
        severity="info"
        title="This booking is not waiting for payment"
        message="Nothing is due right now. Your booking page has the current status."
        actionLabel="Back to this booking"
        onAction={() => router.replace(bookingPageHref(groupId))}
      />
    );
  }

  if (group.checkout_id === null) {
    return (
      <ErrorState
        severity="warning"
        title="We cannot open payment for this booking"
        message="The booking exists but we could not reach its payment. Please contact support with this page open."
      />
    );
  }

  return <PaymentForm group={group} />;
}

function PaymentForm({ group }: { group: BookingGroup }) {
  const payment = useBookingPayment(group);
  const { attempt, box, reference, state, refresh } = payment;
  const reconcile = useReconcilePayment();
  const countdown = useServerCountdown(attempt?.expires_at ?? null);

  // The provider can take the customer out of the page (a bank's page, a UPI app): re-read on return.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refresh]);

  if (payment.isChecking) return <PaymentSkeleton />;

  if (payment.checkError !== null && attempt === null) {
    return (
      <ErrorState
        severity="warning"
        title="We could not check your payment"
        message={describeError(payment.checkError, "read").message}
        actionLabel="Try again"
        onAction={refresh}
      />
    );
  }

  const isUnconfirmed = state === "check" || state === "confirming";
  const label =
    box.preview?.to_pay_paise === 0 ? "Confirm" : state === "not-charged" ? "Try payment again" : "Continue to payment";

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-text">Pay for your booking</h2>
          <p className="mt-1 text-sm text-text-secondary">
            {group.units.length} {group.units.length === 1 ? "visit" : "visits"}
          </p>
        </div>
        {countdown !== null && !isUnconfirmed ? (
          <Badge tone={countdown.isExpired ? "danger" : "neutral"}>
            {countdown.isExpired ? (
              "Payment window closed"
            ) : (
              <>
                {/* Digits for sight, a coarse phrase for assistive technology.
                    A per-second string in a live region is unusable aloud. */}
                <span aria-hidden data-numeric>
                  Held for {countdown.display}
                </span>
                <span className="sr-only">{countdown.announce}</span>
              </>
            )}
          </Badge>
        ) : null}
      </div>

      {isUnconfirmed ? (
        <div className="mt-4 rounded-card border border-line bg-surface-sunken p-4" role="status">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-text">
            {state === "confirming" ? <Spinner size="sm" /> : null}
            {state === "confirming" ? "Confirming your payment…" : "We are confirming this payment"}
          </h3>
          <p className="mt-1 text-sm text-text-secondary">
            Do not pay again. If money left your account, we will complete this booking or return it.
          </p>
          {reconcile.isError ? (
            <p className="mt-3 text-sm text-critical" role="alert">
              {isProviderUnreachable(reconcile.error)
                ? "We could not reach the payment provider just now. Nothing has changed. Please try again shortly."
                : describeError(reconcile.error, "mutation").message}
            </p>
          ) : null}
          {state === "check" && attempt !== null && canReconcile(attempt) ? (
            <div className="mt-4">
              <Button
                variant="outline"
                loading={reconcile.isPending}
                loadingLabel="Checking"
                onClick={() => reconcile.mutate(attempt.id)}
              >
                Check again
              </Button>
            </div>
          ) : null}
        </div>
      ) : (
        <>
          <p className="mt-3 text-sm text-text-secondary">
            Every visit has a professional committed to it. Paying now confirms the booking; until then the
            professionals are held, not booked.
          </p>
          {state === "not-charged" ? (
            <p className="mt-3 text-sm text-text-secondary">
              That payment did not go through. If money left your account, it will be returned to you.
            </p>
          ) : null}
          {payment.payError !== null ? (
            <p className="mt-3 text-sm text-critical" role="alert">
              {payment.payError}
            </p>
          ) : null}
          {reference !== null ? <PayBox box={box} reference={reference} /> : null}
          <div className="mt-5">
            <Button
              loading={payment.isPaying}
              disabled={payment.isPaying || !box.ready}
              loadingLabel="Opening payment"
              onClick={payment.handlePay}
            >
              {label}
            </Button>
          </div>
        </>
      )}

      <p className="mt-4 text-sm text-text-secondary">
        Reference <span className="font-mono wrap-anywhere tabular-nums">{group.id}</span>
      </p>
      {payment.profileDialog}
    </div>
  );
}
