// Ported from frontend/apps/customer/features/crew/view/book-crew-fee-screen.tsx
import {
  bookingFeePhase,
  bookingPhase,
  canCheckOutBookingFee,
  isBookingFeeNotChargeable,
  useServerCountdown,
} from "@vsolve/query/native";
import { useCompleteOrOpenCheckout } from "@vsolve/mobile-core";
import { Button, Skeleton, Text, buttonStyles } from "@vsolve/mobile-ui";
import { Link, useRouter } from "expo-router";
import { useEffect, useState, type ReactNode } from "react";
import { Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { MobileScreen } from "@/features/booking/view/mobile-screen";
import { recordLegalAcceptance } from "@/features/legal/acceptance";
import { AcceptanceNotice } from "@/features/legal/acceptance-notice";
import { engagementHref, engagementListHref, requestHref } from "@/lib/routes";

import { confirmedCrewName, toBookingView, toRateTermsView } from "../adapters";
import { heldOfferMoment } from "../model/held-offer";
import { useRateCardState, useStartBookingFeeCheckout } from "../queries";
import { AccessRefusal } from "./access-refusal";
import { crewLineOf } from "./crew-dispatch-panel";
import { OfferHeldScreen } from "./offer-held-screen";
import { RateTermsLink } from "./rate-terms-sheet";
import { useCrewBookingTerms } from "./use-crew-booking-terms";
import { feeAmountChangedNotice, useFeePayBox } from "./use-fee-pay-box";

/**
 * A3 · 3 — the booking-fee checkout, as an addressable screen for the held offer.
 *
 * It draws one of three things and never the held offer when nobody is holding: the held offer
 * (the same full screen the request shows, with Pay only while the hold is live), a confirmed
 * crew, or — for anything else, still searching, nobody free, cancelled — it hands over to the
 * request, which draws what is true now. It used to stay and draw "A supervisor accepted ·
 * Holding it for you" above "No one is holding this job right now", with nothing to press.
 */

export interface BookCrewFeeScreenProps {
  requirementId: string;
  requestHref?: string;
}

export function BookCrewFeeScreen({ requirementId, requestHref: requestHrefProp }: BookCrewFeeScreenProps) {
  const router = useRouter();
  const backHref = requestHrefProp ?? requestHref(requirementId);
  const rateQuery = useRateCardState(requirementId);
  const checkout = useStartBookingFeeCheckout();
  const completeOrOpenCheckout = useCompleteOrOpenCheckout();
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

  // Nothing is held and nothing confirmed: the request draws whatever is true now.
  const belongsOnRequest = state !== null && booking !== null && phase !== "offer_held" && phase !== "confirmed";
  useEffect(() => {
    if (belongsOnRequest) router.replace(backHref as never);
  }, [belongsOnRequest, backHref, router]);

  async function handOff(paymentAttemptId: string) {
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
        <View accessibilityLiveRegion="polite">
          <Text className="sr-only">Loading your booking</Text>
          <Skeleton className="h-40 w-full" />
        </View>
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
        <View className="mt-8 flex-row">
          <Link href={backHref as never} asChild>
            <Pressable accessibilityRole="button" className={buttonStyles({ variant: "ghost" })}>
              <Text className="text-sm font-semibold text-text-link">Back to this request</Text>
            </Pressable>
          </Link>
        </View>
      </Wrapper>
    );
  }

  const view = toBookingView(booking);
  const terms = toRateTermsView(view);
  const crewName = confirmedCrewName(state);
  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.push(backHref as never);
  };

  if (phase === "confirmed") {
    const bookingHref =
      state.engagement_id === null || state.engagement_id === undefined
        ? engagementListHref("lead_only")
        : engagementHref(state.engagement_id);
    return (
      <MobileScreen
        title="Confirm your crew"
        onBack={goBack}
        action={
          <Button block onPress={() => router.push(bookingHref as never)} className="h-[46px] rounded-[11px]">
            Open this booking
          </Button>
        }
      >
        <View className="items-center gap-1 pt-4">
          <Text className="text-3xl">✅</Text>
          <Text accessibilityRole="header" className="mt-1 text-center text-xl font-bold text-text">
            Your crew is confirmed
          </Text>
          <Text className="text-center text-sm text-text-secondary">{crewLineOf(view, null)}</Text>
        </View>
        <View className="mt-1 items-center">
          <RateTermsLink terms={terms} />
        </View>
      </MobileScreen>
    );
  }

  const moment = heldOfferMoment({
    feePhase: bookingFeePhase(state),
    canCheckOut: canCheckOutBookingFee(state),
    holdExpired: holdCountdown !== null && holdCountdown.isExpired,
  });
  const feeAttemptId = state.booking_fee?.payment_attempt_id ?? null;
  const refusalError = checkout.error ?? handoffError;

  return (
    <OfferHeldScreen
      title="Confirm your crew"
      booking={view}
      crewName={crewName}
      crewLine={crewLineOf(view, null)}
      terms={terms}
      moment={moment}
      canResumePendingFee={feeAttemptId !== null}
      isPaymentPending={checkout.isPending || isHandingOff}
      onPay={payBookingFee}
      onResumePending={() => {
        if (feeAttemptId !== null) void handOff(String(feeAttemptId));
      }}
      onBack={goBack}
      termsNotice={<AcceptanceNotice action="paying" documents={termsDocuments} />}
      payBox={feeBox.payBox}
      payText={feeBox.label(moment, view.bookingFeeLabel)}
      payDisabled={feeBox.funding === null}
      notice={
        // A refused checkout almost always means the hold moved on; the re-read already says so.
        isBookingFeeNotChargeable(refusalError)
          ? null
          : (feeAmountChangedNotice(refusalError) ?? (
              <AccessRefusal error={refusalError} attempting="pay the booking fee" />
            ))
      }
    />
  );
}

function Wrapper({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <View
      style={{
        paddingTop: Math.max(insets.top + 16, 32),
        paddingBottom: Math.max(insets.bottom + 24, 40),
        paddingHorizontal: 16,
      }}
      className="mx-auto w-full max-w-md"
    >
      {children}
    </View>
  );
}
