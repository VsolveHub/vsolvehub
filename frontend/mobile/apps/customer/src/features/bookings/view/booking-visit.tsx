// Ported from frontend/apps/customer/features/bookings/view/booking-visit-screen.tsx
import { AppHeader, Screen } from "@vsolve/mobile-ui";
import { tracksRefunds } from "@vsolve/query/native";
import { useRouter } from "expo-router";
import { useState } from "react";

import { useBookingGroup } from "@/features/bookings/queries";
import { useBookingRefunds } from "@/features/payment/refund-queries";
import { canRespondToCompletion, useVisit } from "@/features/visit/queries";
import { VisitPanel } from "@/features/visit/view/visit-panel";
import { VisitStatusBadge, isVisitLate } from "@/features/visit/view/visit-status";

export function BookingVisit({ groupId, bookingId }: { groupId: string; bookingId: string }) {
  const router = useRouter();
  const groupQuery = useBookingGroup(groupId);
  const visitQuery = useVisit(bookingId);
  const refunds = useBookingRefunds(groupQuery.data);
  const [refreshing, setRefreshing] = useState(false);

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([
      groupQuery.refetch(),
      visitQuery.refetch(),
      ...(tracksRefunds(groupQuery.data) ? [refunds.refetch()] : []),
    ]);
    setRefreshing(false);
  };

  const group = groupQuery.data;
  const unitIndex =
    group?.units.findIndex((unit) => unit.booking_id === bookingId) ?? -1;
  const visitPosition = unitIndex >= 0 ? unitIndex + 1 : null;
  const visitTotal = group?.units.length ?? null;

  const visit = visitQuery.data;
  const heading =
    visit !== undefined && canRespondToCompletion(visit)
      ? "Confirm the work"
      : visitPosition !== null && visitTotal !== null && visitTotal > 1
      ? `Visit ${visitPosition} of ${visitTotal}`
      : "Your visit";

  return (
    <Screen
      scroll
      refreshing={refreshing}
      onRefresh={onRefresh}
      header={
        <AppHeader
          title={heading}
          backLabel="Back to booking"
          onBack={() => {
            if (router.canGoBack()) {
              router.back();
            } else {
              router.push(`/bookings/${groupId}` as never);
            }
          }}
        />
      }
    >
      {visitQuery.data ? (
        <VisitStatusBadge status={visitQuery.data.status} late={isVisitLate(visitQuery.data)} />
      ) : null}
      <VisitPanel bookingId={bookingId} groupId={groupId} />
    </Screen>
  );
}
