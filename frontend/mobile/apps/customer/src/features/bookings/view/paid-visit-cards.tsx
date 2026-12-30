// Ported from frontend/apps/customer/features/bookings/view/paid-visit-cards.tsx
// The booking screen draws its own visit and payment cards (group-detail.tsx); the visit
// screen still uses this payment card.
import { Badge, Text, buttonStyles } from "@vsolve/mobile-ui";
import { isPaid, paidWith, visitPaymentBadge } from "@vsolve/query/native";
import { Link } from "expo-router";
import { Pressable, View } from "react-native";

import { useBookingRefunds } from "@/features/payment/refund-queries";
import { Money } from "@/features/payment/view/money";
import { PaymentTotals } from "@/features/payment/view/payment-totals";

import type { BookingGroup, FulfilmentUnit } from "../queries";
import { linePresentationLabel } from "./booking-format";

function PaymentLineRow({ line }: { line: FulfilmentUnit["lines"][number] }) {
  return (
    <View className="flex-row justify-between gap-3">
      <Text className="text-sm text-text-secondary">
        {linePresentationLabel(line)}
        {line.kind === "SERVICE" && line.quantity > 1 ? ` × ${line.quantity}` : ""}
      </Text>
      <Money value={line.amount} className="shrink-0 text-sm tabular-nums text-text" />
    </View>
  );
}

function ReceiptLink({ groupId, orderId }: { groupId: string; orderId: string | null }) {
  if (orderId === null) return null;
  return (
    <Link href={`/bookings/${groupId}/receipt`} asChild>
      <Pressable className={buttonStyles({ variant: "outline", className: "mt-5 w-full justify-center" })}>
        <Text className="text-sm font-semibold text-text">View your receipt</Text>
      </Pressable>
    </Link>
  );
}

/**
 * Payment summary for one paid visit. The payment covers the whole booking, so a visit that was
 * booked with others shows its own price and where the payment is.
 */
export function PaidVisitPaymentCard({
  unit,
  group,
  groupId,
  orderId,
}: {
  unit: FulfilmentUnit;
  group: BookingGroup | null;
  groupId: string;
  orderId: string | null;
}) {
  const badge = visitPaymentBadge(unit, group, useBookingRefunds(group));
  const summary = group?.payment_summary;
  const ownPayment = group?.units.length === 1 && isPaid(summary) ? summary : null;
  return (
    <View className="rounded-card border border-line bg-surface p-5 shadow-sm">
      <View className="flex-row items-center justify-between gap-2">
        <Text className="min-w-0 flex-1 text-xs font-semibold uppercase tracking-wide text-text-muted">
          Payment summary
        </Text>
        {badge !== null && badge.label !== "Paid" ? <Badge tone={badge.tone}>{badge.label}</Badge> : null}
      </View>
      {ownPayment !== null ? (
        <Text className="mt-0.5 text-xs text-text-secondary">{paidWith(ownPayment)}</Text>
      ) : null}
      <View className="mt-4 gap-2">
        {unit.lines
          .filter((line) => line.amount.amount_paise > 0 || line.kind === "SERVICE")
          .map((line) => (
          <PaymentLineRow key={line.id} line={line} />
        ))}
      </View>
      <View className="mt-4 border-t border-line pt-3">
        {ownPayment !== null ? (
          <PaymentTotals summary={ownPayment} showsReturned={false} />
        ) : (
          <>
            <View className="flex-row items-baseline justify-between gap-3">
              <Text className="text-base font-bold text-text">Visit price</Text>
              <Money value={unit.total} className="text-lg font-extrabold tabular-nums text-text" />
            </View>
            {group !== null ? (
              <View className="mt-1">
                <Text className="text-xs text-text-secondary">Paid together with your other visits.</Text>
                <Link href={`/bookings/${groupId}`} asChild>
                  <Pressable accessibilityRole="link" className="min-h-11 justify-center self-start">
                    <Text className="text-sm font-semibold text-text-link">See the whole payment</Text>
                  </Pressable>
                </Link>
              </View>
            ) : null}
          </>
        )}
      </View>
      <ReceiptLink groupId={groupId} orderId={orderId} />
      <Text className="mt-3 text-xs text-text-secondary">Refunds follow the cancellation policy.</Text>
    </View>
  );
}
