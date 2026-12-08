import { useMutation, useQueryClient } from "@tanstack/react-query";
import { COLOR_TOKENS, Badge, Button, Text } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { Building2, Calendar, Clock, MessageSquare, Phone, Wallet } from "lucide-react-native";
import { useState } from "react";
import { Linking, Pressable, View } from "react-native";

import {
  formatPaise,
  formatPhone,
  formatStayBookingDate,
  DIRECT_PAYMENT_NOTE,
  getEnquiryStatusBadge,
  pricePeriodOf,
  stayLengthLabel,
  type StayEnquiry,
} from "../model";
import { canCancelStayEnquiry, cancelStayEnquiry } from "../queries";

interface StayEnquiryCardProps {
  enquiry: StayEnquiry;
}

export function StayEnquiryCard({ enquiry }: StayEnquiryCardProps) {
  const qc = useQueryClient();
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const statusInfo = getEnquiryStatusBadge(enquiry.status);
  const cancellable = canCancelStayEnquiry(enquiry.status);
  const hostPhone = enquiry.host_phone;
  const hostName = enquiry.host_name;
  const propertySlug = enquiry.property_slug;
  const period = pricePeriodOf(enquiry.price_period);
  const propertyTitle = enquiry.property_title || "Stay Property";
  const unitName = enquiry.unit_name || "Standard room";
  const guestCount = enquiry.guest_count ?? 1;
  const duration = enquiry.stay_length
    ? stayLengthLabel(enquiry.stay_length, period)
    : `${enquiry.nights ?? 1} ${(enquiry.nights ?? 1) === 1 ? "night" : "nights"}`;

  const cancel = useMutation({
    mutationFn: () => cancelStayEnquiry(enquiry.id),
    onSuccess: () => {
      setConfirming(false);
      void qc.invalidateQueries({ queryKey: ["my-stay-enquiries"] });
    },
  });

  return (
    <View className="overflow-hidden rounded-card border border-line bg-surface p-5 shadow-xs">
      <View className="gap-4">
        <View className="gap-1">
          <Badge tone={statusInfo.tone} className="self-start">
            <Text className="text-xs font-bold">{statusInfo.label}</Text>
          </Badge>
          <Text className="pt-1 text-lg font-bold text-text">{propertyTitle}</Text>
          <Text className="text-xs text-text-secondary">
            Room: <Text className="font-bold text-text">{unitName}</Text> · {guestCount} Guest{guestCount === 1 ? "" : "s"}
          </Text>
        </View>

        <View className="rounded-control border border-line/60 bg-surface-sunken p-3">
          <Text className="text-right text-xs text-text-secondary">Estimate</Text>
          <Text className="text-right text-lg font-extrabold text-action">{formatPaise(enquiry.total_quote_paise ?? 0)}</Text>
          <Text className="mt-0.5 text-right text-[11px] text-text-secondary">{duration}</Text>
        </View>
      </View>

      <View className="mt-4 gap-3 border-t border-line/70 pt-4">
        <View className="flex-row items-start gap-2">
          <Calendar size={16} color={COLOR_TOKENS.action} />
          <Text className="flex-1 text-xs text-text-secondary">
            Stay Window: <Text className="font-bold text-text">{formatStayBookingDate(enquiry.check_in)}</Text> to{" "}
            <Text className="font-bold text-text">{formatStayBookingDate(enquiry.check_out)}</Text>
          </Text>
        </View>
        <View className="flex-row items-start gap-2">
          <Clock size={16} color={COLOR_TOKENS.action} />
          <Text className="flex-1 text-xs text-text-secondary">
            Submitted: <Text className="font-medium text-text">{enquiry.created_at ? formatStayBookingDate(enquiry.created_at) : "Recent"}</Text>
          </Text>
        </View>
      </View>

      {hostPhone ? (
        <View className="mt-4 gap-2">
          {enquiry.status === "SUBMITTED" ? (
            <Text className="text-xs font-medium text-text">
              Your details have been sent to the owner. They will contact you shortly.
            </Text>
          ) : null}
          <View className="rounded-control border border-line bg-surface-sunken p-3.5">
            <Text className="text-[11px] font-semibold uppercase tracking-wide text-text-secondary">Owner</Text>
            <Text className="mt-0.5 text-sm font-bold text-text">{hostName || "Property owner"}</Text>
            <Text className="mt-0.5 text-base font-extrabold tracking-wide text-action">{formatPhone(hostPhone)}</Text>
            <View className="mt-3 flex-row flex-wrap gap-2">
              <Pressable
                accessibilityRole="button"
                onPress={() => void Linking.openURL(`tel:${hostPhone}`)}
                className="min-h-11 flex-1 flex-row items-center justify-center gap-2 rounded-control bg-action px-4 py-2.5"
              >
                <Phone size={16} color={COLOR_TOKENS.actionText} />
                <Text className="text-sm font-bold text-action-text">Call</Text>
              </Pressable>
              {propertySlug ? (
                <Pressable
                  accessibilityRole="link"
                  onPress={() => router.push(`/stays/${propertySlug}` as never)}
                  className="min-h-11 flex-1 flex-row items-center justify-center gap-2 rounded-control border border-line bg-surface px-4 py-2.5"
                >
                  <Building2 size={16} color={COLOR_TOKENS.text} />
                  <Text className="text-sm font-bold text-text">View Property</Text>
                </Pressable>
              ) : null}
            </View>
          </View>
          <View className="flex-row items-start gap-1.5">
            <Wallet size={14} color={COLOR_TOKENS.textSecondary} />
            <Text className="flex-1 text-[11px] text-text-secondary">
              <Text className="font-semibold text-text">Direct payment to owner.</Text> {DIRECT_PAYMENT_NOTE}
            </Text>
          </View>
        </View>
      ) : null}

      {enquiry.message ? (
        <View className="mt-3 rounded-control bg-surface-sunken p-3">
          <Text className="text-xs text-text-secondary">
            <Text className="font-semibold text-text">Your Note: </Text>{enquiry.message}
          </Text>
        </View>
      ) : null}

      {enquiry.host_response ? (
        <View className="mt-3 rounded-control border border-success-line bg-success-surface/80 p-3.5">
          <View className="flex-row items-center gap-1.5">
            <MessageSquare size={14} color={COLOR_TOKENS.successText} />
            <Text className="text-xs font-bold text-success-text">
              Host Message ({enquiry.responded_at ? formatStayBookingDate(enquiry.responded_at) : "Recently"}):
            </Text>
          </View>
          <Text className="mt-1 text-xs leading-relaxed text-success-text">{enquiry.host_response}</Text>
        </View>
      ) : enquiry.status === "SUBMITTED" && !hostPhone ? (
        <View className="mt-3 flex-row items-start gap-2">
          <Clock size={14} color={COLOR_TOKENS.textSecondary} />
          <Text className="flex-1 text-xs text-text-secondary">The owner will call you shortly.</Text>
        </View>
      ) : null}

      {cancellable ? (
        <View className="mt-4 gap-2 border-t border-line/70 pt-4">
          {confirming ? (
            <View className="flex-row flex-wrap items-center gap-2">
              <Text className="w-full text-xs text-text-secondary">Withdraw this enquiry?</Text>
              <Button size="sm" variant="secondary" disabled={cancel.isPending} onPress={() => setConfirming(false)}>
                Keep enquiry
              </Button>
              <Button size="sm" variant="danger" loading={cancel.isPending} onPress={() => cancel.mutate()}>
                Confirm cancel
              </Button>
            </View>
          ) : (
            <Button size="sm" variant="secondary" onPress={() => setConfirming(true)}>
              Cancel enquiry
            </Button>
          )}
          {cancel.isError ? <Text className="text-xs text-danger-text">{(cancel.error as Error).message}</Text> : null}
        </View>
      ) : null}
    </View>
  );
}
