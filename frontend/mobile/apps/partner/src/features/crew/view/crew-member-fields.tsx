import { crewPhoneDigits, crewPhoneProblem, type CrewPhoneProblem } from "@vsolve/query/native";
import { Field, Input, Text, useT } from "@vsolve/mobile-ui";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { CrewGenderField, type CrewGender } from "./crew-gender";

/**
 * The four things a crew member is: a name, a mobile number, man or woman, supervisor or not.
 *
 * The add form and the edit form render this one component, so the two cannot drift into
 * different questions — and it mirrors the Partner website's `CrewMemberFields`. On an existing
 * person the number is shown, masked, and not editable: it is their identity across every
 * agency's roster, and a different number is a different person.
 *
 * The number is typed as ten digits after a fixed "+91", on a numeric keypad.
 */
export function CrewMemberFields({
  name,
  onName,
  nameError,
  phoneDigits,
  onPhoneDigits,
  phoneMasked,
  showProblems,
  gender,
  onGender,
  isSupervisor,
  onSupervisor,
  disabled = false,
}: {
  readonly name: string;
  readonly onName: (value: string) => void;
  readonly nameError?: string | null;
  readonly phoneDigits?: string;
  readonly onPhoneDigits?: (digits: string) => void;
  /** An existing person: their number, masked, read only. */
  readonly phoneMasked?: string;
  /** Show the local problems even on untouched fields — after a submit attempt. */
  readonly showProblems: boolean;
  readonly gender: CrewGender;
  readonly onGender: (value: CrewGender) => void;
  readonly isSupervisor: boolean;
  readonly onSupervisor: (value: boolean) => void;
  readonly disabled?: boolean;
}) {
  const t = useT();

  return (
    <>
      <Field
        label={t("crew.form.nameLabel")}
        description={t("crew.form.nameDescription")}
        error={nameError ?? undefined}
        required
      >
        <Input value={name} editable={!disabled} onChangeText={onName} autoComplete="off" />
      </Field>

      {phoneMasked === undefined ? (
        <CrewPhoneField
          digits={phoneDigits ?? ""}
          onDigits={onPhoneDigits ?? (() => undefined)}
          showProblem={showProblems}
          disabled={disabled}
        />
      ) : (
        <Field label={t("crew.form.phoneLabel")} description={t("crew.form.phoneLockedNote")}>
          <View className="min-h-11 justify-center rounded-control border border-line bg-surface-sunken px-3">
            <Text className="text-sm font-semibold text-text">{phoneMasked}</Text>
          </View>
        </Field>
      )}

      <CrewGenderField value={gender} onChange={onGender} disabled={disabled} />

      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: isSupervisor, disabled }}
        disabled={disabled}
        onPress={() => onSupervisor(!isSupervisor)}
        className="flex-row items-start gap-3"
      >
        <View
          className={
            isSupervisor
              ? "mt-0.5 h-5 w-5 rounded border border-action bg-action"
              : "mt-0.5 h-5 w-5 rounded border border-line"
          }
        />
        <View className="flex-1">
          <Text className="text-sm text-text-secondary">{t("crew.form.supervisorLabel")}</Text>
          <Text className="mt-0.5 text-xs leading-5 text-text-muted">
            {t("crew.form.supervisorHelp")}
          </Text>
        </View>
      </Pressable>
    </>
  );
}

const PHONE_PROBLEM_KEY: Record<CrewPhoneProblem, string> = {
  empty: "crew.form.phoneProblem.empty",
  too_short: "crew.form.phoneProblem.tooShort",
  bad_start: "crew.form.phoneProblem.badStart",
};

function CrewPhoneField({
  digits,
  onDigits,
  showProblem,
  disabled,
}: {
  readonly digits: string;
  readonly onDigits: (digits: string) => void;
  readonly showProblem: boolean;
  readonly disabled: boolean;
}) {
  const t = useT();
  const [touched, setTouched] = useState(false);
  const problem = crewPhoneProblem(digits);
  // A leading wrong digit is worth saying at once; "too short" only once they have stopped typing.
  const visible = problem !== null && (showProblem || touched || problem === "bad_start");
  const error = visible ? t(PHONE_PROBLEM_KEY[problem]) : undefined;

  return (
    <Field
      label={t("crew.form.phoneLabel")}
      description={t("crew.form.phoneDescription")}
      error={error}
      required
    >
      <View className="flex-row items-stretch gap-2">
        <View className="min-h-11 justify-center rounded-control border border-line bg-surface-sunken px-3">
          <Text className="text-sm font-semibold text-text-secondary">+91</Text>
        </View>
        <View className="flex-1">
          <Input
            keyboardType="number-pad"
            autoComplete="off"
            maxLength={14}
            placeholder="98765 43210"
            value={digits}
            editable={!disabled}
            accessibilityLabel={t("crew.form.phoneDigitsLabel")}
            onChangeText={(next) => onDigits(crewPhoneDigits(next))}
            onBlur={() => setTouched(true)}
          />
        </View>
      </View>
    </Field>
  );
}
