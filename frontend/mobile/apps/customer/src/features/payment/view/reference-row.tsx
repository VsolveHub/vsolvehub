// Ported from frontend/apps/customer/features/payment/view/reference-row.tsx
import { COLOR_TOKENS, Text } from "@vsolve/mobile-ui";
import * as Clipboard from "expo-clipboard";
import { Check, Copy } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";

/** An ID a Customer may have to read out or send: the whole value, and a button to copy it. */
export function ReferenceRow({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  function copy() {
    void Clipboard.setStringAsync(value).then(() => setCopied(true));
  }

  return (
    <View className="flex-row items-center justify-between gap-2">
      <View className="min-w-0 flex-1">
        <Text className="text-xs text-text-muted">{label}</Text>
        <Text className="font-mono text-xs text-text" selectable>
          {value}
        </Text>
      </View>
      <Pressable
        onPress={copy}
        accessibilityRole="button"
        accessibilityLabel={copied ? `${label} copied` : `Copy ${label}`}
        className="min-h-11 min-w-11 flex-row items-center justify-center gap-1 rounded-control px-2 active:bg-selected-surface"
      >
        {copied ? (
          <Check size={14} color={COLOR_TOKENS.infoText} />
        ) : (
          <Copy size={14} color={COLOR_TOKENS.infoText} />
        )}
        <Text className="text-xs font-semibold text-text-link">{copied ? "Copied" : "Copy"}</Text>
      </Pressable>
    </View>
  );
}
