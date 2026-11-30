// Ported from frontend/apps/customer/features/crew/view/crew-composer.tsx (its phone layout)
import { COLOR_TOKENS, Button, Text } from "@vsolve/mobile-ui";
import { Pressable, View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";

import { MobileScreen, ScreenHeading } from "@/features/booking/view/mobile-screen";
import type { RequirementQuestionView } from "@/features/requirement/adapters";

import {
  ROLE_COUNT_CAP,
  crewGenderTotals,
  roleGenderCount,
  rolePeopleCount,
  type CrewGender,
} from "../model/event-flow";
import { NUMBER_FLOOR } from "../model/size";
import { RoleIcon } from "./event-icons";

/**
 * Event staff · 2 — who do you need. One row per role with a men and a women stepper, the
 * crew summary in navy, and the days. The suggestion is a starting point, never a lock.
 */
export interface CrewComposerProps {
  roles: readonly RequirementQuestionView[];
  daysQuestion: RequirementQuestionView | null;
  answers: Readonly<Record<string, unknown>>;
  onRoleGender: (code: string, gender: CrewGender, value: number) => void;
  onDays: (value: number) => void;
  suggestion: number | null;
  suggestionBasis: string | null;
}

/** Token and web values: `info-text`, `signal-300`, `navy-700`, and the web's own
 *  `sky-600`/`orange-500`/`orange-400`/`orange-300` on the gender marks and totals. */
const INFO_TEXT = COLOR_TOKENS.textLink;
const SIGNAL_300 = "#ff9e63";
const NAVY_700 = COLOR_TOKENS.textLink;
const SKY_600 = "#0284c7";
const ORANGE_500 = "#f97316";

function countOf(value: unknown, floor: number): number {
  return typeof value === "number" && Number.isInteger(value) ? Math.max(floor, value) : floor;
}

export function CrewComposer({
  roles,
  daysQuestion,
  answers,
  onRoleGender,
  onDays,
  suggestion,
  suggestionBasis,
}: CrewComposerProps) {
  const totals = crewGenderTotals(roles, answers);

  return (
    <View className="gap-4">
      {suggestion !== null ? (
        <View className="flex-row items-start gap-3 rounded-[16px] border border-info-line bg-info-surface px-3.5 py-3">
          <View className="mt-0.5 size-7 shrink-0 items-center justify-center rounded-full bg-surface">
            <Svg width={16} height={16} viewBox="0 0 20 20" fill="none">
              <Path
                d="M10 17.5a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15ZM10 6.5v4M10 13.5h.01"
                stroke={INFO_TEXT}
                strokeWidth={1.8}
                strokeLinecap="round"
              />
            </Svg>
          </View>
          <Text className="min-w-0 flex-1 text-sm leading-5 text-text">
            {suggestionBasis === null
              ? "We have started you with"
              : `For ${suggestionBasis} we have started you with`}{" "}
            <Text className="font-bold">
              {`${suggestion} serving ${suggestion === 1 ? "person" : "staff"}`}
            </Text>
            . Adjust any role — the crew is yours to set.
          </Text>
        </View>
      ) : null}

      <View>
        <View className="mb-2 flex-row items-center justify-end gap-2 px-1">
          <GenderColumnLabel gender="men" />
          <GenderColumnLabel gender="women" />
        </View>

        <View className="gap-2">
          {roles.map((role) => {
            const men = roleGenderCount(answers, role.code, "men");
            const women = roleGenderCount(answers, role.code, "women");
            const people = rolePeopleCount(answers, role.code);
            return (
              <RoleRow
                key={role.code}
                role={role}
                men={men}
                women={women}
                chosen={people > 0}
                onMen={(next) => onRoleGender(role.code, "men", next)}
                onWomen={(next) => onRoleGender(role.code, "women", next)}
              />
            );
          })}
        </View>
      </View>

      <View className="flex-row flex-wrap items-center justify-between gap-3 rounded-[16px] bg-navy-900 px-4 py-3.5">
        <View className="min-w-0">
          <Text className="text-xs font-bold uppercase tracking-[1.2px] text-signal-300">
            Your crew summary
          </Text>
          <Text className="mt-0.5 text-sm leading-5 text-white/70">
            A supervisor on duty is included.
          </Text>
        </View>
        <View
          accessibilityLiveRegion="polite"
          className="shrink-0 flex-row flex-wrap items-baseline justify-end gap-x-4 gap-y-1"
        >
          <Text className="text-xl font-bold tabular-nums text-white">
            {totals.men} <Text className="text-sm font-semibold text-white/70">Men</Text>
          </Text>
          <Text className="text-xl font-bold tabular-nums text-[#fb923c]">
            {totals.women} <Text className="text-sm font-semibold text-[#fdba74cc]">Women</Text>
          </Text>
          <Text className="text-xl font-bold tabular-nums text-white">
            {totals.people} <Text className="text-sm font-semibold text-white/70">People</Text>
          </Text>
        </View>
      </View>

      {daysQuestion !== null ? (
        <DaysRow
          question={daysQuestion}
          value={countOf(answers[daysQuestion.code], daysQuestion.minimum ?? NUMBER_FLOOR)}
          onChange={onDays}
        />
      ) : null}

      {totals.people === 0 ? (
        <Text className="text-sm leading-5 text-text-secondary">
          You can continue with nobody yet. A live rate needs at least one person — add them here
          or come back.
        </Text>
      ) : null}
    </View>
  );
}

function Stepper({
  label,
  value,
  floor,
  cap,
  unit,
  onChange,
}: {
  label: string;
  value: number;
  floor: number;
  cap: number;
  unit: string;
  onChange: (value: number) => void;
}) {
  const fewerDisabled = value <= floor;
  const moreDisabled = value >= cap;
  return (
    <View accessibilityLabel={label} className="shrink-0 flex-row items-center justify-center gap-1">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Fewer ${unit}`}
        accessibilityState={{ disabled: fewerDisabled }}
        disabled={fewerDisabled}
        hitSlop={4}
        onPress={() => onChange(Math.max(floor, value - 1))}
        className={`size-9 shrink-0 items-center justify-center rounded-full border bg-surface ${
          fewerDisabled ? "border-line" : "border-warm-300 active:bg-surface-hover"
        }`}
      >
        <Text className={`text-lg leading-none ${fewerDisabled ? "text-warm-400" : "text-text-secondary"}`}>
          −
        </Text>
      </Pressable>
      <Text
        accessibilityLiveRegion="polite"
        accessibilityLabel={`${value} ${unit}`}
        className="min-w-6 text-center text-base font-bold tabular-nums text-text"
      >
        {value}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`More ${unit}`}
        accessibilityState={{ disabled: moreDisabled }}
        disabled={moreDisabled}
        hitSlop={4}
        onPress={() => onChange(Math.min(cap, value + 1))}
        className={`size-9 shrink-0 items-center justify-center rounded-full border bg-surface ${
          moreDisabled ? "border-line" : "border-navy-900 active:bg-navy-50"
        }`}
      >
        <Text className={`text-lg leading-none ${moreDisabled ? "text-warm-400" : "text-navy-900"}`}>
          +
        </Text>
      </Pressable>
    </View>
  );
}

function GenderColumnLabel({ gender }: { gender: CrewGender }) {
  return (
    <View className="w-[116px] flex-row items-center justify-center gap-1">
      <GenderGlyph gender={gender} />
      <Text className="text-xs font-bold text-text">{gender === "men" ? "Men" : "Women"}</Text>
    </View>
  );
}

function GenderGlyph({ gender }: { gender: CrewGender }) {
  if (gender === "men") {
    return (
      <Svg width={14} height={14} viewBox="0 0 16 16" fill="none">
        <Circle cx="7" cy="9.5" r="3.2" stroke={SKY_600} strokeWidth={1.5} />
        <Path d="M9.4 7.1 13 3.5M10.2 3.5H13v2.8" stroke={SKY_600} strokeWidth={1.5} strokeLinecap="round" />
      </Svg>
    );
  }
  return (
    <Svg width={14} height={14} viewBox="0 0 16 16" fill="none">
      <Circle cx="8" cy="6.2" r="3.1" stroke={ORANGE_500} strokeWidth={1.5} />
      <Path d="M8 9.4v4.2M6.1 11.8h3.8" stroke={ORANGE_500} strokeWidth={1.5} strokeLinecap="round" />
    </Svg>
  );
}

function RoleRow({
  role,
  men,
  women,
  chosen,
  onMen,
  onWomen,
}: {
  role: RequirementQuestionView;
  men: number;
  women: number;
  chosen: boolean;
  onMen: (value: number) => void;
  onWomen: (value: number) => void;
}) {
  return (
    <View
      className={`gap-3 rounded-[16px] border px-3 py-3 ${
        chosen ? "border-selected-line bg-selected-surface" : "border-line bg-surface"
      }`}
    >
      <View className="min-w-0 flex-row items-start gap-3">
        <View
          className={`size-11 shrink-0 items-center justify-center rounded-[12px] ${
            chosen ? "bg-navy-900" : "bg-action-surface"
          }`}
        >
          <RoleIcon code={role.code} color={chosen ? SIGNAL_300 : NAVY_700} />
        </View>
        <View className="min-w-0 flex-1">
          <Text className="text-sm font-bold leading-5 text-text">{role.label}</Text>
          {role.help ? (
            <Text className="mt-0.5 text-xs leading-4 text-text-secondary">{role.help}</Text>
          ) : null}
        </View>
      </View>

      <View className="flex-row items-center justify-end gap-2">
        <View className="w-[116px] items-center">
          <Stepper
            label={`Men, ${role.label}`}
            value={men}
            floor={0}
            cap={ROLE_COUNT_CAP}
            unit={`men for ${role.label.toLowerCase()}`}
            onChange={onMen}
          />
        </View>
        <View className="w-[116px] items-center">
          <Stepper
            label={`Women, ${role.label}`}
            value={women}
            floor={0}
            cap={ROLE_COUNT_CAP}
            unit={`women for ${role.label.toLowerCase()}`}
            onChange={onWomen}
          />
        </View>
      </View>
    </View>
  );
}

function DaysRow({
  question,
  value,
  onChange,
}: {
  question: RequirementQuestionView;
  value: number;
  onChange: (value: number) => void;
}) {
  const floor = question.minimum ?? NUMBER_FLOOR;
  return (
    <View className="flex-row items-center gap-3 rounded-[16px] border border-line bg-surface px-3 py-2.5">
      <View className="min-w-0 flex-1">
        <Text className="text-sm font-bold leading-5 text-text">For how many days?</Text>
        <Text className="mt-0.5 text-xs leading-4 text-text-secondary">
          {question.help ?? "Consecutive days, 8-hour shifts."}
        </Text>
      </View>
      <Stepper
        label="For how many days?"
        value={value}
        floor={floor}
        cap={60}
        unit={question.label.toLowerCase()}
        onChange={onChange}
      />
    </View>
  );
}

export interface CrewScreenProps extends CrewComposerProps {
  serviceName: string;
  onContinue: () => void;
  onBack: () => void;
}

export function CrewScreen({ serviceName, onContinue, onBack, ...composer }: CrewScreenProps) {
  return (
    <MobileScreen
      title="Book event staff"
      onBack={onBack}
      step="Step 2 of 3"
      reassurance="Free. Nothing is booked yet."
      action={
        <View className="flex-row gap-3">
          <Button variant="outline" onPress={onBack} className="h-[50px] min-w-[88px] rounded-[11px]">
            Back
          </Button>
          <View className="flex-1">
            <Button block onPress={onContinue} className="h-[50px] rounded-[11px]">
              Continue to Date & Venue
            </Button>
          </View>
        </View>
      }
    >
      <View className="gap-4">
        <ScreenHeading eyebrow={serviceName} title="Who do you need?" />
        <CrewComposer {...composer} />
      </View>
    </MobileScreen>
  );
}
