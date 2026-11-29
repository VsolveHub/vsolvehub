// Ported from frontend/apps/customer/features/crew/view/price-summary.tsx
import { Text, cn } from "@vsolve/mobile-ui";
import { View } from "react-native";

/**
 * What a crew booking costs, in three lines: the total, the booking fee, and the crew's money for
 * each day. Every figure is the server's; nothing is added up on the phone. The longer explanation
 * stays in Rate & terms.
 */

export interface PriceSummaryProps {
  totalLabel: string;
  bookingFeeLabel: string;
  /** The whole crew's money for one day. */
  leadDayReceiptLabel: string;
  headcount: number;
  days: number;
  /** "Booking fee" before booking; "Pay now" on the screen where it is paid. */
  feeLabel?: string;
  /** "6 people · 2 days" under the total, where nothing above already says it. */
  showSize?: boolean;
  /** The divider's colour: `line` on a plain card, `success-line` on the held offer. */
  tone?: "plain" | "success";
}

export function PriceSummary({
  totalLabel,
  bookingFeeLabel,
  leadDayReceiptLabel,
  headcount,
  days,
  feeLabel = "Booking fee",
  showSize = false,
  tone = "plain",
}: PriceSummaryProps) {
  return (
    <View>
      <View className="flex-row items-baseline justify-between gap-3">
        <Text className="text-sm font-semibold text-text">Total</Text>
        <Text className="text-xl font-extrabold tabular-nums text-text">{totalLabel}</Text>
      </View>
      {showSize ? <Text className="mt-0.5 text-sm text-text-secondary">{crewSize(headcount, days)}</Text> : null}

      <View className={cn("my-3 border-t", tone === "success" ? "border-success-line" : "border-line")} />

      <View className="gap-1.5">
        <PriceRow label={feeLabel} value={bookingFeeLabel} />
        <PriceRow label={days === 1 ? "To the crew" : "To the crew, each day"} value={leadDayReceiptLabel} />
      </View>
    </View>
  );
}

function PriceRow({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-row items-baseline justify-between gap-3">
      <Text className="text-sm text-text-secondary">{label}</Text>
      <Text className="text-sm font-semibold tabular-nums text-text">{value}</Text>
    </View>
  );
}

/** "6 people · 2 days". */
export function crewSize(headcount: number, days: number): string {
  return `${headcount} ${headcount === 1 ? "person" : "people"} · ${days} ${days === 1 ? "day" : "days"}`;
}
