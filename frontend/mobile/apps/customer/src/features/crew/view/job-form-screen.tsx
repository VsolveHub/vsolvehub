// Ported from frontend/apps/customer/features/crew/view/mobile/job-form-screen.tsx
import { Button, Disclosure, ErrorState, Field, Input, Text } from "@vsolve/mobile-ui";
import type { ReactNode } from "react";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { FieldLabel, MobileScreen, ScreenHeading } from "@/features/booking/view/mobile-screen";
import { ChipGroup } from "@/features/booking/view/parts/chip-group";
import { CounterCard } from "@/features/booking/view/parts/counter-card";
import { DateSheet } from "@/features/booking/view/parts/date-sheet";
import { GridRows } from "@/features/booking/view/parts/grid-rows";
import { PickerRow } from "@/features/booking/view/parts/picker-row";
import { Segmented } from "@/features/booking/view/parts/segmented";
import { TimeSheet } from "@/features/booking/view/parts/time-sheet";
import type { RequirementQuestionView } from "@/features/requirement/adapters";

import { formatReportingTime, reportingTimeOptions } from "../model/reporting-time";
import { NUMBER_FLOOR } from "../model/size";
import { MultiChoiceChips } from "./multi-choice-chips";

/**
 * The crew's details on one phone screen: the work chosen, the questions as chips and counters,
 * the date (and reporting time for an event), and where — then "See the rate".
 */
export interface JobFormScreenProps {
  serviceName: string;
  questions: readonly RequirementQuestionView[];
  answers: Readonly<Record<string, unknown>>;
  onAnswer: (questionCode: string, value: unknown) => void;
  hiddenCodes?: readonly string[];

  requestedStart: string | null;
  onRequestedStart: (isoDate: string) => void;
  dateLabel?: string;
  dateHorizonDays?: number;
  reportingTime?: string | null;
  onReportingTime?: (time: string) => void;

  addressLine: string | null;
  onOpenAddress: () => void;
  addressPicker?: ReactNode;

  canContinue: boolean;
  isSaving: boolean;
  onContinue: () => void;
  saveError?: ReactNode;
  onBack: () => void;
  stepLabel?: string;
  title?: string;
  heading?: string;
  selectedWorkLabel: string | null;
  selectedWorkEyebrow?: string;
  onChangeWork?: () => void;
  aboutPanel?: ReactNode;
  afterQuestions?: ReactNode;
}

function formatDay(isoDate: string | null): string | null {
  if (isoDate === null) return null;
  const [year, month, day] = isoDate.split("-").map(Number);
  if (year === undefined || month === undefined || day === undefined) return null;
  return new Intl.DateTimeFormat("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "long",
  }).format(new Date(year, month - 1, day));
}

function fitsOnChips(question: RequirementQuestionView): boolean {
  const options = question.options ?? [];
  return options.length > 0 && options.length <= 8;
}

export function JobFormScreen({
  serviceName,
  questions,
  answers,
  onAnswer,
  hiddenCodes = [],
  requestedStart,
  onRequestedStart,
  dateLabel = "Start from",
  dateHorizonDays,
  reportingTime = null,
  onReportingTime,
  addressLine,
  onOpenAddress,
  addressPicker,
  canContinue,
  isSaving,
  onContinue,
  saveError,
  onBack,
  stepLabel = "Step 2 of 3",
  title = "Book a crew",
  heading = "Plan the crew",
  selectedWorkLabel,
  selectedWorkEyebrow = "Work selected",
  onChangeWork,
  aboutPanel,
  afterQuestions,
}: JobFormScreenProps) {
  const [dateOpen, setDateOpen] = useState(false);
  const [timeOpen, setTimeOpen] = useState(false);

  const counters = questions.filter(
    (question) => question.kind === "number" && !hiddenCodes.includes(question.code),
  );
  const others = questions.filter(
    (question) => question.kind !== "number" && !hiddenCodes.includes(question.code),
  );
  const counterHelp = counters
    .map((question) => question.help)
    .filter(Boolean)
    .join(" ");

  return (
    <MobileScreen
      title={title}
      onBack={onBack}
      step={stepLabel}
      reassurance="Free. Nothing is booked yet."
      action={
        <Button
          block
          onPress={onContinue}
          disabled={!canContinue}
          loading={isSaving}
          loadingLabel="Checking the rate"
          className="h-[50px] rounded-[11px]"
        >
          See the rate
        </Button>
      }
    >
      <View className="gap-4">
        <ScreenHeading eyebrow={serviceName} title={heading} />

        {selectedWorkLabel !== null && onChangeWork !== undefined ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${selectedWorkEyebrow}: ${selectedWorkLabel}. Change`}
            onPress={onChangeWork}
            className="min-h-14 flex-row items-center justify-between gap-3 rounded-[14px] border border-selected-line bg-selected-surface px-3.5 py-3 active:scale-[0.99]"
          >
            <View className="min-w-0 flex-1">
              <Text className="text-[11px] font-bold uppercase tracking-[1.1px] text-text-muted">
                {selectedWorkEyebrow}
              </Text>
              <Text className="mt-0.5 text-sm font-bold leading-5 text-text">
                {selectedWorkLabel}
              </Text>
            </View>
            <Text className="shrink-0 text-xs font-bold text-text-link">Change</Text>
          </Pressable>
        ) : (
          aboutPanel
        )}

        {others.map((question) => {
          const value = answers[question.code];
          return (
            <View key={question.code}>
              <FieldLabel>{question.label}</FieldLabel>
              {question.kind === "choice" && fitsOnChips(question) ? (
                <>
                  <ChipGroup
                    label={question.label}
                    name={question.code}
                    options={(question.options ?? []).map((option) => ({
                      value: option.value,
                      label: option.label,
                    }))}
                    value={typeof value === "string" ? value : null}
                    onChange={(next) => onAnswer(question.code, next)}
                  />
                  {(question.options ?? []).some((option) => option.description) ? (
                    <View className="mt-2">
                      <Disclosure
                        summary="What these mean"
                        hint={`${(question.options ?? []).length} options`}
                      >
                        <View className="gap-2">
                          {(question.options ?? [])
                            .filter((option) => option.description)
                            .map((option) => (
                              <View key={option.value}>
                                <Text className="text-sm font-semibold text-text">{option.label}</Text>
                                <Text className="text-sm text-text-secondary">{option.description}</Text>
                              </View>
                            ))}
                        </View>
                      </Disclosure>
                    </View>
                  ) : null}
                </>
              ) : question.kind === "boolean" ? (
                <Segmented
                  label={question.label}
                  name={question.code}
                  options={[
                    { value: "yes", label: "Yes" },
                    { value: "no", label: "No" },
                  ]}
                  value={value === true ? "yes" : value === false ? "no" : null}
                  onChange={(next) => onAnswer(question.code, next === "yes")}
                />
              ) : question.kind === "multi" ? (
                <MultiChoiceChips
                  question={question}
                  value={value}
                  onAnswer={(next) => onAnswer(question.code, next)}
                />
              ) : (
                <Field label={question.label} description={question.help}>
                  <Input
                    accessibilityLabel={question.label}
                    value={typeof value === "string" ? value : ""}
                    onChangeText={(text) => onAnswer(question.code, text)}
                  />
                </Field>
              )}
            </View>
          );
        })}

        {counters.length > 0 ? (
          <GridRows columns={2}>
            {counters.map((question) => {
              const floor = question.minimum ?? NUMBER_FLOOR;
              const current =
                typeof answers[question.code] === "number"
                  ? (answers[question.code] as number)
                  : floor;
              return (
                <CounterCard
                  key={question.code}
                  label={question.label}
                  value={current}
                  min={floor}
                  unit={question.label.toLowerCase()}
                  onChange={(next) => onAnswer(question.code, next)}
                />
              );
            })}
          </GridRows>
        ) : null}

        {counterHelp !== "" ? (
          <Text className="-mt-1 text-xs leading-5 text-text-muted">{counterHelp}</Text>
        ) : null}

        {afterQuestions}

        <View className="gap-2.5">
          {onReportingTime === undefined ? (
            <PickerRow
              label={dateLabel}
              value={formatDay(requestedStart)}
              placeholder="Choose a date"
              onOpen={() => setDateOpen(true)}
            />
          ) : (
            <GridRows columns={2}>
              <PickerRow
                label={dateLabel}
                value={formatDay(requestedStart)}
                placeholder="Choose a date"
                onOpen={() => setDateOpen(true)}
              />
              <PickerRow
                label="Reporting time"
                value={reportingTime === null ? null : formatReportingTime(reportingTime)}
                placeholder="Choose a time"
                onOpen={() => setTimeOpen(true)}
              />
            </GridRows>
          )}
          {onReportingTime !== undefined ? (
            <Text className="text-xs leading-5 text-text-muted">
              Staff report ready to work. One 8-hour shift; after that, overtime runs only when you
              approve it in the app.
            </Text>
          ) : null}
          <PickerRow
            label="Where"
            value={addressLine}
            placeholder="Choose where the work is"
            onOpen={onOpenAddress}
            trailing="word"
            emphasis
          />
        </View>

        {saveError}

        <DateSheet
          open={dateOpen}
          onOpenChange={setDateOpen}
          value={requestedStart}
          onSelect={onRequestedStart}
          title={dateLabel}
          description={onReportingTime === undefined ? undefined : "The day of the event."}
          horizonDays={dateHorizonDays}
          earliestOffsetDays={onReportingTime === undefined ? 0 : 1}
        />

        {onReportingTime !== undefined ? (
          <TimeSheet
            open={timeOpen}
            onOpenChange={setTimeOpen}
            value={reportingTime}
            options={reportingTimeOptions()}
            format={formatReportingTime}
            onSelect={onReportingTime}
          />
        ) : null}

        {addressPicker}
      </View>
    </MobileScreen>
  );
}

export function JobFormError({ message }: { message: string }) {
  return <ErrorState title="We could not save that" message={message} severity="error" inline />;
}
