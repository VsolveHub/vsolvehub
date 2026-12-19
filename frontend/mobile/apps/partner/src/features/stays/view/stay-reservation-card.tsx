import { COLOR_TOKENS, Text, useT, formatMoney } from "@vsolve/mobile-ui";
import { ChevronRight, Phone } from "lucide-react-native";
import { Linking, Pressable, View } from "react-native";

import {
  type StayReservation,
  stayReservationStatusLabel,
  stayReservationTone,
} from "../model";
import { enquiryDate } from "./enquiries-ui";
import { Badge, Button, Card } from "./stays-controls";

export function StayReservationCard({
  reservation,
  onSelect,
  deciding,
  onDecision,
}: {
  reservation: StayReservation;
  deciding: boolean;
  onDecision: (action: "accept" | "decline") => void;
  onSelect: (reservation: StayReservation) => void;
}) {
  const t = useT();

  return (
    <Card padding="none" className="gap-3 p-3 shadow-sm">
      {reservation.space ? <Text className="font-semibold text-warning-text">{t("stays.reservation.sandbox")}</Text> : null}
      {reservation.status === "AWAITING_APPROVAL" && (
        <View className="gap-2 rounded-control bg-surface-sunken p-3">
          <Text>{t("stays.reservation.approval")}</Text>
          <View className="flex-row flex-wrap gap-2">
            <Button disabled={deciding} onPress={() => onDecision("accept")}>{t("stays.visits.accept")}</Button>
            <Button disabled={deciding} variant="outline" onPress={() => onDecision("decline")}>{t("stays.visits.decline")}</Button>
          </View>
        </View>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityHint={t("stays.bookings.view")}
        onPress={() => onSelect(reservation)}
        className="flex-row items-center gap-2"
      >
        <View className="min-w-0 flex-1 gap-0.5">
          <View className="flex-row flex-wrap items-center gap-2">
            <Text className="min-w-0 shrink text-base font-semibold text-navy-900">
              {reservation.guest_name || reservation.customer_name || t("stays.sheet.guest")}
            </Text>
            <Badge tone={stayReservationTone(reservation.status)}>
              {stayReservationStatusLabel(reservation.status, t)}
            </Badge>
          </View>
          <Text className="text-sm text-text-secondary">
            {reservation.property_title ?? t("stays.bookings.fallbackStay")} · {reservation.unit_name ?? t("stays.bookings.fallbackRoom")}
            {reservation.space ? [reservation.room_number, reservation.space_label].filter(Boolean).map(value => " \u00b7 " + value).join("") : ""}
          </Text>
          <Text className="text-sm text-text-secondary">
            {enquiryDate(reservation.check_in)} – {enquiryDate(reservation.check_out)}
            {typeof reservation.total_paise === "number" ? ` · ${formatMoney(reservation.total_paise)}` : ""}
          </Text>
        </View>
        <ChevronRight size={18} color={COLOR_TOKENS.textMuted} />
      </Pressable>

      {reservation.customer_phone ? (
        <View className="flex-row items-center justify-between gap-2 border-t border-line pt-3">
          <Text className="min-w-0 shrink text-sm text-text-secondary">{reservation.customer_phone}</Text>
          <Button size="sm" variant="outline" onPress={() => { void Linking.openURL(`tel:${reservation.customer_phone}`); }}>
            <Phone size={14} color={COLOR_TOKENS.text} />
            {t("stays.enquiries.call")}
          </Button>
        </View>
      ) : null}
    </Card>
  );
}
