// Ported from frontend/apps/customer/features/rentals/view/rental-money.tsx
import { isPaid } from "@vsolve/query/native";
import { Text, formatMoney } from "@vsolve/mobile-ui";
import { View } from "react-native";

import { PaymentTotals } from "@/features/payment/view/payment-totals";
import type { RentalBooking } from "../model";

/** The bill of one rental, line by line, and once it is paid what was really paid and returned. */
export function RentalMoney({ booking }: { booking: RentalBooking }) {
  const summary = booking.payment_summary;
  return (
    <View className="mt-3 gap-2 rounded-xl border border-line bg-surface-sunken p-3.5">
      {booking.price_lines.map((line) => (
        <View key={line.code} className="flex-row justify-between gap-3">
          <Text className="min-w-0 flex-1 text-sm text-text-secondary">{line.label}</Text>
          <Text className="shrink-0 text-sm tabular-nums text-text">{formatMoney(line.amount_paise)}</Text>
        </View>
      ))}
      {isPaid(summary) ? (
        <PaymentTotals summary={summary} />
      ) : (
        <View className="flex-row justify-between gap-3 border-t border-line pt-2">
          <Text className="min-w-0 flex-1 text-sm font-bold text-text">
            {booking.status === "AWAITING_TRANSPORT_QUOTE" ? "Total before transport" : "Total"}
          </Text>
          <Text className="shrink-0 text-sm font-bold tabular-nums text-text">
            {formatMoney(booking.amount_due_paise)}
          </Text>
        </View>
      )}
    </View>
  );
}
