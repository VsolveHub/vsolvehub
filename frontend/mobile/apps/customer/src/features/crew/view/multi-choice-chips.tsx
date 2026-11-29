// Ported from frontend/apps/customer/features/crew/view/multi-choice-chips.tsx
import { Text } from "@vsolve/mobile-ui";
import { Pressable, View } from "react-native";

import type { RequirementQuestionView } from "@/features/requirement/adapters";

/** A multi-select question as wrapping chips; the answer is the list of chosen codes. */
interface MultiChoiceChipsProps {
  question: RequirementQuestionView;
  value: unknown;
  onAnswer: (value: string[]) => void;
  disabled?: boolean;
}

export function MultiChoiceChips({
  question,
  value,
  onAnswer,
  disabled = false,
}: MultiChoiceChipsProps) {
  const selected = Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : [];

  return (
    <View accessibilityLabel={question.label} className="flex-row flex-wrap gap-2">
      {(question.options ?? []).map((option) => {
        const checked = selected.includes(option.value);
        return (
          <Pressable
            key={option.value}
            accessibilityRole="checkbox"
            accessibilityLabel={option.label}
            accessibilityState={{ checked, disabled }}
            disabled={disabled}
            onPress={() =>
              onAnswer(
                checked
                  ? selected.filter((entry) => entry !== option.value)
                  : [...selected, option.value],
              )
            }
            className={`min-h-11 flex-row items-center rounded-control border px-4 py-2 ${
              checked
                ? "border-selected bg-selected-surface"
                : "border-line-strong bg-surface active:bg-surface-hover"
            } ${disabled ? "opacity-60" : ""}`}
          >
            <Text
              className={`text-sm ${
                checked ? "font-semibold text-text" : "font-medium text-text-secondary"
              }`}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
