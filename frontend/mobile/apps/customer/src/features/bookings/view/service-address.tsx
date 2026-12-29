import type { Schemas } from "@vsolve/api-client";
import { COLOR_TOKENS, Text } from "@vsolve/mobile-ui";
import { MapPin } from "lucide-react-native";
import { View } from "react-native";

/** Where this booking is for. Shown in every state, so a finished or cancelled one keeps its place. */
export function ServiceAddress({ address }: { address: Schemas["CustomerServiceAddress"] | undefined }) {
  // An app updated before the server answers without it.
  if (address === undefined) return null;
  const line = [address.line1, address.line2, address.locality, address.city, address.postal_code]
    .filter(Boolean)
    .join(", ");
  return (
    <View className="mt-3 border-t border-line/70 pt-3">
      <Text className="mb-2 text-xs font-semibold uppercase tracking-wider text-text-muted">Service address</Text>
      <View className="flex-row items-start gap-2">
        <MapPin size={16} color={COLOR_TOKENS.textMuted} />
        <View className="min-w-0 flex-1">
          {address.label ? <Text className="text-sm font-semibold text-text">{address.label}</Text> : null}
          <Text className="text-sm text-text-secondary">{line}</Text>
          {address.landmark ? <Text className="text-sm text-text-muted">Near {address.landmark}</Text> : null}
        </View>
      </View>
    </View>
  );
}
