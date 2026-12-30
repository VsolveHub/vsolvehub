"use client";

import { useQueryClient } from "@tanstack/react-query";
import {
  describeError,
  isPaymentPreviewChanged,
  queryKeys,
  usePaymentBox,
  type PaymentReference,
} from "@vsolve/query";
import { useCallback, useEffect, useState } from "react";

import { useProfileCompletionGate } from "@/features/account/view/profile-completion-dialog";
import { markPayStarted } from "@/features/bookings/model/celebrations";
import type { BookingGroup } from "@/features/bookings/queries";
import { getApiClient } from "@/lib/api/browser";
import { paymentPhase } from "./model/outcome";
import { handoffTarget, openProviderCheckout } from "./model/provider-handoff";
import {
  isNoAttemptStarted,
  serverNow,
  useCheckoutPayment,
  useStartPayment,
  type PaymentAttempt,
} from "./queries";
import { waitForPaymentHandoff } from "./standalone-handoff";

const BUSINESS_NAME = "Vsolve Hub";

/** How often the booking is re-read while a payment is being confirmed. */
const CONFIRM_POLL_MS = 2_000;
/** After this long without the server confirming, the page says so and points to the details. */
const CONFIRM_GIVE_UP_MS = 90_000;

/**
 * - `ready`: Pay can be pressed.
 * - `confirming`: Razorpay took the money (or the server already has it); the booking is confirmed
 *   when the server records it. No Pay button, so nobody pays twice.
 * - `check`: the outcome is not clear yet, or confirming took too long. "Do not pay again", and
 *   the payment page's details.
 * - `not-charged`: the last payment did not go through; Pay starts a new one.
 */
export type BookingPaymentState = "ready" | "confirming" | "check" | "not-charged";

/**
 * Pay for a booking in one click from the booking page: reuse the open payment or start one, wait
 * until the provider can open, open it, then re-read the booking until the server confirms it.
 * The booking page and the payment page both pay through this.
 */
export function useBookingPayment(group: BookingGroup) {
  const qc = useQueryClient();
  const profileGate = useProfileCompletionGate("payment");
  const checkoutId = group.checkout_id;

  const attemptQuery = useCheckoutPayment(checkoutId);
  const startPayment = useStartPayment();

  const [isHandingOff, setIsHandingOff] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  /** Razorpay reported a payment in this session; the server has not recorded it yet. */
  const [justPaid, setJustPaid] = useState(false);
  const [gaveUp, setGaveUp] = useState(false);

  const reference: PaymentReference | null = checkoutId
    ? { kind: "CHECKOUT", reference_id: checkoutId }
    : null;
  const box = usePaymentBox(getApiClient(), reference);
  const refreshBox = box.refresh;

  const attempt: PaymentAttempt | null = attemptQuery.data ?? startPayment.data ?? null;
  const phase = attempt === null ? null : paymentPhase(attempt, serverNow());

  const refreshBooking = useCallback(() => {
    void qc.invalidateQueries({ queryKey: queryKeys.booking.group(group.id) });
    if (checkoutId) {
      void qc.invalidateQueries({ queryKey: queryKeys.payment.forCheckout(checkoutId) });
    }
    void refreshBox();
  }, [qc, group.id, checkoutId, refreshBox]);

  // Paid here just now, or a payment the server already has (coming back to the page after paying).
  const confirming = justPaid || phase === "paid";

  // While confirming, re-read until the booking is paid (the page then shows it booked).
  useEffect(() => {
    if (!confirming || gaveUp) return;
    const poll = setInterval(refreshBooking, CONFIRM_POLL_MS);
    const giveUp = setTimeout(() => setGaveUp(true), CONFIRM_GIVE_UP_MS);
    return () => {
      clearInterval(poll);
      clearTimeout(giveUp);
    };
  }, [confirming, gaveUp, refreshBooking]);

  async function handlePayAttempt(current: PaymentAttempt) {
    setPayError(null);
    setIsHandingOff(true);
    try {
      const readyAttempt = await waitForPaymentHandoff(current.id);
      const target = handoffTarget(readyAttempt);
      if (target === null) {
        if (paymentPhase(readyAttempt, serverNow()) === "paid") {
          setJustPaid(true);
        } else {
          setPayError("This payment is still preparing. Please try again in a moment.");
        }
        return;
      }
      const ended = await openProviderCheckout(target, { businessName: BUSINESS_NAME });
      if (ended === "paid") setJustPaid(true);
    } catch (error) {
      setPayError(
        error instanceof Error
          ? error.message
          : "The payment provider could not be opened. Please try again.",
      );
    } finally {
      setIsHandingOff(false);
      refreshBooking();
    }
  }

  async function executePayment() {
    if (!checkoutId || group.checkout_version === null) {
      setPayError("Booking checkout is not ready. Please refresh.");
      return;
    }

    setPayError(null);
    try {
      let activeAttempt = attempt;
      const current = activeAttempt === null ? null : paymentPhase(activeAttempt, serverNow());
      if (current === "paid" || current === "ambiguous") {
        refreshBooking();
        return;
      }

      if (activeAttempt === null || current === "not-charged" || current === "expired") {
        if (box.preview === null || box.funding === null) {
          setPayError("We are still working out the amount. Please try again in a moment.");
          return;
        }
        activeAttempt = await startPayment.mutateAsync({
          checkoutId,
          expectedCheckoutVersion: group.checkout_version,
          groupId: group.id,
          walletAmountPaise: box.preview.wallet.applied_paise,
          coinBurnAmount: box.funding.coin_burn_amount,
          couponCode: box.funding.coupon_code,
          expectedToPayPaise: box.funding.expected_to_pay_paise,
        });
      }
      await handlePayAttempt(activeAttempt);
    } catch (err) {
      if (isPaymentPreviewChanged(err)) {
        void refreshBox();
        setPayError("The amount changed. Check the new total, then pay. You have not been charged.");
        return;
      }
      setPayError(describeError(err, "mutation").message);
    }
  }

  const handlePay = () => {
    profileGate.run(() => {
      // Lets the booking page say "Booking confirmed" once this payment lands.
      markPayStarted(group.id);
      void executePayment();
    });
  };

  const state: BookingPaymentState =
    phase === "ambiguous" || (confirming && gaveUp)
      ? "check"
      : confirming
        ? "confirming"
        : phase === "not-charged"
          ? "not-charged"
          : "ready";

  return {
    handlePay,
    isPaying: startPayment.isPending || isHandingOff,
    payError,
    state,
    profileDialog: profileGate.dialog,
    box,
    reference,
    attempt,
    /** Whether a payment was already started is not known yet. */
    isChecking: attemptQuery.isPending && attempt === null,
    checkError: attemptQuery.isError && !isNoAttemptStarted(attemptQuery.error) ? attemptQuery.error : null,
    refresh: refreshBooking,
  };
}

export type BookingPayment = ReturnType<typeof useBookingPayment>;
