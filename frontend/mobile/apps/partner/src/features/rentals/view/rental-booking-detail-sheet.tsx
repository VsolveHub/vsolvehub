import {
  Badge,
  Button,
  COLOR_TOKENS,
  Dialog,
  Text,
  Timeline,
  TimelineEvent,
  useT,
  formatMoney,
} from "@vsolve/mobile-ui";
import { Alert, Linking, ScrollView, View } from "react-native";
import { Calendar, Clock, Phone, User } from "lucide-react-native";
import { DeliverySection } from "./delivery-section";

import { canCancelBooking, getRentalBookingStatusBadge, type PartnerRentalBooking } from "../model";

export function RentalBookingDetailSheet({
  booking,
  open,
  onOpenChange,
  onHandover,
  onReturn,
  onReleaseDeposit,
  onDisputeDeposit,
  onCancelBooking,
}: {
  booking: PartnerRentalBooking | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onHandover: (booking: PartnerRentalBooking) => void;
  onReturn: (booking: PartnerRentalBooking) => void;
  onReleaseDeposit: (booking: PartnerRentalBooking) => void;
  onDisputeDeposit: (booking: PartnerRentalBooking) => void;
  onCancelBooking: (booking: PartnerRentalBooking) => void;
}) {
  const t = useT();
  if (!booking) return null;

  const badge = getRentalBookingStatusBadge(booking.status);
  const status = (booking.status ?? "").toUpperCase();
  const cancellable = canCancelBooking(status);

  // W-104: Booking lifecycle timeline milestones
  const timelineEvents: {
    title: string;
    timestamp: string;
    tone: "neutral" | "active" | "success" | "warning" | "danger";
    description: string;
  }[] = [];

  timelineEvents.push({
    title: "Booked",
    timestamp: booking.created_at || booking.start_date || "—",
    tone: "active",
    description: `Rental reservation created for ${booking.quantity ?? 1} unit(s).`,
  });

  if (status !== "PENDING_PAYMENT") {
    timelineEvents.push({
      title: "Confirmed",
      timestamp: booking.start_date || "—",
      tone: "success",
      description: "Booking confirmed and payment authorized.",
    });
  }

  if (status === "HANDOVER" || status === "HANDED_OVER") {
    timelineEvents.push({
      title: "Handover Active",
      timestamp: booking.handover_at || booking.start_date || "—",
      tone: "active",
      description: "Equipment handed over with customer PIN verification.",
    });
  } else if (status === "RETURNED" || status === "COMPLETED" || status === "DISPUTED") {
    timelineEvents.push({
      title: "Handed Over",
      timestamp: booking.handover_at || booking.start_date || "—",
      tone: "success",
      description: "Equipment was handed over to customer.",
    });
  } else if (status === "CONFIRMED") {
    timelineEvents.push({
      title: "Handover Pending",
      timestamp: booking.start_date || "—",
      tone: "neutral",
      description: "Awaiting customer pickup and PIN verification.",
    });
  }

  if (status === "RETURNED" || status === "COMPLETED") {
    timelineEvents.push({
      title: "Returned",
      timestamp: booking.return_at || booking.end_date || "—",
      tone: "success",
      description: "Equipment returned safely by customer.",
    });
  } else if (status === "DISPUTED") {
    timelineEvents.push({
      title: "Returned (Disputed)",
      timestamp: booking.return_at || booking.end_date || "—",
      tone: "warning",
      description: "Item returned with condition or deposit dispute.",
    });
  } else if (status === "HANDOVER" || status === "HANDED_OVER") {
    timelineEvents.push({
      title: "Return Due",
      timestamp: booking.end_date || "—",
      tone: "neutral",
      description: `Scheduled return by ${booking.end_date}.`,
    });
  }

  if (status === "CANCELLED") {
    timelineEvents.push({
      title: "Cancelled",
      timestamp: "—",
      tone: "danger",
      description: "Booking was cancelled.",
    });
  } else if (status === "DISPUTED") {
    timelineEvents.push({
      title: "Deposit Dispute in Review",
      timestamp: "—",
      tone: "warning",
      description: "Deposit held under operations dispute review.",
    });
  } else if (booking.deposit?.status === "RELEASED" || status === "COMPLETED") {
    timelineEvents.push({
      title: "Deposit Released & Completed",
      timestamp: "—",
      tone: "success",
      description: "Security deposit refunded. Rental complete.",
    });
  }

  const handleCall = () => {
    if (booking.customer_phone) {
      void Linking.openURL(`tel:${booking.customer_phone}`);
    } else {
      Alert.alert(t("screens.contactUnavailable"), t("screens.customerPhoneNumberIsNotAvailable"));
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={booking.asset?.title || "Booking Details"}
      description={`Order #${booking.booking_code || booking.id.slice(0, 8).toUpperCase()}`}
    >
      <ScrollView className="max-h-[75vh]" contentContainerClassName="gap-4 py-2" showsVerticalScrollIndicator={false}>
        <View className="flex-row items-center justify-between border-b border-line/60 pb-3">
          <Text className="text-xs font-semibold text-text-muted">{t("screens.currentLifecycle")}</Text>
          <Badge tone={badge.tone}>{badge.label}</Badge>
        </View>

        {/* Customer Info Card */}
        <View className="gap-2 rounded-2xl border border-line bg-surface p-3.5">
          <Text className="text-xs font-bold uppercase tracking-wider text-text-secondary">
            {t("screens.renterDetails")}
          </Text>
          <View className="flex-row items-center justify-between gap-3">
            <View className="flex-1 min-w-0 flex-col gap-0.5">
              <View className="flex-row items-center gap-2">
                <User size={15} color={COLOR_TOKENS.text} />
                <Text className="flex-1 text-sm font-bold text-navy-900">
                  {booking.customer_name || "Customer"}
                </Text>
              </View>
              {booking.customer_phone ? (
                <Text className="pl-6 text-xs font-medium text-text-secondary">
                  {booking.customer_phone}
                </Text>
              ) : null}
            </View>
            {booking.customer_phone ? (
              <Button
                variant="secondary"
                size="sm"
                onPress={handleCall}
                className="h-8 shrink-0 flex-row items-center gap-1.5 px-3"
              >
                <Phone size={12} color={COLOR_TOKENS.action} />
                <Text className="text-xs font-semibold text-white">{t("rentals.home.call")}</Text>
              </Button>
            ) : null}
          </View>
        </View>

        {/* Delivery Transport Request Section */}
        {booking.transport ? <DeliverySection booking={booking} /> : null}

        {/* Schedule */}
        <View className="gap-2 rounded-2xl border border-line bg-canvas p-3.5">
          <Text className="text-xs font-bold uppercase tracking-wider text-text-secondary">
            {t("screens.scheduleUnits")}
          </Text>
          <View className="flex-row items-center gap-2">
            <Calendar size={14} color={COLOR_TOKENS.textMuted} />
            <Text className="text-xs text-text-secondary">
              {t("screens.period")}{" "}<Text className="font-bold text-navy-900">{booking.start_date} → {booking.end_date}</Text>
            </Text>
          </View>
          <View className="flex-row items-center gap-2">
            <Clock size={14} color={COLOR_TOKENS.textMuted} />
            <Text className="text-xs text-text-secondary">
              {t("screens.units")}{" "}<Text className="font-bold text-navy-900">{booking.quantity ?? 1} {t("screens.unitS")}</Text>
            </Text>
          </View>
          {booking.notes ? (
            <Text className="mt-1 text-xs italic text-text-muted">
              {t("screens.notes", { notes: booking.notes })}</Text>
          ) : null}
        </View>

        {/* Financial Breakdown */}
        <View className="gap-2 rounded-2xl border border-line bg-surface p-3.5">
          <Text className="text-xs font-bold uppercase tracking-wider text-text-secondary">
            {t("screens.financials")}
          </Text>
          <View className="flex-row justify-between">
            <Text className="text-xs text-text-secondary">{t("screens.rentalCharges")}</Text>
            <Text className="text-xs font-bold text-navy-900 tabular-nums">
              {formatMoney(booking.price_paise ?? 0)}
            </Text>
          </View>
          {(booking.transport_paise ?? 0) > 0 ? (
            <View className="flex-row justify-between gap-3">
              <Text className="flex-1 text-xs text-text-secondary">
                {t("rentals.sheet.transport", { percent: booking.transport_fee_percent ?? 0 })}
              </Text>
              <Text className="text-xs font-bold text-navy-900 tabular-nums">
                {formatMoney(booking.transport_paise ?? 0)}
              </Text>
            </View>
          ) : null}
          <View className="flex-row justify-between gap-3">
            <Text className="flex-1 text-xs font-bold text-text">{t("rentals.sheet.youReceive")}</Text>
            {/* The platform fee is the customer's. Only the platform's share of transport comes off. */}
            <Text className="text-xs font-bold text-navy-900 tabular-nums">
              {formatMoney(
                (booking.price_paise ?? 0) +
                  (booking.transport_paise ?? 0) -
                  (booking.transport_fee_paise ?? 0),
              )}
            </Text>
          </View>
          <View className="flex-row justify-between">
            <Text className="text-xs text-text-secondary">{t("screens.securityDeposit")}</Text>
            <Text className="text-xs font-bold text-success-text tabular-nums">
              {formatMoney(booking.deposit?.amount_paise ?? booking.deposit_paise ?? 0)}
            </Text>
          </View>
          <View className="flex-row justify-between">
            <Text className="text-xs text-text-secondary">{t("screens.depositStatus")}</Text>
            <Text className="text-xs font-bold text-navy-900">
              {booking.deposit?.status || "HELD"}
            </Text>
          </View>

          {/* W-093: Invoice Notice */}
          <View className="mt-2 rounded-xl border border-dashed border-line bg-surface-muted p-3">
            <Text className="text-xs font-bold uppercase tracking-wider text-text-muted">
              {t("workspaces.invoice.title")}
            </Text>
            <Text className="mt-1 text-xs leading-relaxed text-text-secondary">
              {t("workspaces.invoice.notShared")}
            </Text>
          </View>
        </View>

        {/* W-104: Booking Lifecycle Timeline */}
        <View className="gap-2.5 rounded-2xl border border-line bg-canvas p-3.5">
          <Text className="text-xs font-bold uppercase tracking-wider text-text-secondary">
            {t("screens.lifecycleTimeline")}
          </Text>
          <Timeline label={t("screens.rentalBookingMilestoneHistory")}>
            {timelineEvents.map((evt, idx) => (
              <TimelineEvent
                key={`${evt.title}-${idx}`}
                title={evt.title}
                timestamp={evt.timestamp}
                tone={evt.tone}
              >
                <Text className="text-xs text-text-secondary">{evt.description}</Text>
              </TimelineEvent>
            ))}
          </Timeline>
        </View>

        {/* Action Controls */}
        <View className="gap-2 pt-2">
          {status === "CONFIRMED" ? (
            <Button
              variant="primary"
              onPress={() => {
                onOpenChange(false);
                onHandover(booking);
              }}
              className="w-full py-2.5"
            >
              <Text className="font-bold text-white">{t("screens.confirmHandoverRequiresPin")}</Text>
            </Button>
          ) : null}

          {status === "HANDOVER" || status === "HANDED_OVER" ? (
            <Button
              variant="primary"
              onPress={() => {
                onOpenChange(false);
                onReturn(booking);
              }}
              className="w-full py-2.5"
            >
              <Text className="font-bold text-white">{t("screens.confirmReturn")}</Text>
            </Button>
          ) : null}

          {status === "RETURNED" ? (
            <View className="flex-row gap-2">
              <Button
                variant="outline"
                onPress={() => {
                  onOpenChange(false);
                  onDisputeDeposit(booking);
                }}
                className="flex-1 py-2.5"
              >
                <Text className="font-bold text-danger-text">{t("screens.claimDamage")}</Text>
              </Button>
              <Button
                variant="primary"
                onPress={() => {
                  onOpenChange(false);
                  onReleaseDeposit(booking);
                }}
                className="flex-1 py-2.5"
              >
                <Text className="font-bold text-white">{t("screens.releaseDeposit")}</Text>
              </Button>
            </View>
          ) : null}

          {cancellable ? (
            <Button
              variant="outline"
              onPress={() => {
                onOpenChange(false);
                onCancelBooking(booking);
              }}
              className="w-full py-2.5"
            >
              <Text className="font-semibold text-text-secondary">{t("screens.cancelBooking")}</Text>
            </Button>
          ) : null}
        </View>
      </ScrollView>
    </Dialog>
  );
}
