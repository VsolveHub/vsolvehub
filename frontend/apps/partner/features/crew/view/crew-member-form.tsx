"use client";

import { crewPhoneE164, crewPhoneProblem } from "@vsolve/query";
import { Button, Card, ErrorState, Sheet, useT } from "@vsolve/ui";
import { useState } from "react";

import { crewProblems, type CrewRow } from "../adapters/roster";
import { CrewMemberFields } from "./crew-member-fields";
import type { CrewGender } from "./crew-gender";

/**
 * Adding one person to the roster.
 *
 * ## Four questions, because it is filled in on a site
 *
 * Name, number, man or woman, supervisor. Nothing else — no skills, no documents. A Partner adding
 * four workers before a shift is standing somewhere with one hand free, and a form that takes two
 * minutes per person is one they will fill in with placeholder names. A person counts toward the
 * roster the moment they are added: nobody checks documents.
 *
 * ## Why the number is required
 *
 * It is the identity. `add_crew_member` hashes it to resolve one person across every agency roster
 * they appear on, which is what makes the same-day double-booking check possible — including a
 * booking made through a different agency. A worker without a number is a worker who can be sold
 * to two customers for the same Tuesday. It is typed as ten digits after a fixed "+91".
 *
 * ## The duplicate hint is a hint
 *
 * Only the last four digits come back from the server, so a match is *probable* and the copy says
 * so. Refusing on it would be a bug the Partner cannot argue with when two workers share a suffix.
 * Django's check is on the full number and is the one that decides.
 */

export interface CrewMemberFormProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSubmit: (input: {
    displayName: string;
    phoneE164: string;
    isSupervisor: boolean;
    gender: CrewGender;
  }) => void;
  /** Called as the number is typed, so the screen can hint at a probable duplicate. */
  readonly onPhoneChange?: (phoneE164: string) => void;
  /** Someone already on the roster whose number ends the same way. */
  readonly probableDuplicate?: CrewRow | null;
  readonly pending?: boolean;
  readonly submitError?: string | null;
}

export function CrewMemberForm({
  open,
  onOpenChange,
  onSubmit,
  onPhoneChange,
  probableDuplicate = null,
  pending = false,
  submitError = null,
}: CrewMemberFormProps) {
  const t = useT();
  const [displayName, setDisplayName] = useState("");
  const [digits, setDigits] = useState("");
  const [isSupervisor, setIsSupervisor] = useState(false);
  /* Blank by default and never guessed from the name. A worker with nothing on file fills the
     headcount and no gendered slot, which the field's own helper text says. */
  const [gender, setGender] = useState<CrewGender>("");
  const [attempted, setAttempted] = useState(false);

  const problems = crewProblems({ display_name: displayName, phone_e164: digits }, t);
  const nameProblem = problems.find((problem) => problem.field === "display_name")?.message ?? null;

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={t("crew.form.title")}>
      <form
        className="flex flex-col gap-4"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          setAttempted(true);
          if (problems.length > 0) return;
          onSubmit({
            displayName: displayName.trim(),
            phoneE164: crewPhoneE164(digits),
            isSupervisor,
            gender,
          });
        }}
      >
        <CrewMemberFields
          name={displayName}
          onName={setDisplayName}
          nameError={attempted ? nameProblem : null}
          phoneDigits={digits}
          onPhoneDigits={(next) => {
            setDigits(next);
            onPhoneChange?.(crewPhoneProblem(next) === null ? crewPhoneE164(next) : "");
          }}
          showProblems={attempted}
          gender={gender}
          onGender={setGender}
          isSupervisor={isSupervisor}
          onSupervisor={setIsSupervisor}
          disabled={pending}
        />

        {probableDuplicate ? (
          <Card
            aria-live="polite"
            className="bg-surface-sunken p-3 text-sm leading-6 text-text-secondary"
          >
            {t("crew.form.duplicateHintPrefix")} <strong className="font-semibold text-text">
              {probableDuplicate.name}
            </strong>
            {t("crew.form.duplicateHintSuffix")}
          </Card>
        ) : null}

        {submitError ? (
          <ErrorState
            inline
            title={t("crew.form.errorTitle")}
            message={submitError}
            severity="error"
          />
        ) : null}

        <div className="flex gap-3">
          <Button type="submit" loading={pending} loadingLabel={t("crew.form.adding")}>
            {t("crew.form.submit")}
          </Button>
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            {t("common.cancel")}
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
