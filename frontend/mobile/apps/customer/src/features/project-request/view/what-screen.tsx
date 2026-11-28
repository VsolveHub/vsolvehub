// Ported from frontend/apps/customer/features/project-request/view/what-screen.tsx
import { Field, Input, Select, Text } from "@vsolve/mobile-ui";
import { Check, X } from "lucide-react-native";
import { View } from "react-native";

import { FieldLabel, ScreenHeading } from "@/features/booking/view/mobile-screen";
import type { RequirementQuestionView } from "@/features/requirement/adapters";
import { shouldShowTextQuestion } from "@/features/requirement/model/event-brief";
import { toggleValue } from "@/features/requirement/model/request-flow";

import { iconForOption } from "../model/option-icons";
import { unitFor } from "../model/questions";
import { OptionTiles } from "./parts/option-tiles";
import { ServicePicker, hasServiceDetail } from "./parts/service-picker";
import { SqftCard } from "./parts/sqft-card";

/**
 * Step 1 of 3 — What needs doing?
 *
 * A few taps and maybe a number. The controls are chosen from the data: a choice whose options
 * carry published detail gets cards and a dialog; every other choice gets icon tiles, single- or
 * multi-select by the question's kind; a boolean is two tiles; a number is a keypad card.
 */
export interface WhatScreenProps {
  questions: readonly RequirementQuestionView[];
  answers: Readonly<Record<string, unknown>>;
  onAnswer: (questionCode: string, value: unknown) => void;
}

/** Above this many options a grid stops being scannable and a list wins. */
const MAXIMUM_TILE_OPTIONS = 8;

function selectedValues(value: unknown): readonly string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : [];
}

export function WhatScreen({ questions, answers, onAnswer }: WhatScreenProps) {
  return (
    <>
      <ScreenHeading title="What needs doing?" />

      {questions.map((question) => {
        const value = answers[question.code];

        if (!shouldShowTextQuestion(question, questions, answers)) return null;

        if (question.kind === "number") {
          return (
            <SqftCard
              key={question.code}
              label={question.label}
              value={typeof value === "number" ? value : null}
              onChange={(next) => onAnswer(question.code, next)}
              hint={question.help}
              unit={unitFor(question)}
            />
          );
        }

        if (question.kind === "choice" && hasServiceDetail(question.options ?? [])) {
          return (
            <View key={question.code}>
              <FieldLabel>{question.label}</FieldLabel>
              <ServicePicker
                options={question.options ?? []}
                value={typeof value === "string" ? value : null}
                onChange={(next) => onAnswer(question.code, next)}
              />
            </View>
          );
        }

        if (question.kind === "text") {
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
              />
            </Field>
          );
        }

        const tileOptions = (question.options ?? []).map((option) => ({
          value: option.value,
          label: option.label,
          description: option.description,
          icon: iconForOption(option),
        }));

        return (
          <View key={question.code}>
            <FieldLabel>{question.label}</FieldLabel>
            {question.kind === "multi" ? (
              <OptionTiles
                label={question.label}
                name={question.code}
                options={tileOptions}
                values={selectedValues(value)}
                onToggle={(next) =>
                  onAnswer(question.code, toggleValue(selectedValues(value), next))
                }
              />
            ) : question.kind === "choice" &&
              (question.options ?? []).length <= MAXIMUM_TILE_OPTIONS ? (
              <OptionTiles
                label={question.label}
                name={question.code}
                options={tileOptions}
                value={typeof value === "string" ? value : null}
                onChange={(next) => onAnswer(question.code, next)}
              />
            ) : question.kind === "boolean" ? (
              <OptionTiles
                label={question.label}
                name={question.code}
                columns={2}
                options={[
                  { value: "yes", label: "Yes", icon: Check },
                  { value: "no", label: "No", icon: X },
                ]}
                value={value === true ? "yes" : value === false ? "no" : null}
                onChange={(next) => onAnswer(question.code, next === "yes")}
              />
            ) : (
              <Select
                placeholder="Choose one"
                value={typeof value === "string" ? value : ""}
                options={(question.options ?? []).map((option) => ({
                  value: option.value,
                  label: option.label,
                }))}
                onChange={(event) => onAnswer(question.code, event.target.value)}
              />
            )}
            {question.help !== undefined &&
            (question.kind === "choice" || question.kind === "multi") ? (
              <Text className="mt-1.5 text-xs leading-5 text-text-muted">{question.help}</Text>
            ) : null}
          </View>
        );
      })}
    </>
  );
}
