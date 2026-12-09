import { useState } from "react";
import { Pressable, View } from "react-native";

import { Text } from "@vsolve/mobile-ui";

/** Keeps the checkout address scannable while leaving the full saved address available on demand. */
export function CheckoutAddressPreview({
  label,
  line1,
  locality,
}: {
  label: string;
  line1: string;
  locality: string;
}) {
  const [expanded, setExpanded] = useState(false);

  return (
    <View className="min-w-0 flex-row flex-wrap items-center gap-x-2">
      <Text className="shrink text-sm text-text-secondary">
        <Text className="font-semibold text-navy-900">{label}</Text>
        <Text> · {expanded ? `${line1}, ${locality}` : locality}</Text>
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={() => setExpanded((value) => !value)}
        className="min-h-touch justify-center"
      >
        <Text className="text-sm font-semibold text-action-strong">{expanded ? "Show less" : "Show more"}</Text>
      </Pressable>
    </View>
  );
}
