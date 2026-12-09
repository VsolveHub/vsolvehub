// Ported from frontend/apps/customer/features/booking/view/choice-card.tsx
import { Text, cn } from "@vsolve/mobile-ui";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";

/**
 * A large selectable card behaving as a radio: every "pick one of these" moment in the workspace.
 * The filled circle is the primary cue, and the radio role and checked state are announced.
 */

export interface ChoiceCardProps {
  name: string;
  value: string;
  checked: boolean;
  onSelect: (value: string) => void;
  disabled?: boolean;
  title: string;
  /** Short supporting line. */
  description?: string | null;
  /** Right-aligned content: a price difference, an availability note. */
  trailing?: ReactNode;
  /** Extra content below the description. */
  children?: ReactNode;
  /** Announced in place of the title when the card needs more context. */
  ariaLabel?: string;
  className?: string;
}

export function ChoiceCard({
  name,
  value,
  checked,
  onSelect,
  disabled = false,
  title,
  description,
  trailing,
  children,
  ariaLabel,
  className,
}: ChoiceCardProps) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked, disabled }}
      accessibilityLabel={ariaLabel ?? title}
      testID={`${name}-${value}`}
      disabled={disabled}
      onPress={() => onSelect(value)}
      className={cn(
        "relative min-h-11 flex-row items-start gap-3 rounded-plate border p-4",
        checked ? "border-action bg-signal-50" : "border-line-strong bg-surface active:border-warm-600",
        disabled && "border-line bg-surface-sunken",
        className,
      )}
    >
      <View
        className={cn(
          "mt-0.5 h-5 w-5 shrink-0 items-center justify-center rounded-full border-2",
          checked ? "border-action" : "border-line-strong",
          disabled && "border-line",
        )}
      >
        {checked ? <View className="h-2.5 w-2.5 rounded-full bg-action" /> : null}
      </View>

      <View className="min-w-0 flex-1">
        {/* Wraps: on a narrow phone the badges move under the title instead of squeezing it away. */}
        <View className="flex-row flex-wrap items-baseline justify-between gap-x-3 gap-y-1.5">
          <Text className={cn("min-w-0 shrink font-semibold text-text", disabled && "text-text-muted")}>{title}</Text>
          {trailing ? <View className="max-w-full shrink">{trailing}</View> : null}
        </View>

        {description ? (
          <Text className={cn("mt-0.5 text-sm text-text-secondary", disabled && "text-text-muted")}>{description}</Text>
        ) : null}

        {children}
      </View>
    </Pressable>
  );
}
