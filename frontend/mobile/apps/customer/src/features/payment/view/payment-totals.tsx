// Ported from frontend/apps/customer/features/payment/view/payment-totals.tsx
import {
  coinsLabel,
  countedPayments,
  duplicateNote,
  fundingRows,
  returnedRows,
  totalRows,
  type MoneyRow,
  type PaymentSummary,
} from "@vsolve/query/native";
import { Text } from "@vsolve/mobile-ui";
import { View } from "react-native";

import { Money } from "@/features/payment/view/money";

function Row({ row, currency }: { row: MoneyRow; currency: string }) {
  const amountClass = row.strong
    ? "text-lg font-extrabold tabular-nums text-text"
    : `text-sm tabular-nums ${row.minus ? "text-success-text" : "text-text"}`;
  return (
    <View className="flex-row items-baseline justify-between gap-3">
      <Text className={`min-w-0 flex-1 ${row.strong ? "text-base font-bold text-text" : "text-sm text-text-secondary"}`}>
        {row.label}
      </Text>
      <Text className={`shrink-0 ${amountClass}`}>
        {row.minus ? "−" : ""}
        <Money value={{ amount_paise: row.paise, currency }} className={amountClass} />
      </Text>
    </View>
  );
}

function Section({ title, rows, currency }: { title: string; rows: MoneyRow[]; currency: string }) {
  if (rows.length === 0) return null;
  return (
    <View className="gap-2 border-t border-line pt-3">
      <Text accessibilityRole="header" className="text-xs font-semibold uppercase tracking-wider text-text-muted">
        {title}
      </Text>
      {rows.map((row) => (
        <Row key={row.key} row={row} currency={currency} />
      ))}
    </View>
  );
}

/**
 * Bill total, coupon, Total paid, how it was paid and what came back, for anything a Customer has
 * paid for. Every figure is a field of the server's payment summary.
 *
 * Payments for additional work are named above the total, because the lines a screen lists above
 * this only cover what was booked first.
 */
export function PaymentTotals({
  summary,
  showsReturned = true,
}: {
  summary: PaymentSummary;
  /** False where a refund card on the same screen already says it. */
  showsReturned?: boolean;
}) {
  const { currency } = summary;
  const payments = countedPayments(summary);
  const extra = payments.length > 1 ? payments.slice(1) : [];
  const duplicate = duplicateNote(summary);
  const returned = showsReturned ? returnedRows(summary) : [];
  return (
    <View className="gap-3">
      <View className="gap-2">
        {extra.map((payment) => (
          <Row
            key={payment.id}
            row={{ key: payment.id, label: payment.label, paise: payment.bill_paise }}
            currency={currency}
          />
        ))}
        {totalRows(summary).map((row) => (
          <Row key={row.key} row={row} currency={currency} />
        ))}
      </View>
      <Section title="How you paid" rows={fundingRows(summary)} currency={currency} />
      <Section title="Returned to you" rows={returned} currency={currency} />
      {showsReturned && summary.coins_returned > 0 ? (
        <Text className="text-sm text-text-secondary">{`${coinsLabel(summary.coins_returned)} returned`}</Text>
      ) : null}
      {duplicate !== null ? (
        <Text className="rounded-xl bg-info-surface p-3 text-sm text-info-text">{duplicate}</Text>
      ) : null}
    </View>
  );
}
