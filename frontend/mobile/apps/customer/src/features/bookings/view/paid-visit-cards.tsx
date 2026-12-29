// Ported from frontend/apps/customer/features/bookings/view/paid-visit-cards.tsx
// The booking screen draws its own visit and payment cards (group-detail.tsx); the visit
// screen still uses this payment card.
import { Badge, Text, buttonStyles } from "@vsolve/mobile-ui";
import { visitPaymentBadge } from "@vsolve/query/native";
import { Link } from "expo-router";
import { Pressable, View } from "react-native";

import { useBookingRefunds } from "@/features/payment/refund-queries";
import { Money } from "@/features/payment/view/money";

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
  return (
    <View className="rounded-card border border-line bg-surface p-5 shadow-sm">
      <View className="flex-row items-center justify-between gap-2">
        <Text className="min-w-0 flex-1 text-xs font-semibold uppercase tracking-wide text-text-muted">
          Payment summary
        </Text>
        {badge !== null && badge.label !== "Paid" ? <Badge tone={badge.tone}>{badge.label}</Badge> : null}
      </View>
      <View className="mt-4 gap-2">
        {unit.lines.map((line) => (
          <PaymentLineRow key={line.id} line={line} />
        ))}
      </View>
      <View className="mt-4 flex-row justify-between border-t border-line pt-3">
        <Text className="text-sm font-semibold text-text">Visit total</Text>
        <Money value={unit.total} className="text-sm font-semibold tabular-nums text-text" />
      </View>
      <ReceiptLink groupId={groupId} orderId={orderId} />
    </View>
  );
}
