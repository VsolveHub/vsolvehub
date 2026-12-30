// Ported from frontend/apps/customer/features/crew/view/held-offer.tsx
import { Badge, Button, Text } from "@vsolve/mobile-ui";
import { useServerCountdown } from "@vsolve/query/native";
import type { ReactNode } from "react";
import { View } from "react-native";

import type { BookingView } from "../adapters";
import type { HeldOfferMoment } from "../model/held-offer";
import { PriceSummary } from "./price-summary";

/**
 * The held crew offer, drawn the same way wherever it appears: `HeldOfferCard` only while somebody
 * is holding the job, `HoldEndedNotice` when they are not, and `HeldOfferPanel` with its one
 * control. Which of them shows is `heldOfferMoment`'s call.
 */

export function HeldOfferCard({ booking, crewName }: { booking: BookingView; crewName: string | null }) {
  const countdown = useServerCountdown(booking.holdExpiresAt);

  return (
    <View className="rounded-card border border-success-line bg-success-surface p-4">
      <View className="flex-row flex-wrap items-start justify-between gap-2">
        <Text className="font-semibold text-text">{crewName ?? "A supervisor accepted"}</Text>
        {countdown !== null && !countdown.isExpired ? (
          <Badge tone="success">
            {`Holding ${booking.headcount === 1 ? "1 person" : `${booking.headcount} people`} ${countdown.display}`}
          </Badge>
        ) : (
          <Badge tone="success">Holding it for you</Badge>
        )}
      </View>

      <View className="mt-3 border-t border-success-line pt-3">
        <PriceSummary
          totalLabel={booking.totalLabel}
          bookingFeeLabel={booking.bookingFeeLabel}
          leadDayReceiptLabel={booking.leadDayReceiptLabel}
          headcount={booking.headcount}
          days={booking.days}
          feeLabel="Booking fee"
          tone="success"
        />
      </View>
    </View>
  );
}

/** The hold ran out. Said plainly, with the one fact that matters: nothing was charged. */
export function HoldEndedNotice() {
  return (
    <View
      accessibilityLiveRegion="polite"
      className="rounded-card border border-warning-line bg-warning-surface p-4"
    >
      <Text className="font-semibold text-text">Nobody is holding this job any more</Text>
      <Text className="mt-1 text-sm leading-6 text-text-secondary">
        The hold ran out, so there is nothing to pay for right now. If any payment was taken, it will be returned. We are
        still looking for a crew at the same published rate.
      </Text>
    </View>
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
    <View>
      <Text accessibilityLiveRegion="polite" className="text-sm leading-6 text-text">
        Confirming your payment… don’t pay again.
      </Text>
      {canResume ? (
        <View className="mt-2 flex-row">
          <Button variant="secondary" onPress={onResume} loading={isResuming} loadingLabel="Opening payment">
            Continue payment
          </Button>
        </View>
      ) : null}
    </View>
  );
}

/** The held offer as one block with its control, for the panel presentation. */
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
    <View className="gap-3">
      <HeldOfferCard booking={booking} crewName={crewName} />
      {moment === "confirming" ? (
        <ConfirmingPayment canResume={canResumePendingFee} isResuming={isPaymentPending} onResume={onResumePending} />
      ) : (
        <View>
          {payBox}
          <View className="mt-3 flex-row">
            <Button onPress={onPay} disabled={payDisabled} loading={isPaymentPending} loadingLabel="Starting your payment">
              {payText}
            </Button>
          </View>
          <Text className="mt-2 text-xs leading-5 text-text-secondary">Not now — hold lapses, ₹0 charged</Text>
          {termsNotice ? <View className="mt-2">{termsNotice}</View> : null}
        </View>
      )}
    </View>
  );
}
