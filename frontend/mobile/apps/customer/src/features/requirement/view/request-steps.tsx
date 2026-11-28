// Ported from frontend/apps/customer/features/project-request/view/what-screen.tsx,
// where-when-screen.tsx and visits-send-screen.tsx — the same fields, rules and words, in this
// app's own card design.
import type { Schemas } from "@vsolve/api-client";
import { ErrorState, Input, Spinner, Text } from "@vsolve/mobile-ui";
import { describeError, isLifecycleUnsupported } from "@vsolve/query/native";
import { CheckCircle2, Circle, Plus } from "lucide-react-native";
import type { ReactNode } from "react";
import { FlatList, Pressable, View } from "react-native";

import type { RequirementQuestionView } from "../adapters";
import { shouldShowTextQuestion } from "../model/event-brief";
import {
  FLEXIBILITY_OPTIONS,
  VISIT_FIRST_REASSURANCE,
  answerLabel,
  localDate,
  toggleValue,
  type OfferedDay,
} from "../model/request-flow";

type Address = Schemas["Address"];

/* --------------------------------------------------------------------------
   Shared pieces
   -------------------------------------------------------------------------- */

function OptionCard({
  label,
  description,
  checked,
  multi = false,
  onPress,
}: {
  label: string;
  description?: string;
  checked: boolean;
  multi?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole={multi ? "checkbox" : "radio"}
      accessibilityState={{ checked }}
      accessibilityLabel={label}
      onPress={onPress}
      className={`min-h-11 flex-row items-center justify-between rounded-2xl p-4 shadow-2xs ${
        checked
          ? "border-2 border-[#EA580C] bg-[#FFF8F3]"
          : "border border-slate-200 bg-white active:bg-slate-50"
      }`}
    >
      <View className="min-w-0 flex-1 pr-3">
        <Text
          className={`text-sm ${checked ? "font-bold text-[#0B1B3D]" : "font-semibold text-slate-700"}`}
        >
          {label}
        </Text>
        {description ? (
          <Text className="mt-0.5 text-xs text-slate-500">{description}</Text>
        ) : null}
      </View>
      {checked ? <CheckCircle2 size={20} color="#EA580C" /> : <Circle size={20} color="#CBD5E1" />}
    </Pressable>
  );
}

function SectionLabel({ children }: { children: ReactNode }) {
  return <Text className="text-base font-bold text-[#0B1B3D]">{children}</Text>;
}

/** The primary action at the foot of a step. */
export function StepButton({
  label,
  busyLabel,
  disabled,
  busy,
  onPress,
}: {
  label: string;
  busyLabel: string;
  disabled: boolean;
  busy: boolean;
  onPress: () => void;
}) {
  const blocked = disabled || busy;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: blocked, busy }}
      disabled={blocked}
      onPress={onPress}
      className={`mt-2 min-h-11 w-full items-center justify-center rounded-xl py-3.5 shadow-2xs ${
        busy ? "bg-slate-300" : disabled ? "bg-slate-200" : "bg-[#EA580C] active:bg-[#C2410C]"
      }`}
    >
      {busy ? (
        <View className="flex-row items-center gap-2">
          <Spinner size="sm" color="#ffffff" />
          <Text className="text-base font-bold text-white">{busyLabel}</Text>
        </View>
      ) : (
        <Text className={`text-base font-bold ${disabled ? "text-slate-500" : "text-white"}`}>
          {label}
        </Text>
      )}
    </Pressable>
  );
}

/* --------------------------------------------------------------------------
   Step: What needs doing?
   -------------------------------------------------------------------------- */

function selectedValues(value: unknown): readonly string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : [];
}

/**
 * One catalogue question, with the control its kind calls for.
 *
 * Answers go to the server in the shape its validator expects: a code for a choice, a list of
 * codes for a multi-select, `true`/`false` for yes-no, a number for a quantity.
 */
export function QuestionField({
  question,
  value,
  onAnswer,
}: {
  question: RequirementQuestionView;
  value: unknown;
  onAnswer: (value: unknown) => void;
}) {
  const options = question.options ?? [];
  return (
    <View className="gap-2.5">
      <SectionLabel>{question.label}</SectionLabel>

      {question.kind === "choice" ? (
        <View className="gap-2.5" accessibilityRole="radiogroup">
          {options.map((option) => (
            <OptionCard
              key={option.value}
              label={option.label}
              description={option.description}
              checked={value === option.value}
              onPress={() => onAnswer(option.value)}
            />
          ))}
        </View>
      ) : null}

      {question.kind === "multi" ? (
        <View className="gap-2.5">
          {options.map((option) => (
            <OptionCard
              key={option.value}
              multi
              label={option.label}
              description={option.description}
              checked={selectedValues(value).includes(option.value)}
              onPress={() => onAnswer(toggleValue(selectedValues(value), option.value))}
            />
          ))}
        </View>
      ) : null}

      {question.kind === "boolean" ? (
        <View className="flex-row gap-3" accessibilityRole="radiogroup">
          {[
            { label: "Yes", answer: true },
            { label: "No", answer: false },
          ].map((choice) => {
            const checked = value === choice.answer;
            return (
              <Pressable
                key={choice.label}
                accessibilityRole="radio"
                accessibilityState={{ checked }}
                onPress={() => onAnswer(choice.answer)}
                className={`min-h-11 flex-1 items-center justify-center rounded-2xl py-3.5 ${
                  checked
                    ? "border-2 border-[#EA580C] bg-[#FFF8F3]"
                    : "border border-slate-200 bg-white active:bg-slate-50"
                }`}
              >
                <Text
                  className={`text-sm ${checked ? "font-bold text-[#EA580C]" : "font-semibold text-slate-700"}`}
                >
                  {choice.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {question.kind === "number" ? (
        <Input
          accessibilityLabel={question.label}
          value={typeof value === "number" ? String(value) : ""}
          onChangeText={(text) => {
            const digits = text.replace(/\D/g, "");
            onAnswer(digits === "" ? null : Number(digits));
          }}
          keyboardType="number-pad"
          placeholder={question.help ?? question.label}
          className="rounded-2xl border border-slate-200 bg-white p-3.5 text-sm"
        />
      ) : null}

      {question.kind === "text" ? (
        <Input
          accessibilityLabel={question.label}
          value={typeof value === "string" ? value : ""}
          onChangeText={(text) => onAnswer(text)}
          placeholder={question.help ?? question.label}
          className="rounded-2xl border border-slate-200 bg-white p-3.5 text-sm"
        />
      ) : null}

      {question.help !== undefined && (question.kind === "choice" || question.kind === "multi") ? (
        <Text className="text-xs text-slate-500">{question.help}</Text>
      ) : null}
    </View>
  );
}

export function WhatStep({
  questions,
  answers,
  onAnswer,
}: {
  questions: readonly RequirementQuestionView[];
  answers: Readonly<Record<string, unknown>>;
  onAnswer: (code: string, value: unknown) => void;
}) {
  return (
    <View className="gap-5 pt-1">
      {questions.map((question) =>
        shouldShowTextQuestion(question, questions, answers) ? (
          <QuestionField
            key={question.code}
            question={question}
            value={answers[question.code]}
            onAnswer={(value) => onAnswer(question.code, value)}
          />
        ) : null,
      )}
    </View>
  );
}

/* --------------------------------------------------------------------------
   Step: Where and when?
   -------------------------------------------------------------------------- */

const SHORT_WEEKDAY = new Intl.DateTimeFormat("en-IN", { weekday: "short" });
const DAY_MONTH = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short" });

/** "Today" and "Tomorrow" beat a weekday name; after that the name is clearer. */
function relativeName(day: OfferedDay): string {
  if (day.offset === 0) return "Today";
  if (day.offset === 1) return "Tomorrow";
  return SHORT_WEEKDAY.format(day.date);
}

export function WhereWhenStep({
  addresses,
  addressesLoading,
  addressId,
  onAddress,
  onAddAddress,
  days,
  requestedStart,
  onRequestedStart,
  flexibilityDays,
  onFlexibilityDays,
  eventMode,
  visitFirst,
  setupAccess,
}: {
  addresses: readonly Address[];
  addressesLoading: boolean;
  addressId: string | null;
  onAddress: (addressId: string) => void;
  onAddAddress: () => void;
  days: readonly OfferedDay[];
  requestedStart: string | null;
  onRequestedStart: (isoDate: string) => void;
  flexibilityDays: number;
  onFlexibilityDays: (days: number) => void;
  eventMode: boolean;
  visitFirst: boolean;
  setupAccess: ReactNode;
}) {
  // Either shape drops the flexibility band: an event happens on one date, and a visit is
  // booked for one.
  const singleDate = eventMode || visitFirst;

  return (
    <View className="gap-5 pt-1">
      <View className="gap-2.5">
        <SectionLabel>{eventMode ? "Where is the event?" : "Where is the work?"}</SectionLabel>
        {addressesLoading ? (
          <View className="flex-row items-center gap-2 py-2">
            <Spinner size="sm" />
            <Text className="text-sm text-slate-600">Loading your addresses</Text>
          </View>
        ) : addresses.length === 0 ? (
          <View className="items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-4">
            <Text className="text-sm font-semibold text-slate-700">No saved addresses found</Text>
          </View>
        ) : (
          addresses.map((address) => {
            const checked = addressId === address.id;
            return (
              <Pressable
                key={address.id}
                accessibilityRole="radio"
                accessibilityState={{ checked }}
                accessibilityLabel={address.label}
                onPress={() => onAddress(address.id)}
                className={`min-h-11 flex-row items-center justify-between rounded-2xl p-4 shadow-2xs ${
                  checked
                    ? "border-2 border-[#EA580C] bg-[#FFF8F3]"
                    : "border border-slate-200 bg-white active:bg-slate-50"
                }`}
              >
                <View className="min-w-0 flex-1 pr-3">
                  <View className="flex-row items-center gap-2">
                    <Text className="text-sm font-bold text-[#0B1B3D]">{address.label}</Text>
                    {address.is_default ? (
                      <View className="rounded-full bg-slate-100 px-2 py-0.5">
                        <Text className="text-[10px] font-semibold text-slate-600">Default</Text>
                      </View>
                    ) : null}
                  </View>
                  <Text className="mt-1 text-xs leading-relaxed text-slate-600">
                    {address.line1}
                    {address.locality ? `, ${address.locality}` : ""}
                  </Text>
                </View>
                {checked ? (
                  <CheckCircle2 size={22} color="#EA580C" />
                ) : (
                  <Circle size={22} color="#CBD5E1" />
                )}
              </Pressable>
            );
          })
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={addresses.length === 0 ? "Add an address" : "Add a new address"}
          onPress={onAddAddress}
          className="min-h-11 flex-row items-center justify-center gap-2 rounded-2xl border border-slate-300 bg-white py-3 shadow-2xs active:bg-slate-50"
        >
          <Plus size={18} color="#0B1B3D" />
          <Text className="text-sm font-bold text-[#0B1B3D]">
            {addresses.length === 0 ? "Add an address" : "Add a new address"}
          </Text>
        </Pressable>
        {eventMode ? (
          <Text className="text-xs leading-5 text-slate-500">
            Venue not booked yet? Give your home address — the decorator plans with you first.
          </Text>
        ) : null}
      </View>

      <View className="gap-2.5">
        <SectionLabel>
          {eventMode ? "Event date" : visitFirst ? "When should the pro come?" : "Ready to start"}
        </SectionLabel>
        <FlatList
          horizontal
          data={days}
          keyExtractor={(day) => day.iso}
          showsHorizontalScrollIndicator={false}
          className="-mx-1"
          contentContainerClassName="gap-2 px-1"
          renderItem={({ item: day }) => {
            const checked = requestedStart === day.iso;
            return (
              <Pressable
                accessibilityRole="radio"
                accessibilityState={{ checked }}
                accessibilityLabel={`${relativeName(day)}, ${DAY_MONTH.format(day.date)}`}
                onPress={() => onRequestedStart(day.iso)}
                className={`min-h-11 items-center justify-center rounded-2xl px-3.5 py-2.5 shadow-2xs ${
                  checked
                    ? "border-2 border-blue-600 bg-[#EFF6FF]"
                    : "border border-slate-200 bg-white active:bg-slate-50"
                }`}
              >
                <Text
                  className={`text-xs ${checked ? "font-bold text-[#0B1B3D]" : "font-semibold text-slate-700"}`}
                >
                  {relativeName(day)}
                </Text>
                <Text className="text-[11px] text-slate-500">{DAY_MONTH.format(day.date)}</Text>
              </Pressable>
            );
          }}
        />
        {visitFirst && !eventMode ? (
          <Text className="text-xs leading-5 text-slate-500">{VISIT_FIRST_REASSURANCE}</Text>
        ) : null}
      </View>

      {singleDate ? null : (
        <View className="gap-2.5">
          <SectionLabel>How firm is that date?</SectionLabel>
          <View className="flex-row gap-2" accessibilityRole="radiogroup">
            {FLEXIBILITY_OPTIONS.map((option) => {
              const checked = flexibilityDays === option.value;
              return (
                <Pressable
                  key={option.value}
                  accessibilityRole="radio"
                  accessibilityState={{ checked }}
                  onPress={() => onFlexibilityDays(option.value)}
                  className={`min-h-11 flex-1 items-center justify-center rounded-2xl py-2.5 shadow-2xs ${
                    checked
                      ? "border-2 border-blue-600 bg-[#EFF6FF]"
                      : "border border-slate-200 bg-white active:bg-slate-50"
                  }`}
                >
                  <Text
                    className={`text-xs ${checked ? "font-bold text-[#0B1B3D]" : "font-semibold text-slate-700"}`}
                  >
                    {option.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      )}

      {setupAccess}
    </View>
  );
}

/* --------------------------------------------------------------------------
   Step: Choose visits and send
   -------------------------------------------------------------------------- */

const SUMMARY_DAY = new Intl.DateTimeFormat("en-IN", {
  weekday: "short",
  day: "numeric",
  month: "short",
});

export function RequestSummary({
  serviceName,
  questions,
  answers,
  address,
  requestedStart,
  flexibilityDays,
  eventMode,
  visitFirst,
}: {
  serviceName: string;
  questions: readonly RequirementQuestionView[];
  answers: Readonly<Record<string, unknown>>;
  address: Address | null;
  requestedStart: string | null;
  flexibilityDays: number;
  eventMode: boolean;
  visitFirst: boolean;
}) {
  const facts: { label: string; value: string }[] = [];
  for (const question of questions) {
    const value = answerLabel(question, answers[question.code]);
    if (value !== null) facts.push({ label: question.label, value });
  }
  const start = requestedStart === null ? null : localDate(requestedStart);
  const singleDate = eventMode || visitFirst;

  return (
    <View className="gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 shadow-2xs">
      <Text className="text-xs font-bold uppercase tracking-wider text-slate-500">
        Request Summary
      </Text>

      <View className="gap-0.5">
        <Text className="text-xs text-slate-500">Service</Text>
        <Text className="text-sm font-bold text-[#0B1B3D]">{serviceName}</Text>
      </View>

      {facts.map((fact) => (
        <View key={fact.label} className="gap-0.5">
          <Text className="text-xs text-slate-500">{fact.label}</Text>
          <Text className="text-sm font-bold text-[#0B1B3D]">{fact.value}</Text>
        </View>
      ))}

      <View className="gap-0.5">
        <Text className="text-xs text-slate-500">{eventMode ? "Venue" : "Site address"}</Text>
        <Text className="text-sm font-bold text-[#0B1B3D]">
          {address === null ? "No address selected" : `${address.label} — ${address.line1}`}
        </Text>
      </View>

      <View className="gap-0.5">
        <Text className="text-xs text-slate-500">
          {eventMode ? "Event date" : visitFirst ? "Pro comes from" : "Start date"}
        </Text>
        <Text className="text-sm font-bold text-[#0B1B3D]">
          {start === null ? "Not specified" : SUMMARY_DAY.format(start)}
          {singleDate
            ? ""
            : ` ${flexibilityDays > 0 ? `(± ${flexibilityDays} days)` : "(Exact date)"}`}
        </Text>
      </View>
    </View>
  );
}

/* --------------------------------------------------------------------------
   Refusals, shown where they happened
   -------------------------------------------------------------------------- */

export function FlowNotices({
  writeError,
  choosePlanError,
  chooseVisitSlotsError,
  submitError,
  problem,
}: {
  writeError: unknown;
  choosePlanError: unknown;
  chooseVisitSlotsError: unknown;
  submitError: string | null;
  problem: string | null;
}) {
  return (
    <View className="gap-3">
      {writeError !== null && writeError !== undefined ? (
        <ErrorState
          inline
          severity="error"
          title="We could not save that"
          message={
            isLifecycleUnsupported(writeError)
              ? "We do not take requests for this service yet. Nothing you entered has been sent."
              : describeError(writeError, "mutation").message
          }
        />
      ) : null}
      {choosePlanError !== null && choosePlanError !== undefined ? (
        <ErrorState
          inline
          severity="error"
          title="We could not save that choice"
          message={describeError(choosePlanError, "mutation").message}
        />
      ) : null}
      {chooseVisitSlotsError !== null && chooseVisitSlotsError !== undefined ? (
        <ErrorState
          inline
          severity="error"
          title="We could not save those visit times"
          message={describeError(chooseVisitSlotsError, "mutation").message}
        />
      ) : null}
      {submitError !== null ? (
        <ErrorState inline severity="error" title="We could not send that" message={submitError} />
      ) : null}
      {problem !== null ? (
        <ErrorState inline severity="error" title="We could not send that" message={problem} />
      ) : null}
    </View>
  );
}
