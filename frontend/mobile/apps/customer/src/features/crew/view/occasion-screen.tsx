// Ported from frontend/apps/customer/features/crew/view/occasion-screen.tsx (its phone layout)
import { Button, COLOR_TOKENS, Field, FluidTextInput, Input, MAX_FONT_SCALE, Text } from "@vsolve/mobile-ui";
import { useState } from "react";
import { Pressable, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import { FieldLabel, MobileScreen, ScreenHeading } from "@/features/booking/view/mobile-screen";
import { GridRows } from "@/features/booking/view/parts/grid-rows";
import { Segmented } from "@/features/booking/view/parts/segmented";
import type { RequirementQuestionView } from "@/features/requirement/adapters";

import {
  EVENT_TYPE_CODE,
  GUEST_BAND_CODE,
  MAX_GUESTS,
  SERVICE_STYLE_CODE,
  isExactGuestCount,
} from "../model/event-flow";
import { EventTypeIcon } from "./event-icons";
import { requiredAnswersPresent } from "./preset-questions";

/**
 * Event staff · 1 — the occasion. Asked first because it is the question a customer answers
 * without thinking, and because the answer shapes the next screen.
 */

/** The tab that opens the number field. Never stored. */
const CUSTOM_BAND = "__custom__";
/** The published band Custom replaces. */
const OPEN_ENDED_BAND = "200-plus";

/** `signal-300`, `navy-800`, `navy-900`. */
const SIGNAL_300 = "#ff9e63";
const NAVY_800 = "#001a4e";

export interface OccasionFieldsProps {
  questions: readonly RequirementQuestionView[];
  answers: Readonly<Record<string, unknown>>;
  onAnswer: (code: string, value: unknown) => void;
  hiddenCodes?: readonly string[];
  filterCodes?: readonly string[];
}

export function occasionAnswered(
  questions: readonly RequirementQuestionView[],
  answers: Readonly<Record<string, unknown>>,
): boolean {
  return requiredAnswersPresent(questions, answers);
}

/** Small checkbox indicator for card selection states. */
function SelectionCheckbox({ checked }: { checked: boolean }) {
  return (
    <View
      className={`size-5 items-center justify-center rounded-md border ${
        checked ? "border-navy-900 bg-navy-900 shadow-xs" : "border-line-strong bg-white/60"
      }`}
    >
      {checked ? (
        <Svg width={14} height={14} viewBox="0 0 16 16" fill="none">
          <Path
            d="m3.5 8.5 3 3 6-6"
            stroke={SIGNAL_300}
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      ) : null}
    </View>
  );
}

/** Selection cards for "What's the occasion?". */
export function OccasionTypeCards({
  question,
  value,
  onSelect,
}: {
  question: RequirementQuestionView;
  value: unknown;
  onSelect: (value: string) => void;
}) {
  const options = question.options ?? [];

  return (
    <View>
      <FieldLabel>{question.label}</FieldLabel>
      <View accessibilityRole="radiogroup" accessibilityLabel={question.label}>
        <GridRows columns={2}>
          {options.map((option) => {
            const checked = option.value === value;
            return (
              <Pressable
                key={option.value}
                accessibilityRole="radio"
                accessibilityLabel={option.label}
                accessibilityState={{ checked }}
                onPress={() => onSelect(option.value)}
                className={`relative min-h-[108px] flex-1 items-center justify-center rounded-[20px] border p-3.5 active:scale-[0.97] ${
                  checked
                    ? "border-navy-900 bg-selected-surface shadow-sm"
                    : "border-line bg-surface shadow-transparent"
                }`}
              >
                <View className="absolute right-2.5 top-2.5">
                  <SelectionCheckbox checked={checked} />
                </View>
                <View
                  className={`size-11 items-center justify-center rounded-[14px] ${
                    checked ? "bg-navy-900 shadow-xs" : "bg-action-surface"
                  }`}
                >
                  <EventTypeIcon
                    code={option.value}
                    size={24}
                    color={checked ? SIGNAL_300 : NAVY_800}
                  />
                </View>
                <Text className="mt-2.5 text-center text-sm font-bold leading-tight text-text">
                  {option.label}
                </Text>
              </Pressable>
            );
          })}
        </GridRows>
      </View>
    </View>
  );
}

/** Guest count: the published bands on a segmented track, with "Custom" for an exact figure. */
export function GuestBandSelector({
  question,
  value,
  onSelect,
}: {
  question: RequirementQuestionView;
  value: unknown;
  onSelect: (value: string) => void;
}) {
  const exact = isExactGuestCount(value);
  // "200 or more" resolved to 250, so a 600-guest wedding was staffed for 250. Custom replaces
  // the open-ended band rather than sitting beside it.
  const bands = (question.options ?? []).filter((option) => option.value !== OPEN_ENDED_BAND);
  const [customOpen, setCustomOpen] = useState(exact);
  const custom = customOpen || exact;

  const tabs = [
    ...bands.map((option) => ({ value: option.value, label: option.label })),
    { value: CUSTOM_BAND, label: "Custom" },
  ];

  function choose(next: string) {
    if (next === CUSTOM_BAND) {
      setCustomOpen(true);
      // Opens blank: a band's midpoint would be a number the Customer never typed.
      if (!isExactGuestCount(value)) onSelect("");
      return;
    }
    setCustomOpen(false);
    onSelect(next);
  }

  return (
    <View>
      <FieldLabel>{question.label}</FieldLabel>
      <Segmented
        label={question.label}
        name={question.code}
        options={tabs}
        value={custom ? CUSTOM_BAND : typeof value === "string" ? value : null}
        onChange={choose}
      />
      {custom ? <ExactGuestCount value={value} onChange={onSelect} /> : null}
    </View>
  );
}

/** "Or enter the exact number" — the answer a band cannot give, written to `guest_band` itself. */
function ExactGuestCount({ value, onChange }: { value: unknown; onChange: (value: string) => void }) {
  const current = isExactGuestCount(value) ? String(value).trim() : "";

  return (
    <View className="mt-3 flex-row flex-wrap items-center gap-2">
      <FluidTextInput
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        autoFocus
        keyboardType="number-pad"
        returnKeyType="done"
        accessibilityLabel="Exact number of guests"
        value={current}
        onChangeText={(next) => {
          // Digits only, and never past the cap.
          if (!/^\d*$/.test(next)) return;
          if (next === "") {
            onChange("");
            return;
          }
          const parsed = Number(next);
          if (!Number.isSafeInteger(parsed)) return;
          onChange(String(Math.min(parsed, MAX_GUESTS)));
        }}
        placeholder="e.g. 180"
        placeholderTextColor={COLOR_TOKENS.textMuted}
        className="h-11 w-24 rounded-control border border-navy-900 bg-surface px-3 text-center text-base text-text"
        style={{ fontFamily: "PlusJakartaSans_700Bold", fontVariant: ["tabular-nums"] }}
      />
      <Text className="text-sm font-medium text-text-muted">guests</Text>
    </View>
  );
}

/** A radio card list: the food service style, and any described choice. */
function RadioCards({
  question,
  value,
  onSelect,
}: {
  question: RequirementQuestionView;
  value: unknown;
  onSelect: (value: string) => void;
}) {
  return (
    <View>
      <FieldLabel>{question.label}</FieldLabel>
      <View className="gap-2" accessibilityRole="radiogroup" accessibilityLabel={question.label}>
        {(question.options ?? []).map((option) => {
          const checked = option.value === value;
          return (
            <Pressable
              key={option.value}
              accessibilityRole="radio"
              accessibilityLabel={option.label}
              accessibilityHint={option.description}
              accessibilityState={{ checked }}
              onPress={() => onSelect(option.value)}
              className={`min-h-14 flex-row items-center gap-3 rounded-[14px] border px-3.5 py-2.5 ${
                checked ? "border-selected bg-selected-surface" : "border-line bg-surface"
              }`}
            >
              <View
                className={`size-5 shrink-0 items-center justify-center rounded-full border-2 ${
                  checked ? "border-selected bg-selected" : "border-line-strong bg-surface"
                }`}
              >
                {checked ? <View className="size-2 rounded-full bg-white" /> : null}
              </View>
              <View className="min-w-0 flex-1">
                <Text className="text-sm font-semibold text-text">{option.label}</Text>
                {option.description ? (
                  <Text className="text-sm leading-5 text-text-secondary">
                    {option.description}
                  </Text>
                ) : null}
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** Food service selection cards. */
export function FoodServiceSelector(props: {
  question: RequirementQuestionView;
  value: unknown;
  onSelect: (value: string) => void;
}) {
  return <RadioCards {...props} />;
}

export function OccasionFields({
  questions,
  answers,
  onAnswer,
  hiddenCodes = [],
  filterCodes,
}: OccasionFieldsProps) {
  const visibleQuestions = questions.filter(
    (question) =>
      !hiddenCodes.includes(question.code) &&
      (filterCodes === undefined || filterCodes.includes(question.code)),
  );

  return (
    <View className="gap-6">
      {visibleQuestions.map((question) => {
        const value = answers[question.code];
        const options = question.options ?? [];
        const select = (next: string) => onAnswer(question.code, next);

        if (question.code === EVENT_TYPE_CODE && question.kind === "choice") {
          return (
            <OccasionTypeCards key={question.code} question={question} value={value} onSelect={select} />
          );
        }
        if (question.code === GUEST_BAND_CODE && question.kind === "choice") {
          return (
            <GuestBandSelector key={question.code} question={question} value={value} onSelect={select} />
          );
        }
        if (question.code === SERVICE_STYLE_CODE && question.kind === "choice") {
          return (
            <FoodServiceSelector key={question.code} question={question} value={value} onSelect={select} />
          );
        }
        if (question.kind === "choice" && options.every((option) => !option.description)) {
          return (
            <View key={question.code}>
              <FieldLabel>{question.label}</FieldLabel>
              <Segmented
                label={question.label}
                name={question.code}
                options={options.map((option) => ({ value: option.value, label: option.label }))}
                value={typeof value === "string" ? value : null}
                onChange={select}
              />
            </View>
          );
        }
        if (question.kind === "choice") {
          return <RadioCards key={question.code} question={question} value={value} onSelect={select} />;
        }

        // The sentence behind "Something else", and anything else the catalogue adds.
        return (
          <Field
            key={question.code}
            label={question.label}
            description={question.help}
            required={question.required}
          >
            <Input
              accessibilityLabel={question.label}
              value={typeof value === "string" ? value : ""}
              onChangeText={(text) => onAnswer(question.code, text)}
              placeholder="A sentence is enough (e.g. Annual gala dinner for 120 guests)"
            />
          </Field>
        );
      })}
    </View>
  );
}

export interface OccasionScreenProps extends OccasionFieldsProps {
  serviceName: string;
  onContinue: () => void;
  onBack: () => void;
}

export function OccasionScreen({
  serviceName,
  questions,
  answers,
  onAnswer,
  hiddenCodes,
  onContinue,
  onBack,
}: OccasionScreenProps) {
  const complete = occasionAnswered(questions, answers);
  return (
    <MobileScreen
      title="Book event staff"
      onBack={onBack}
      step="Step 1 of 3"
      reassurance="Choosing here creates no request."
      action={
        <Button block onPress={onContinue} disabled={!complete} className="h-[50px] rounded-[11px]">
          {complete ? "Build the crew" : "Tell us about the event to continue"}
        </Button>
      }
    >
      <View className="gap-5">
        <ScreenHeading eyebrow={serviceName} title="Tell us about the event" />
        <OccasionFields
          questions={questions}
          answers={answers}
          onAnswer={onAnswer}
          hiddenCodes={hiddenCodes}
        />
      </View>
    </MobileScreen>
  );
}
