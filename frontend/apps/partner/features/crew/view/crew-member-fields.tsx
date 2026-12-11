"use client";

import { crewPhoneDigits, crewPhoneProblem, type CrewPhoneProblem } from "@vsolve/query";
import { Field, Input, useT } from "@vsolve/ui";
import { useState } from "react";

import { CrewGenderField, type CrewGender } from "./crew-gender";

/**
 * The four things a crew member is: a name, a mobile number, man or woman, supervisor or not.
 *
 * The add form and the edit form render this one component, so the two cannot drift into
 * different questions. (On an existing person the number is shown, masked, and not editable — it
 * is their identity across every agency's roster, and a different number is a different person.)
 *
 * The number is typed as ten digits after a fixed "+91": the screen refuses letters and a wrong
 * country code by not offering them, and says what is wrong in words as soon as the lead leaves
 * the field.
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
  /** The ten digits being typed — an add. Ignored when `phoneMasked` is given. */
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
        <Input
          value={name}
          disabled={disabled}
          onChange={(event) => onName(event.target.value)}
          autoComplete="off"
        />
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
          <p className="flex min-h-11 items-center rounded-control border border-line bg-surface-sunken px-3 text-sm font-semibold text-text">
            {phoneMasked}
          </p>
        </Field>
      )}

      <CrewGenderField value={gender} onChange={onGender} disabled={disabled} />

      <label className="flex items-start gap-3 text-sm text-text-secondary">
        <input
          type="checkbox"
          checked={isSupervisor}
          disabled={disabled}
          onChange={(event) => onSupervisor(event.target.checked)}
          className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--color-action)]"
        />
        <span>
          {t("crew.form.supervisorLabel")}
          <span className="mt-0.5 block text-xs leading-5 text-text-muted">
            {t("crew.form.supervisorHelp")}
          </span>
        </span>
      </label>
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
      <div className="flex items-stretch gap-2">
        <span
          aria-hidden
          className="flex min-h-11 items-center rounded-control border border-line bg-surface-sunken px-3 text-sm font-semibold text-text-secondary"
        >
          +91
        </span>
        <Input
          type="tel"
          inputMode="numeric"
          autoComplete="off"
          maxLength={14}
          placeholder="98765 43210"
          value={digits}
          disabled={disabled}
          aria-label={t("crew.form.phoneDigitsLabel")}
          onChange={(event) => onDigits(crewPhoneDigits(event.target.value))}
          onBlur={() => setTouched(true)}
        />
      </div>
    </Field>
  );
}
