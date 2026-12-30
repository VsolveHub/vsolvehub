"use client";

import { useServerCountdown } from "@vsolve/query";
import { Badge, Button } from "@vsolve/ui";
import type { ReactNode } from "react";

import type { BookingView } from "../adapters";
import type { HeldOfferMoment } from "../model/held-offer";
import { PriceSummary } from "./price-summary";

/**
 * The held crew offer, drawn the same way wherever it appears.
 *
 * `HeldOfferCard` is the offer itself — who accepted, the countdown, and the price in three lines
 * (total, pay now, the crew each day) — and is only ever drawn while somebody is holding the job. `HoldEndedNotice` is
 * what replaces it when they are not. `HeldOfferPanel` is the two plus the one control, for the
 * request page on a wide screen and the booking-fee route; the phone draws the same parts as a
 * full screen (`mobile/offer-held-screen.tsx`). Which of them shows is `heldOfferMoment`'s call.
 */

export function HeldOfferCard({
  booking,
  crewName,
}: {
  booking: BookingView;
  /** The supervisor's name once the server publishes it; null while it does not. */
  crewName: string | null;
}) {
  const countdown = useServerCountdown(booking.holdExpiresAt);

  return (
    <div className="rounded-card border border-success-line bg-success-surface p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="font-semibold text-text">{crewName ?? "A supervisor accepted"}</p>
        {countdown !== null && !countdown.isExpired ? (
          <Badge tone="success">
            Holding {booking.headcount === 1 ? "1 person" : `${booking.headcount} people`}{" "}
            <span aria-label={countdown.announce}>{countdown.display}</span>
          </Badge>
        ) : (
          <Badge tone="success">Holding it for you</Badge>
        )}
      </div>

      <div className="mt-3 border-t border-success-line pt-3">
        <PriceSummary
          totalLabel={booking.totalLabel}
          bookingFeeLabel={booking.bookingFeeLabel}
          leadDayReceiptLabel={booking.leadDayReceiptLabel}
          headcount={booking.headcount}
          days={booking.days}
          feeLabel="Booking fee"
          tone="success"
        />
      </div>
    </div>
  );
}

/** The hold ran out. Said plainly, with the one fact that matters: nothing was charged. */
export function HoldEndedNotice() {
  return (
    <div className="rounded-card border border-warning-line bg-warning-surface p-4" role="status">
      <p className="font-semibold text-text">Nobody is holding this job any more</p>
      <p className="mt-1 text-sm leading-6 text-text-secondary">
        The hold ran out, so there is nothing to pay for right now. If any payment was taken, it will be returned. We are still looking for a crew at the same published rate.
      </p>
    </div>
  );
}

/** A charge is in flight: nothing to pay again, and the open checkout to return to if any. */
export function ConfirmingPayment({
  canResume,
  isResuming,
  onResume,
}: {
  canResume: boolean;
  isResuming: boolean;
  onResume: () => void;
}) {
  return (
    <div>
      <p className="text-sm leading-6 text-text" role="status">
        Confirming your payment… don&rsquo;t pay again.
      </p>
      {canResume ? (
        <Button
          className="mt-2"
          variant="secondary"
          onClick={onResume}
          loading={isResuming}
          loadingLabel="Opening payment"
        >
          Continue payment
        </Button>
      ) : null}
    </div>
  );
}

/** The held offer as one block with its control: the wide request page and the booking-fee route. */
export function HeldOfferPanel({
  booking,
  crewName,
  moment,
  canResumePendingFee,
  isPaymentPending,
  onPay,
  onResumePending,
  termsNotice,
  payBox,
  payText,
  payDisabled,
}: {
  booking: BookingView;
  crewName: string | null;
  moment: HeldOfferMoment;
  canResumePendingFee: boolean;
  isPaymentPending: boolean;
  onPay: () => void;
  onResumePending: () => void;
  /** "By paying, you agree to …", under the Pay button. */
  termsNotice?: ReactNode;
  /** Coupon, V Coins and To pay, above the Pay button. */
  payBox: ReactNode;
  payText: string;
  payDisabled: boolean;
}) {
  if (moment === "ended") return <HoldEndedNotice />;

  return (
    <div className="flex flex-col gap-3">
      <HeldOfferCard booking={booking} crewName={crewName} />
      {moment === "confirming" ? (
        <ConfirmingPayment
          canResume={canResumePendingFee}
          isResuming={isPaymentPending}
          onResume={onResumePending}
        />
      ) : (
        <div>
          {payBox}
          <Button
            className="mt-3"
            onClick={onPay}
            disabled={payDisabled}
            loading={isPaymentPending}
            loadingLabel="Starting your payment"
          >
            {payText}
          </Button>
          <p className="mt-2 text-xs leading-5 text-text-secondary">
            Not now — hold lapses, ₹0 charged
          </p>
          {termsNotice ? <div className="mt-2">{termsNotice}</div> : null}
        </div>
      )}
    </div>
  );
}
