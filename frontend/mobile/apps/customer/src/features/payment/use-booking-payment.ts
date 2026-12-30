// Ported from frontend/apps/customer/features/payment/use-booking-payment.ts
import { getApiClient, useCompleteOrOpenCheckout } from "@vsolve/mobile-core";
import {
  describeError,
  isPaymentPreviewChanged,
  queryKeys,
  usePaymentBox,
  type PaymentReference,
} from "@vsolve/query/native";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";

import { useProfileCompletionGate } from "@/features/account/view/profile-completion-dialog";
import { markPayStarted } from "@/features/bookings/model/celebrations";
import type { BookingGroup } from "@/features/bookings/queries";

import { paymentPhase, type PaymentAttempt } from "./model/outcome";
import { isNoAttemptStarted, serverNow, useCheckoutPayment, useStartPayment } from "./queries";

/** How often the booking is re-read while a payment is being confirmed. */
const CONFIRM_POLL_MS = 2_000;
/** After this long without the server confirming, the screen says so and points to the details. */
const CONFIRM_GIVE_UP_MS = 90_000;

/**
 * - `ready`: Pay can be pressed.
 * - `confirming`: Razorpay took the money (or the server already has it); the booking is confirmed
 *   when the server records it. No Pay button, so nobody pays twice.
 * - `check`: the outcome is not clear yet (the bank answered, the provider did not, or confirming
 *   took too long). "Do not pay again", and the payment page's details.
 * - `not-charged`: the last payment did not go through; Pay starts a new one.
 */
export type BookingPaymentState = "ready" | "confirming" | "check" | "not-charged";

/**
 * Pay for a booking in one tap from the booking page: reuse the open payment or start one, wait
 * until the provider can open, open it (the app-root checkout host), then re-read the booking. The
 * booking screen and the payment screen both pay through this.
 */
export function useBookingPayment(group: BookingGroup) {
  const queryClient = useQueryClient();
  const profileGate = useProfileCompletionGate("payment");
  const completeOrOpen = useCompleteOrOpenCheckout();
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
    void queryClient.invalidateQueries({ queryKey: queryKeys.booking.group(group.id) });
    if (checkoutId) {
      void queryClient.invalidateQueries({ queryKey: queryKeys.payment.forCheckout(checkoutId) });
    }
    void refreshBox();
  }, [queryClient, group.id, checkoutId, refreshBox]);

  // Paid here just now, or a payment the server already has (reopening the page after paying).
  const confirming = justPaid || phase === "paid";

  // While confirming, re-read until the booking is paid (this screen then shows it booked).
  useEffect(() => {
    if (!confirming || gaveUp) return;
    const poll = setInterval(refreshBooking, CONFIRM_POLL_MS);
    const giveUp = setTimeout(() => setGaveUp(true), CONFIRM_GIVE_UP_MS);
    return () => {
      clearInterval(poll);
      clearTimeout(giveUp);
    };
  }, [confirming, gaveUp, refreshBooking]);

  async function executePayment() {
    if (!checkoutId || group.checkout_version === null) {
      setPayError("This booking's payment is not ready yet. Pull down to refresh.");
      return;
    }
    setPayError(null);
    try {
      let active = attempt;
      const current = active === null ? null : paymentPhase(active, serverNow());
      if (current === "paid" || current === "ambiguous") {
        refreshBooking();
        return;
      }
      if (active === null || current === "not-charged" || current === "expired") {
        if (box.preview === null || box.funding === null) {
          setPayError("We are still working out the amount. Please try again in a moment.");
          return;
        }
        active = await startPayment.mutateAsync({
          checkoutId,
          expectedCheckoutVersion: group.checkout_version,
          groupId: group.id,
          walletAmountPaise: box.preview.wallet.applied_paise,
          coinBurnAmount: box.funding.coin_burn_amount,
          couponCode: box.funding.coupon_code,
          expectedToPayPaise: box.funding.expected_to_pay_paise,
        });
      }
      setIsHandingOff(true);
      const outcome = await completeOrOpen(active.id);
      if (outcome.mode === "checkout") {
        if (outcome.ended === "paid") setJustPaid(true);
      } else if (paymentPhase(outcome.attempt, serverNow()) === "paid") {
        setJustPaid(true);
      } else {
        setPayError("This payment is still preparing. Please try again in a moment.");
      }
    } catch (error) {
      if (isPaymentPreviewChanged(error)) {
        setPayError("The amount changed. Check the new total, then pay. You have not been charged.");
        return;
      }
      setPayError(describeError(error, "mutation").message);
    } finally {
      setIsHandingOff(false);
      refreshBooking();
    }
  }

  const state: BookingPaymentState =
    phase === "ambiguous" || (confirming && gaveUp)
      ? "check"
      : confirming
        ? "confirming"
        : phase === "not-charged"
          ? "not-charged"
          : "ready";

  return {
    handlePay: () =>
      profileGate.run(() => {
        // Lets the booking screen say "Booking confirmed" once this payment lands.
        markPayStarted(group.id);
        void executePayment();
      }),
    isPaying: startPayment.isPending || isHandingOff,
    payError,
    state,
    box,
    reference,
    attempt,
    /** Whether a payment was already started is not known yet. */
    isChecking: attemptQuery.isPending && attempt === null,
    checkError: attemptQuery.isError && !isNoAttemptStarted(attemptQuery.error) ? attemptQuery.error : null,
    refresh: refreshBooking,
    profileDialog: profileGate.dialog,
  };
}

export type BookingPayment = ReturnType<typeof useBookingPayment>;
