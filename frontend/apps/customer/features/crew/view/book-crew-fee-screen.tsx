"use client";

import {
  bookingFeePhase,
  bookingPhase,
  canCheckOutBookingFee,
  isBookingFeeNotChargeable,
  useServerCountdown,
} from "@vsolve/query";
import { Skeleton, buttonStyles, useIsWideScreen } from "@vsolve/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { AccessRefusal } from "@/features/access/view/access-refusal";
import { recordLegalAcceptance } from "@/features/legal/acceptance";
import { AcceptanceNotice } from "@/features/legal/acceptance-notice";
import { MobileScreen } from "@/features/booking/view/mobile-screen";
import { completeOrOpenCheckout } from "@/features/payment/standalone-handoff";
import { engagementHref, engagementListHref } from "@/lib/routes";
import { confirmedCrewName, toBookingView, toRateTermsView } from "../adapters";
import { heldOfferMoment } from "../model/held-offer";
import { useRateCardState, useStartBookingFeeCheckout } from "../queries";
import { crewLineOf } from "./crew-dispatch-panel";
import { HeldOfferPanel } from "./held-offer";
import { OfferHeldScreen } from "./mobile/offer-held-screen";
import { RateTermsLink } from "./rate-terms-sheet";
import { useCrewBookingTerms } from "./use-crew-booking-terms";
import { feeAmountChangedNotice, useFeePayBox } from "./use-fee-pay-box";

/**
 * A3 · 3 — the booking-fee checkout — `M2-FE-428`.
 *
 * An addressable screen for the held offer: the Customer who closed the tab mid-UPI, or opened a
 * link, holds a requirement id and this answers from that alone. It draws exactly one of three
 * things, and never the held offer when nobody is holding:
 *
 * - **A held offer** (`offer_held`): the same offer the request page shows — a whole screen on a
 *   phone, a block on a wide screen — with Pay only while the hold is live
 *   (`heldOfferMoment`), "continue" while a charge is in flight, and the plain truth once the
 *   hold has ended.
 * - **A confirmed crew**: one line and the way into the booking.
 * - **Anything else** — still searching, nobody free, moved to quotes, cancelled — is the request
 *   page's to draw, so this hands over to it. It used to stay here and draw "A supervisor
 *   accepted · Holding it for you" above "No one is holding this job right now", with nothing to
 *   press: the screen a Customer met when a hold lapsed.
 *
 * ## Never success from the redirect
 *
 * `POST .../booking-fee/checkout/` answers with an `AccessCheckout`, which says an attempt exists
 * and nothing more. The fee reaches `ACTIVE` — and the same callback creates the engagement — only
 * when the provider confirms, so after the checkout closes this re-reads the server and shows what
 * it says.
 */

export interface BookCrewFeeScreenProps {
  requirementId: string;
  /** Back to the request. This feature owns no route. */
  requestHref: string;
}

export function BookCrewFeeScreen({ requirementId, requestHref }: BookCrewFeeScreenProps) {
  const router = useRouter();
  const isWide = useIsWideScreen();
  const rateQuery = useRateCardState(requirementId);
  const checkout = useStartBookingFeeCheckout();
  const termsDocuments = useCrewBookingTerms(requirementId);
  const [isHandingOff, setIsHandingOff] = useState(false);
  const [handoffError, setHandoffError] = useState<unknown>(null);

  const state = rateQuery.data ?? null;
  const booking = state?.booking ?? null;
  const phase = state === null ? null : bookingPhase(state);
  const holdCountdown = useServerCountdown(booking?.hold_expires_at ?? null);
  const feeBox = useFeePayBox(
    requirementId,
    phase === "offer_held" && !(holdCountdown !== null && holdCountdown.isExpired),
  );

  // Nothing is held and nothing confirmed: the request page draws whatever is true now.
  const belongsOnRequest =
    state !== null && booking !== null && phase !== "offer_held" && phase !== "confirmed";
  useEffect(() => {
    if (belongsOnRequest) router.replace(requestHref);
  }, [belongsOnRequest, requestHref, router]);

  async function handOff(paymentAttemptId: string) {
    setHandoffError(null);
    setIsHandingOff(true);
    try {
      await completeOrOpenCheckout(paymentAttemptId, { businessName: "Vsolve Hub" });
    } catch (error) {
      setHandoffError(error);
    } finally {
      setIsHandingOff(false);
      void rateQuery.refetch();
    }
  }

  function payBookingFee() {
    if (state === null || booking === null || feeBox.funding === null) return;
    checkout.mutate(
      {
        requirementId,
        bookingId: booking.id,
        isRetryAfterFailure: bookingFeePhase(state) === "failed",
        funding: feeBox.funding,
      },
      {
        onSuccess: (started) => {
          // Paying under the terms notice is the acceptance; record exactly what it named.
          recordLegalAcceptance(
            termsDocuments.map((document) => document.slug),
            "booking",
          );
          void handOff(String(started.payment_attempt_id));
        },
        onError: () => {
          void rateQuery.refetch();
          void feeBox.refresh();
        },
      },
    );
  }

  if (rateQuery.isPending || belongsOnRequest) {
    return (
      <Wrapper>
        <div aria-busy="true" aria-live="polite">
          <span className="sr-only">Loading your booking</span>
          <Skeleton className="h-40 w-full" />
        </div>
      </Wrapper>
    );
  }

  if (rateQuery.isError || state === null || booking === null) {
    return (
      <Wrapper>
        <AccessRefusal
          error={rateQuery.error ?? new Error("No crew booking on this request")}
          attempting="confirm your crew"
          onRetry={() => void rateQuery.refetch()}
          inline={false}
        />
        <BackLink href={requestHref} />
      </Wrapper>
    );
  }

  const view = toBookingView(booking);
  const terms = toRateTermsView(view);
  const crewName = confirmedCrewName(state);
  const feePhase = bookingFeePhase(state);

  if (phase === "confirmed") {
    const bookingHref =
      state.engagement_id === null || state.engagement_id === undefined
        ? engagementListHref("lead_only")
        : engagementHref(state.engagement_id);
    const confirmed = (
      <div className="flex flex-col items-center gap-1 pt-4 text-center">
        <span aria-hidden className="text-3xl">
          ✅
        </span>
        <h2 className="mt-1 text-xl font-bold text-text">Your crew is confirmed</h2>
        <p className="text-sm text-text-secondary">{crewLineOf(view, null)}</p>
      </div>
    );
    if (!isWide) {
      return (
        <MobileScreen
          title="Confirm your crew"
          onBack={() => router.push(requestHref)}
          action={
            <Link
              href={bookingHref}
              className={buttonStyles({ block: true, className: "h-[46px] rounded-[11px] text-[15px]" })}
            >
              Open this booking
            </Link>
          }
        >
          {confirmed}
          <div className="mt-1 flex justify-center">
            <RateTermsLink terms={terms} />
          </div>
        </MobileScreen>
      );
    }
    return (
      <Wrapper>
        {confirmed}
        <div className="mt-4 flex justify-center">
          <Link href={bookingHref} className={buttonStyles({ variant: "primary" })}>
            Open this booking
          </Link>
        </div>
      </Wrapper>
    );
  }

  const moment = heldOfferMoment({
    feePhase,
    canCheckOut: canCheckOutBookingFee(state),
    holdExpired: holdCountdown !== null && holdCountdown.isExpired,
  });
  const feeAttemptId = state.booking_fee?.payment_attempt_id ?? null;
  const isPaymentPending = checkout.isPending || isHandingOff;
  const refusalError = checkout.error ?? handoffError;
  // A refused checkout almost always means the hold moved on; the re-read already says so.
  const refusal = isBookingFeeNotChargeable(refusalError)
    ? null
    : (feeAmountChangedNotice(refusalError) ?? (
        <AccessRefusal error={refusalError} attempting="pay the booking fee" />
      ));
  const resume = () => {
    if (feeAttemptId !== null) void handOff(String(feeAttemptId));
  };

  if (!isWide) {
    return (
      <OfferHeldScreen
        title="Confirm your crew"
        booking={view}
        crewName={crewName}
        crewLine={crewLineOf(view, null)}
        terms={terms}
        moment={moment}
        canResumePendingFee={feeAttemptId !== null}
        isPaymentPending={isPaymentPending}
        onPay={payBookingFee}
        onResumePending={resume}
        onBack={() => router.push(requestHref)}
        notice={refusal}
        termsNotice={<AcceptanceNotice action="paying" documents={termsDocuments} />}
        payBox={feeBox.payBox}
        payText={feeBox.label(moment, view.bookingFeeLabel)}
        payDisabled={feeBox.funding === null}
      />
    );
  }

  return (
    <Wrapper>
      <div className="flex flex-col gap-4">
        <HeldOfferPanel
          booking={view}
          crewName={crewName}
          moment={moment}
          canResumePendingFee={feeAttemptId !== null}
          isPaymentPending={isPaymentPending}
          onPay={payBookingFee}
          onResumePending={resume}
          termsNotice={<AcceptanceNotice action="paying" documents={termsDocuments} />}
          payBox={feeBox.payBox}
          payText={feeBox.label(moment, view.bookingFeeLabel)}
          payDisabled={feeBox.funding === null}
        />
        {refusal}
        <RateTermsLink terms={terms} />
        <BackLink href={requestHref} />
      </div>
    </Wrapper>
  );
}

function Wrapper({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto w-full max-w-md px-4 py-6">{children}</div>;
}

function BackLink({ href }: { href: string }) {
  return (
    <div className="mt-8">
      <Link href={href} className={buttonStyles({ variant: "ghost" })}>
        Back to this request
      </Link>
    </div>
  );
}

