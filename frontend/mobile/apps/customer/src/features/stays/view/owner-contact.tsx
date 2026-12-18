// Ported from frontend/apps/customer/features/stays/view/owner-contact.tsx
import { COLOR_TOKENS, Text } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { Building2, Lock, Phone } from "lucide-react-native";
import { Linking, Pressable, View } from "react-native";

import { formatPhone } from "../model";

/**
 * The owner's name and number with the two things a guest does next: call, or look at the
 * property again. Shown after enquiring and on accepted visits. The server sends the number only
 * once the guest has unlocked the owner; the app has no way to unlock yet, so it only says so.
 */
export function OwnerContact({
  hostName,
  hostPhone,
  propertySlug,
  onViewProperty,
}: {
  hostName?: string | null;
  hostPhone?: string | null;
  propertySlug?: string | null;
  /** On the property page itself "View property" scrolls up instead of navigating. */
  onViewProperty?: () => void;
}) {
  const router = useRouter();
  if (!hostPhone) {
    return (
      <View className="rounded-control border border-line bg-surface-sunken p-3.5">
        <View className="flex-row items-center gap-2">
          <Lock size={16} color={COLOR_TOKENS.textSecondary} />
          <Text className="flex-1 text-sm font-bold text-text">Owner&apos;s number is hidden</Text>
        </View>
        <Text className="mt-0.5 text-xs text-text-secondary">The owner has your number and can call you.</Text>
      </View>
    );
  }
  const call = () => void Linking.openURL(`tel:${hostPhone}`);
  const view = onViewProperty ?? (propertySlug ? () => router.push(`/stays/${propertySlug}` as never) : null);
  return (
    <View className="rounded-control border border-line bg-surface-sunken p-3.5">
      <Text className="text-[11px] font-semibold uppercase tracking-wide text-text-secondary">Owner</Text>
      <Text className="mt-0.5 text-sm font-bold text-text">{hostName || "Property owner"}</Text>
      <Pressable accessibilityRole="link" accessibilityLabel={`Call ${formatPhone(hostPhone)}`} onPress={call}>
        <Text className="mt-0.5 text-base font-extrabold tracking-wide text-action">
          {formatPhone(hostPhone)}
        </Text>
      </Pressable>
      <View className="mt-3 flex-row flex-wrap gap-2">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Call"
          onPress={call}
          className="min-h-11 grow basis-auto flex-row items-center justify-center gap-2 rounded-control bg-action px-4 py-2.5 shadow-sm"
        >
          <Phone size={16} color={COLOR_TOKENS.actionText} />
          <Text className="text-sm font-bold text-action-text">Call</Text>
        </Pressable>
        {view ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="View Property"
            onPress={view}
            className="min-h-11 grow basis-auto flex-row items-center justify-center gap-2 rounded-control border border-line bg-surface px-4 py-2.5"
          >
            <Building2 size={16} color={COLOR_TOKENS.text} />
            <Text numberOfLines={1} className="shrink-0 text-sm font-bold text-text">View Property</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}
