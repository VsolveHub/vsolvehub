"use client";

import { Button } from "@vsolve/ui";
import type { ReactNode } from "react";

import { MobileScreen } from "@/features/booking/view/mobile-screen";
import type { BookingView, RateTermsView } from "../../adapters";
import type { HeldOfferMoment } from "../../model/held-offer";
import { ConfirmingPayment, HeldOfferCard, HoldEndedNotice } from "../held-offer";
import { RateTermsLink } from "../rate-terms-sheet";

/**
 * A3 · 2 — Crew found, pay to confirm.
 *
 * The third of the crew's whole-screen moments, beside waiting (`MatchingScreen`) and nobody
 * free (`NoCrewScreen`), and drawn the same way. It is the one moment with a clock against the
 * Customer — a supervisor is holding the job and the fee has to be paid inside the hold — so the
 * offer and its one button own the screen, with the button docked where a thumb is, rather than
 * sitting as a card part-way down the request page.
 *
 * The moment, not this screen, decides what may be pressed (`heldOfferMoment`): Pay only while
 * the hold is live, nothing but "continue" while a charge is in flight, and the plain truth once
 * the hold has ended — no offer card above "nobody is holding this job".
 */

export interface OfferHeldScreenProps {
  /** The header title: the service, or the booking-fee route's own name. */
  title: string;
  booking: BookingView;
  crewName: string | null;
  /** "4 people · 3 days · from Mon" — the request's own facts. */
  crewLine: string;
  terms: RateTermsView;
  moment: HeldOfferMoment;
  canResumePendingFee: boolean;
  isPaymentPending: boolean;
  onPay: () => void;
  onResumePending: () => void;
  onBack: () => void;
  /** Absent when the server says there is nothing cancellable. */
  onCancel?: () => void;
  isCancelling?: boolean;
  /** Refusals, rendered above the offer by the caller. */
  notice?: ReactNode;
  /** "By paying, you agree to …", shown while Pay can be pressed. */
  termsNotice?: ReactNode;
  /** Coupon, V Coins and To pay, shown while Pay can be pressed. */
  payBox: ReactNode;
  payText: string;
  payDisabled: boolean;
}

export function OfferHeldScreen({
  title,
  booking,
  crewName,
  crewLine,
  terms,
  moment,
  canResumePendingFee,
  isPaymentPending,
  onPay,
  onResumePending,
  onBack,
  onCancel,
  isCancelling = false,
  notice,
  termsNotice,
  payBox,
  payText,
  payDisabled,
}: OfferHeldScreenProps) {
  const canPay = moment === "payable" || moment === "retry";

  return (
    <MobileScreen
      title={title}
      onBack={onBack}
      action={
        canPay ? (
          <Button
            block
            onClick={onPay}
            disabled={payDisabled}
            loading={isPaymentPending}
            loadingLabel="Starting your payment"
            className="h-[46px] rounded-[11px] text-[15px]"
          >
            {payText}
          </Button>
        ) : undefined
      }
      reassurance={canPay ? "Not now — hold lapses, ₹0 charged" : undefined}
      reassurancePosition="below"
    >
      {notice}

      <div className="flex flex-col items-center gap-1 pt-4 text-center">
        <span aria-hidden className="text-3xl">
          {moment === "ended" ? "⏳" : "✅"}
        </span>
        <h2 className="mt-1 text-xl font-bold text-text">
          {moment === "ended" ? "The hold ended" : "Crew found"}
        </h2>
        <p className="text-sm text-text-secondary">{crewLine}</p>
      </div>

      {moment === "ended" ? (
        <HoldEndedNotice />
      ) : (
        <HeldOfferCard booking={booking} crewName={crewName} />
      )}

      {canPay ? payBox : null}

      {moment === "confirming" ? (
        <ConfirmingPayment
          canResume={canResumePendingFee}
          isResuming={isPaymentPending}
          onResume={onResumePending}
        />
      ) : null}

      <div className="mt-1 flex justify-center">
        <RateTermsLink terms={terms} />
      </div>

      {canPay ? termsNotice : null}

      {onCancel !== undefined ? (
        <Button block variant="ghost" onClick={onCancel} disabled={isCancelling}>
          Cancel request
        </Button>
      ) : null}
    </MobileScreen>
  );
}
