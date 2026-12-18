// Ported from frontend/apps/customer/features/crew/view/mobile/offer-held-screen.tsx
import { Button, Text } from "@vsolve/mobile-ui";
import type { ReactNode } from "react";
import { View } from "react-native";

import { MobileScreen } from "@/features/booking/view/mobile-screen";
import type { BookingView, RateTermsView } from "../adapters";
import type { HeldOfferMoment } from "../model/held-offer";
import { ConfirmingPayment, HeldOfferCard, HoldEndedNotice } from "./held-offer";
import { RateTermsLink } from "./rate-terms-sheet";

/**
 * A3 · 2 — Crew found, pay to confirm.
 *
 * The third of the crew's whole-screen moments, beside waiting (`MatchingScreen`) and nobody free
 * (`NoCrewScreen`), and drawn the same way: the offer and its one button own the screen, with the
 * button docked at the bottom. `heldOfferMoment` decides what may be pressed — Pay only while the
 * hold is live, "continue" while a charge is in flight, and the plain truth once the hold ended.
 */

export interface OfferHeldScreenProps {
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
            onPress={onPay}
            disabled={payDisabled}
            loading={isPaymentPending}
            loadingLabel="Starting your payment"
            className="h-[46px] rounded-[11px]"
          >
            {payText}
          </Button>
        ) : undefined
      }
      reassurance={canPay ? "Not now — hold lapses, ₹0 charged" : undefined}
      reassurancePosition="below"
    >
      {notice}

      <View className="items-center gap-1 pt-4">
        <Text className="text-3xl">{moment === "ended" ? "⏳" : "✅"}</Text>
        <Text accessibilityRole="header" className="mt-1 text-center text-xl font-bold text-text">
          {moment === "ended" ? "The hold ended" : "Crew found"}
        </Text>
        <Text className="text-center text-sm text-text-secondary">{crewLine}</Text>
      </View>

      {moment === "ended" ? <HoldEndedNotice /> : <HeldOfferCard booking={booking} crewName={crewName} />}

      {canPay ? payBox : null}

      {moment === "confirming" ? (
        <ConfirmingPayment canResume={canResumePendingFee} isResuming={isPaymentPending} onResume={onResumePending} />
      ) : null}

      <View className="mt-1 items-center">
        <RateTermsLink terms={terms} />
      </View>

      {canPay ? termsNotice : null}

      {onCancel !== undefined ? (
        <Button block variant="ghost" onPress={onCancel} disabled={isCancelling}>
          Cancel request
        </Button>
      ) : null}
    </MobileScreen>
  );
}
