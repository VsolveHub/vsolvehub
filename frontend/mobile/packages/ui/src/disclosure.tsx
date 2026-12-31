// Ported from frontend/packages/ui/src/disclosure.tsx
import { useState, type ReactNode } from "react";
import { Pressable, View } from "react-native";

import Svg, { Path } from "react-native-svg";
import { COLOR_TOKENS } from "./tokens";
import { cn } from "./cn";
import { Text } from "./text";

export interface DisclosureProps {
  summary: string;
  hint?: string;
  children: ReactNode;
  defaultOpen?: boolean;
  className?: string;
}

export function Disclosure({ summary, hint, children, defaultOpen = false, className }: DisclosureProps) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <View className={className}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((current) => !current)}
        className="min-h-12 flex-row flex-wrap items-center gap-x-2 gap-y-1 rounded-control py-1"
      >
        <View className="min-w-0 flex-1 flex-row flex-wrap items-center gap-x-2 gap-y-1">
          <Text className="max-w-full grow basis-40 text-sm font-medium text-text">{summary}</Text>
          {hint ? <Text className="max-w-full text-xs text-text-muted">{hint}</Text> : null}
        </View>
        <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" pointerEvents="none">
          <Path d={open ? "m6 15 6-6 6 6" : "m6 9 6 6 6-6"} stroke={COLOR_TOKENS.textMuted} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      </Pressable>
      {open ? (
        isPlainText(children) ? (
          <Text className={cn("mt-2 text-sm text-text-secondary")}>{children}</Text>
        ) : (
          // Rows and buttons inside a Text are laid out as inline text on Android: they
          // overlap the words around them and spill out of the box. Only words go in a Text.
          <View className="mt-2">{children}</View>
        )
      ) : null}
    </View>
  );
}

function isPlainText(node: ReactNode): boolean {
  if (typeof node === "string" || typeof node === "number") return true;
  return Array.isArray(node) && node.every((part) => typeof part === "string" || typeof part === "number");
}
