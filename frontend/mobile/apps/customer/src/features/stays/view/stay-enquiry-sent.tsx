// Ported from frontend/apps/customer/features/stays/view/stay-enquiry-sent.tsx
import { Button, COLOR_TOKENS, Text } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { CheckCircle2 } from "lucide-react-native";
import { Pressable, View } from "react-native";

import type { StayEnquiry } from "../model";
import { OwnerContact } from "./owner-contact";

const STEPS = ["The owner calls", "Visit the room first", "The owner marks it booked"];

/** What the guest sees once their enquiry is sent, with the owner's number if they unlocked it. */
export function StayEnquirySent({
  enquiry,
  onViewProperty,
  onBookVisit,
}: {
  enquiry: StayEnquiry;
  onViewProperty?: () => void;
  onBookVisit?: () => void;
}) {
  const router = useRouter();
  return (
    <View accessibilityRole="alert" className="gap-4">
      <View className="flex-row items-start gap-3 rounded-control border border-success-line bg-success-surface p-4">
        <CheckCircle2 size={20} color={COLOR_TOKENS.success} />
        <View className="flex-1">
          <Text className="text-sm font-bold text-success-text">Enquiry sent</Text>
          <Text className="mt-0.5 text-xs leading-relaxed text-success-text">
            Your details have been sent to the owner. They will contact you shortly.
          </Text>
        </View>
      </View>
      <OwnerContact
        hostName={enquiry.host_name}
        hostPhone={enquiry.host_phone}
        propertySlug={enquiry.property_slug}
        onViewProperty={onViewProperty}
      />
      <View className="gap-3">
        {STEPS.map((step, index) => (
          <View key={step} className="flex-row items-center gap-3">
            <View className="size-8 items-center justify-center rounded-full bg-action-surface">
              <Text className="font-bold text-action">{index + 1}</Text>
            </View>
            <Text className="flex-1 text-sm text-text">{step}</Text>
          </View>
        ))}
      </View>
      <Text className="rounded-control border border-line bg-surface-sunken p-3 text-sm font-semibold text-text">
        Never pay before you see the room.
      </Text>
      <View className="flex-row gap-3">
        <Button
          className="min-h-11 flex-1"
          onPress={() => {
            if (onBookVisit) onBookVisit();
            else router.push(`/stays/${enquiry.property_slug}?action=visit` as never);
          }}
        >
          Book a visit
        </Button>
        <Pressable
          accessibilityRole="link"
          accessibilityLabel="My stays"
          onPress={() => router.push("/stays/mine" as never)}
          className="min-h-11 flex-1 items-center justify-center rounded-control border border-line px-3"
        >
          <Text className="text-sm font-bold text-text">My stays</Text>
        </Pressable>
      </View>
    </View>
  );
}
