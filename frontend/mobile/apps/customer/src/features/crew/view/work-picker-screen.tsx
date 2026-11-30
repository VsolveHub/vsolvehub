// Ported from frontend/apps/customer/features/crew/view/work-picker-screen.tsx (its phone layout)
import { COLOR_TOKENS, Button, ErrorState, Text } from "@vsolve/mobile-ui";
import { Pressable, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import { MobileScreen, ScreenHeading } from "@/features/booking/view/mobile-screen";
import type { RequirementQuestionView } from "@/features/requirement/adapters";

/** Crew · 1 — what will they be doing. Required, and changeable before the rate. */
export interface WorkPickerScreenProps {
  serviceName: string;
  question: RequirementQuestionView | null;
  value: string | null;
  onSelect: (value: string) => void;
  onContinue: () => void;
  onBack: () => void;
}

/** `signal-300`, `navy-700`. */
const SIGNAL_300 = "#ff9e63";
const NAVY_700 = COLOR_TOKENS.textLink;

export function WorkPickerScreen({
  serviceName,
  question,
  value,
  onSelect,
  onContinue,
  onBack,
}: WorkPickerScreenProps) {
  const selected = question?.options?.find((option) => option.value === value) ?? null;
  const actionLabel = selected === null ? "Choose work to continue" : "Continue with this work";

  return (
    <MobileScreen
      title="Choose the work"
      onBack={onBack}
      step="Step 1 of 3"
      reassurance="Choosing here creates no request."
      action={
        <Button
          block
          onPress={onContinue}
          disabled={selected === null}
          className="h-[50px] rounded-[11px]"
        >
          {actionLabel}
        </Button>
      }
    >
      <View>
        <ScreenHeading eyebrow={serviceName} title="What will they be doing?" />
        <Text className="mt-2 text-sm leading-6 text-text-secondary">
          <Text className="font-bold text-text">Required.</Text> Pick the closest match. You can
          change it before you see the rate.
        </Text>
        <View className="mt-5">
          <WorkOptions question={question} value={value} onSelect={onSelect} />
        </View>
      </View>
    </MobileScreen>
  );
}

function WorkOptions({
  question,
  value,
  onSelect,
}: {
  question: RequirementQuestionView | null;
  value: string | null;
  onSelect: (value: string) => void;
}) {
  if (question === null || question.options === undefined || question.options.length === 0) {
    return (
      <ErrorState
        title="Work choices are not available"
        message="This crew service is missing its work list. Nothing has been sent; choose another service while we fix it."
        severity="error"
        inline
      />
    );
  }

  return (
    <View className="gap-3" accessibilityRole="radiogroup" accessibilityLabel={question.label}>
      {question.options.map((option) => {
        const isSelected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityLabel={option.label}
            accessibilityHint={option.description}
            accessibilityState={{ checked: isSelected }}
            onPress={() => onSelect(option.value)}
            className={`min-h-[112px] flex-row items-start gap-3 overflow-hidden rounded-[18px] border p-4 ${
              isSelected
                ? "border-selected bg-selected-surface shadow-md"
                : "border-line bg-surface shadow-sm"
            }`}
          >
            <View
              className={`size-[52px] items-center justify-center rounded-[14px] ${
                isSelected ? "bg-navy-900" : "bg-action-surface"
              }`}
            >
              <WorkTypeIcon code={option.value} color={isSelected ? SIGNAL_300 : NAVY_700} />
            </View>
            <View className="min-w-0 flex-1">
              <Text className="text-sm font-bold leading-5 text-text">{option.label}</Text>
              {option.description ? (
                <Text className="mt-1.5 text-sm leading-5 text-text-secondary">
                  {option.description}
                </Text>
              ) : null}
            </View>
            <View
              className={`mt-0.5 size-6 items-center justify-center rounded-full border ${
                isSelected ? "border-selected bg-selected" : "border-line-strong bg-surface"
              }`}
            >
              {isSelected ? (
                <Svg width={14} height={14} viewBox="0 0 20 20" fill="none">
                  <Path
                    d="m4.5 10.2 3.2 3.2 7.8-7.8"
                    stroke={COLOR_TOKENS.white}
                    strokeWidth={2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </Svg>
              ) : null}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

/** The work drawings, at the web's 32-unit grid; `size-8` is 32. */
export function WorkTypeIcon({ code, size = 32, color }: { code: string; size?: number; color: string }) {
  const d =
    code === "loading-unloading"
      ? "M4 24h24M7 24V12h12v12M19 16h5l3 4v4M11 8h8v8h-8zM8 27a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm16 0a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z"
      : code === "material-shifting"
        ? "M6 25h20M10 25l2-9h8l2 9M12 16l1-7h6l1 7M8 9h16M16 5v4"
        : code === "site-clearing"
          ? "m8 6 8 8M15 13l-7 7M6 22l4 4M21 8v10M17 18h8l-2 8h-4l-2-8Z"
          : code === "masonry-helper"
            ? "M5 24h22M7 24v-5h8v5M15 24v-5h10v5M10 19v-5h10v5M20 19v-5h5M8 10h16l-2-4H10l-2 4Z"
            : code === "painting-helper"
              ? "M7 7h15v7H7zM22 10h3v6h-9v4M16 20v7M13 27h6"
              : code === "demolition-support"
                ? "m8 7 17 17M19 6l7 7-5 5-7-7 5-5ZM6 19l7 7M5 25l4-4"
                : code === "general-labour"
                  ? "M7 25h18M10 25v-8h12v8M12 17v-4a4 4 0 0 1 8 0v4M9 13h14M14 6h4"
                  : "M8 7h16v18H8zM12 12h8M12 16h8M12 20h5M5 10h3";
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      stroke={color}
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <Path d={d} />
    </Svg>
  );
}
