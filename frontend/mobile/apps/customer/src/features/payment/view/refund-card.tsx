// Ported from frontend/apps/customer/features/payment/view/refund-card.tsx
import { Button, COLOR_TOKENS, ErrorState, Skeleton, Text } from "@vsolve/mobile-ui";
import {
  isRefundMoving,
  refundView,
  refundsToShow,
  tracksRefunds,
  type RefundDetail,
  type RefundRow,
  type RefundView,
} from "@vsolve/query/native";
import { CheckCircle2, Clock, Info, TriangleAlert } from "lucide-react-native";
import type { ReactNode } from "react";
import { View } from "react-native";

import { bookingTitle } from "@/features/bookings/model/booking-phase";
import type { BookingGroup } from "@/features/bookings/queries";
import { formatBookingDate } from "@/features/bookings/view/booking-format";

import { useBookingRefunds } from "../refund-queries";
import { Money } from "./money";
import { ReferenceRow } from "./reference-row";

/**
 * Where the Customer's money is, on the booking screen, the visit screen and the receipt.
 *
 * It appears by itself once a visit has something to say. The words come from `refundView`, which
 * the website uses too, and every amount is the server's.
 */

const MARKS: Record<RefundView["tone"], { icon: ReactNode; className: string }> = {
  success: { icon: <CheckCircle2 size={20} color={COLOR_TOKENS.successText} />, className: "bg-success-surface" },
  warning: { icon: <TriangleAlert size={20} color={COLOR_TOKENS.warningText} />, className: "bg-warning-surface" },
  info: { icon: <Clock size={20} color={COLOR_TOKENS.infoText} />, className: "bg-info-surface" },
  neutral: { icon: <Info size={20} color={COLOR_TOKENS.textSecondary} />, className: "bg-surface-sunken" },
};

function RowValue({ row }: { row: RefundRow }) {
  if (row.kind === "money") {
    return (
      <Money
        value={row.value}
        className={
          row.strong
            ? "shrink-0 text-right text-lg font-bold tabular-nums text-text"
            : "shrink-0 text-right text-sm font-medium tabular-nums text-text"
        }
      />
    );
  }
  return (
    <Text className="min-w-0 flex-1 text-right text-sm font-medium text-text">
      {row.kind === "date" ? formatBookingDate(row.value) : row.value}
    </Text>
  );
}

function RefundBlock({
  detail,
  visitLabel,
  first,
}: {
  detail: RefundDetail;
  visitLabel: string | null;
  first: boolean;
}) {
  const view = refundView(detail);
  const mark = MARKS[view.tone];
  return (
    <View className={first ? "gap-4" : "mt-4 gap-4 border-t border-line pt-4"}>
      <View className="flex-row items-start gap-3" accessibilityLiveRegion="polite">
        <View className={`h-10 w-10 shrink-0 items-center justify-center rounded-full ${mark.className}`}>
          {mark.icon}
        </View>
        <View className="min-w-0 flex-1">
          {visitLabel === null ? null : (
            <Text className="text-xs font-semibold text-text-muted">{visitLabel}</Text>
          )}
          <Text accessibilityRole="header" className="text-base font-bold text-text">
            {view.title}
          </Text>
          <Text className="mt-0.5 text-sm leading-6 text-text-secondary">{view.message}</Text>
        </View>
      </View>
      {view.rows.length > 0 ? (
        <View className="gap-2">
          {view.rows.map((row) => (
            <View key={row.key} className="flex-row items-start justify-between gap-4">
              <Text
                className={
                  row.kind === "money"
                    ? row.strong
                      ? "min-w-0 flex-1 text-sm font-semibold text-text"
                      : "min-w-0 flex-1 text-sm text-text-secondary"
                    : "min-w-0 shrink text-sm text-text-secondary"
                }
              >
                {row.label}
              </Text>
              <RowValue row={row} />
            </View>
          ))}
        </View>
      ) : null}
      {view.references.length > 0 ? (
        <View className="gap-2 border-t border-line pt-3">
          {view.references.map((reference) => (
            <ReferenceRow key={reference.refund_id} label="Refund ID" value={reference.refund_id} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** Pass `unitId` to show one visit only. Shows nothing when there is nothing to say. */
export function RefundCard({ group, unitId }: { group: BookingGroup; unitId?: string }) {
  const refunds = useBookingRefunds(group);
  if (!tracksRefunds(group)) return null;

  const units = unitId === undefined ? group.units : group.units.filter((unit) => unit.id === unitId);
  // Only a paid visit that was cancelled is owed an answer. Any other read can fail quietly.
  const isOwedAnswer = group.order_id !== null && units.some((unit) => unit.booking_status === "CANCELLED");

  if (refunds.isError) {
    return isOwedAnswer ? (
      <ErrorState
        severity="warning"
        title="We could not load your refund details"
        message="Your refund is not affected. Check your connection and try again."
        actionLabel="Try again"
        onAction={() => void refunds.refetch()}
      />
    ) : null;
  }
  if (refunds.summary === undefined) {
    return isOwedAnswer ? <Skeleton className="h-40 w-full rounded-2xl" /> : null;
  }

  const details = refundsToShow(refunds.summary, unitId);
  if (details.length === 0) return null;

  function visitLabel(detail: RefundDetail): string | null {
    const index = group.units.findIndex((unit) => unit.id === detail.fulfilment_unit_id);
    const unit = group.units[index];
    if (unitId !== undefined || group.units.length < 2 || unit === undefined) return null;
    return `Visit ${index + 1} · ${bookingTitle({ units: [unit] })}`;
  }

  return (
    <View className="rounded-2xl border border-line bg-surface p-4 shadow-xs">
      {details.map((detail, index) => (
        <RefundBlock
          key={detail.fulfilment_unit_id ?? "unassigned"}
          detail={detail}
          visitLabel={visitLabel(detail)}
          first={index === 0}
        />
      ))}
      {isRefundMoving(refunds.summary) ? (
        <View className="mt-4 flex-row">
          <Button
            variant="outline"
            size="sm"
            onPress={() => void refunds.refetch()}
            loading={refunds.isFetching}
            loadingLabel="Checking"
          >
            Refresh
          </Button>
        </View>
      ) : null}
    </View>
  );
}
