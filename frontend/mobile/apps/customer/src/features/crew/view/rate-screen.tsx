// Ported from frontend/apps/customer/features/crew/view/mobile/rate-screen.tsx
import { Button, Spinner, Text } from "@vsolve/mobile-ui";
import type { ReactNode } from "react";
import { View } from "react-native";

import { MobileScreen } from "@/features/booking/view/mobile-screen";

import { toRateTermsView, type RateDisclosureView } from "../adapters";
import { PriceSummary } from "./price-summary";
import { RateTermsLink } from "./rate-terms-sheet";

/** Crew · last — our published rate for this, and "Book — pay the fee when accepted". */
export interface RateScreenProps {
  rate: RateDisclosureView | null;
  isStale?: boolean;
  onBack: () => void;
  onBook: () => void;
  isBooking: boolean;
  notice?: ReactNode;
  unavailable?: ReactNode;
  summary?: ReactNode;
}

export function RateScreen({
  rate,
  isStale = false,
  onBack,
  onBook,
  isBooking,
  notice,
  unavailable,
  summary,
}: RateScreenProps) {
  return (
    <MobileScreen
      title="Our rate for this"
      onBack={onBack}
      step="Step 3 of 3"
      action={
        unavailable === undefined && rate !== null ? (
          <Button
            block
            onPress={onBook}
            loading={isBooking}
            loadingLabel="Booking your crew"
            className="h-[50px] rounded-[11px]"
          >
            {`Book — pay ${rate.bookingFeeLabel} when accepted`}
          </Button>
        ) : undefined
      }
    >
      <View className="gap-3">
        {notice}

        {unavailable !== undefined ? (
          unavailable
        ) : rate === null ? (
          // As on web: being worked out. The caller passes `unavailable` for
          // every settled answer without a price, so this is a read in flight.
          <View
            accessibilityRole="progressbar"
            accessibilityLabel="Working out your live rate"
            className="items-center gap-3 py-16"
          >
            <Spinner size="lg" />
            <Text className="text-sm font-medium text-text-secondary">
              Working out your live rate…
            </Text>
          </View>
        ) : (
          <View className="gap-3" accessibilityState={{ busy: isStale }}>
            {summary}

            <View className="rounded-2xl border border-line bg-surface p-4">
              <PriceSummary
                totalLabel={rate.totalLabel}
                bookingFeeLabel={rate.bookingFeeLabel}
                leadDayReceiptLabel={rate.leadDayReceiptLabel}
                headcount={rate.headcount}
                days={rate.days}
                showSize
              />
            </View>

            <RateTermsLink terms={toRateTermsView(rate)} />
          </View>
        )}
      </View>
    </MobileScreen>
  );
}
