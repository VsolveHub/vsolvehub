import { Badge, Button, Card, COLOR_TOKENS, Text, useT } from "@vsolve/mobile-ui";
import { Alert, Linking, Pressable, View } from "react-native";
import { Calendar, ChevronRight, Phone, User } from "lucide-react-native";

import {
  formatPaise,
  getRentalBookingStatusBadge,
  type PartnerRentalBooking,
} from "../model";

export function RentalBookingCard({
  booking,
  onHandover: _onHandover,
  onReturn: _onReturn,
  onReleaseDeposit: _onReleaseDeposit,
  onDisputeDeposit: _onDisputeDeposit,
  onCancelBooking: _onCancelBooking,
  onViewDetails,
}: {
  booking: PartnerRentalBooking;
  onHandover?: (booking: PartnerRentalBooking) => void;
  onReturn?: (booking: PartnerRentalBooking) => void;
  onReleaseDeposit?: (booking: PartnerRentalBooking) => void;
  onDisputeDeposit?: (booking: PartnerRentalBooking) => void;
  onCancelBooking?: (booking: PartnerRentalBooking) => void;
  onViewDetails?: (booking: PartnerRentalBooking) => void;
}) {
  const t = useT();
  const badge = getRentalBookingStatusBadge(booking.status);

  const handleCall = () => {
    if (booking.customer_phone) {
      void Linking.openURL(`tel:${booking.customer_phone}`);
    } else {
      Alert.alert(t("screens.contactUnavailable"), t("screens.customerPhoneNumberIsNotAvailable"));
    }
  };

  return (
    <Pressable
      accessibilityLabel={`Booking #${booking.booking_code || booking.id.slice(0, 8)}, ${booking.asset?.title || "Rental Equipment"}`}
      onPress={() => onViewDetails?.(booking)}
      className="active:scale-[0.99]"
    >
      <Card padding="md" className="border border-line bg-surface shadow-sm active:border-line-strong active:shadow-raised">
        <View className="border-b border-line/60 pb-3">
          <View className="flex-row items-center justify-between gap-2">
            <Text className="text-xs font-semibold text-text-muted">
              {t("screens.order")}{booking.booking_code || booking.id.slice(0, 8).toUpperCase()}
            </Text>
            <Badge tone={badge.tone}>{badge.label}</Badge>
          </View>
          <Text className="mt-1.5 text-base font-bold text-text">
            {booking.asset?.title || "Rental Equipment"}
          </Text>
        </View>

        <View className="mt-3 flex-col gap-2">
          <View className="flex-row items-center justify-between">
            <View className="flex-row items-center gap-2">
              <User size={14} color={COLOR_TOKENS.textMuted} />
              <Text className="text-sm font-medium text-text">
                {booking.customer_name || "Customer"}
              </Text>
            </View>

            {booking.customer_phone ? (
              <Button
                variant="secondary"
                size="sm"
                onPress={handleCall}
                className="h-8 flex-row items-center gap-1.5 px-3"
              >
                <Phone size={12} color={COLOR_TOKENS.action} />
                <Text className="text-xs font-semibold text-white">{t("screens.callRenter")}</Text>
              </Button>
            ) : null}
          </View>

          <View className="flex-row items-center gap-2">
            <Calendar size={14} color={COLOR_TOKENS.textMuted} />
            <Text className="text-xs text-text-muted">
              {booking.start_date} → {booking.end_date} ({booking.quantity ?? 1} {t("screens.unit")}
            </Text>
          </View>
        </View>

        <View className="mt-3.5 flex-row items-center justify-between rounded-lg bg-surface-muted p-2.5">
          <View>
            <Text className="text-xs text-text-muted">{t("screens.totalRent")}</Text>
            <Text className="text-sm font-bold text-text tabular-nums">
              {formatPaise((booking.price_paise ?? 0) + (booking.platform_fee_paise ?? 0))}
            </Text>
          </View>

          <View className="items-end">
            <Text className="text-xs text-text-muted">{t("screens.securityDeposit")}</Text>
            <Text className="text-sm font-bold text-success-text tabular-nums">
              {formatPaise(booking.deposit?.amount_paise ?? booking.deposit_paise ?? 0)}
            </Text>
          </View>
        </View>

        {/* Action Footer */}
        <View className="mt-3.5 border-t border-line/60 pt-3">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("screens.viewBookingDetails")}
            onPress={() => onViewDetails?.(booking)}
            className="min-h-10 w-full flex-row items-center justify-center gap-1.5 rounded-xl border border-line bg-surface active:bg-surface-sunken"
          >
            <Text className="text-xs font-bold text-navy-900">{t("rentals.bookings.viewBooking")}</Text>
            <ChevronRight size={14} color="#00112e" />
          </Pressable>
        </View>
      </Card>
    </Pressable>
  );
}
