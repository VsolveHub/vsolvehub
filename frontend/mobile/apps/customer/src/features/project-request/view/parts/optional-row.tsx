// Ported from frontend/apps/customer/features/project-request/view/parts/optional-row.tsx
import { Text } from "@vsolve/mobile-ui";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";

/** A dashed "add this if you have it" row, and the answered row it becomes. */
export interface OptionalRowProps {
  title: string;
  description: string;
  onAdd: () => void;
  disabled?: boolean;
}

export function OptionalRow({ title, description, onAdd, disabled = false }: OptionalRowProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={description}
      accessibilityState={{ disabled }}
      onPress={onAdd}
      disabled={disabled}
      className={`w-full flex-row items-center gap-3 rounded-[14px] border border-dashed border-warm-400 bg-transparent px-3.5 py-[13px] active:bg-surface-hover ${
        disabled ? "opacity-60" : ""
      }`}
    >
      <View className="min-w-0 flex-1">
        <Text className="text-sm font-semibold text-text">{title}</Text>
        <Text className="mt-0.5 text-[12.5px] leading-5 text-text-muted">{description}</Text>
      </View>
      <View className="h-8 w-8 shrink-0 items-center justify-center rounded-full border border-warm-400">
        <Text className="text-lg leading-none text-text-secondary">+</Text>
      </View>
    </Pressable>
  );
}

export function AnsweredOptionalRow({
  title,
  value,
  onRemove,
  children,
}: {
  title: string;
  value: string;
  onRemove: () => void;
  children?: ReactNode;
}) {
  return (
    <View className="rounded-[14px] border border-line bg-surface px-3.5 py-[13px]">
      <View className="flex-row items-center gap-3">
        <View className="min-w-0 flex-1">
          <Text className="text-xs font-semibold text-text-muted">{title}</Text>
          <Text numberOfLines={1} className="mt-0.5 text-[15px] font-semibold text-text">
            {value}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Remove ${title.toLowerCase()}`}
          onPress={onRemove}
          className="h-11 shrink-0 flex-row items-center rounded-control px-2 active:bg-surface-hover"
        >
          <Text className="text-[13px] font-semibold text-text-link">Remove</Text>
        </Pressable>
      </View>
      {children}
    </View>
  );
}
