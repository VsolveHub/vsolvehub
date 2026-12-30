import { useMutation, useQueryClient } from "@tanstack/react-query";
import { COLOR_TOKENS, Badge, Button, Text, formatMoney } from "@vsolve/mobile-ui";
import { Calendar, CheckCircle2 } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";

import { isPaid } from "@vsolve/query/native";

import { PaymentTotals } from "@/features/payment/view/payment-totals";
import { formatStayBookingDate, type StayReservation } from "../model";
import { canCancelStayReservation, cancelStayReservation } from "../queries";

interface StayReservationCardProps {
  reservation: StayReservation;
}

export function StayReservationCard({ reservation }: StayReservationCardProps) {
  const qc = useQueryClient();
  const [confirming, setConfirming] = useState(false);

  const getBadgeTone = (): "success" | "warning" | "danger" | "neutral" => {
    switch (reservation.status) {
      case "CONFIRMED":
      case "CHECKED_IN":
      case "CHECKED_OUT":
        return "success";
      case "PAYMENT_PENDING":
        return "warning";
      case "CANCELLED":
      case "NO_SHOW":
        return "danger";
      default:
        return "neutral";
    }
  };

  const getLabel = () => {
    switch (reservation.status) {
      case "CONFIRMED":
        return "Confirmed";
      case "CHECKED_IN":
        return "Checked In";
      case "CHECKED_OUT":
        return "Checked Out";
      case "PAYMENT_PENDING":
        return "Payment Pending";
      case "CANCELLED":
        return "Cancelled";
      case "NO_SHOW":
        return "No Show";
      default:
        return (reservation.status ?? "Held").replace("_", " ");
    }
  };

  const cancellable = canCancelStayReservation(reservation.status);

  const cancel = useMutation({
    mutationFn: () => cancelStayReservation(reservation.id),
    onSuccess: () => {
      setConfirming(false);
      void qc.invalidateQueries({ queryKey: ["my-stay-reservations"] });
    },
  });

  const propertyTitle = reservation.property_title || "Stay Property";
  const unitName = reservation.unit_name || "Standard room";
  const guestCount = reservation.guest_count ?? 1;

  return (
    <View className="overflow-hidden rounded-card border border-line bg-surface p-5 shadow-xs">
      {/* Top Header */}
      <View className="gap-4">
        <View className="gap-1">
          <Badge tone={getBadgeTone()} className="self-start">
            <Text className="text-xs font-bold">
              {getLabel()}
            </Text>
          </Badge>

          <Text className="pt-1 text-lg font-bold text-text">
            {propertyTitle}
          </Text>

          <Text className="text-xs text-text-secondary">
            Room: <Text className="font-bold text-text">{unitName}</Text> ·{" "}
            {guestCount} Guest{guestCount === 1 ? "" : "s"}
          </Text>
        </View>

        {/* Stay price */}
        <View className="rounded-control border border-line/60 bg-surface-sunken p-3">
          <Text className="text-right text-xs text-text-secondary">Stay price</Text>
          <Text className="text-right text-lg font-extrabold text-action">
            {formatMoney(reservation.total_paise ?? 0)}
          </Text>
          <Text className="mt-0.5 text-right text-[11px] text-text-secondary">
            {reservation.nights ?? 1} night{(reservation.nights ?? 1) === 1 ? "" : "s"}
          </Text>
        </View>
      </View>

      {/* Dates Section */}
      <View className="mt-4 gap-3 border-t border-line/70 pt-4">
        <View className="flex-row items-center gap-1.5">
          <Calendar size={16} color={COLOR_TOKENS.action} />
          <Text className="text-xs text-text-secondary">
            Stay Window:{" "}
            <Text className="font-bold text-text">
              {formatStayBookingDate(reservation.check_in)}
            </Text>
            {reservation.check_out ? (
              <>
                {" to "}
                <Text className="font-bold text-text">
                  {formatStayBookingDate(reservation.check_out)}
                </Text>
              </>
            ) : null}
          </Text>
        </View>

        <View className="flex-row items-start gap-2">
          <CheckCircle2 size={16} color={COLOR_TOKENS.action} />
          <Text className="flex-1 text-xs text-text-secondary">
            Reserved:{" "}
            <Text className="font-medium text-text">
              {reservation.created_at ? formatStayBookingDate(reservation.created_at) : "Recent"}
            </Text>
          </Text>
        </View>
      </View>

      {isPaid(reservation.payment_summary) ? (
        <View className="mt-4 border-t border-line/70 pt-4">
          <PaymentTotals summary={reservation.payment_summary} />
        </View>
      ) : null}

      {/* Cancellation section */}
      {cancellable ? (
        <View className="mt-4 gap-2 border-t border-line/70 pt-4">
          {confirming ? (
            <View className="flex-row flex-wrap items-center gap-2">
              <Text className="w-full text-xs text-text-secondary">
                Cancel before check-in? If you have paid, everything you paid is returned.
              </Text>
              <View className="flex-row flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={cancel.isPending}
                  onPress={() => setConfirming(false)}
                  className="flex-1"
                >
                  Keep reservation
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  loading={cancel.isPending}
                  onPress={() => cancel.mutate()}
                  className="flex-1"
                >
                  {cancel.isPending ? "Cancelling…" : "Confirm cancel"}
                </Button>
              </View>
            </View>
          ) : (
            <Button size="sm" variant="secondary" onPress={() => setConfirming(true)}>
              Cancel reservation
            </Button>
          )}
          {cancel.isError ? <Text className="text-xs text-danger-text">{(cancel.error as Error).message}</Text> : null}
        </View>
      ) : null}
    </View>
  );
}
