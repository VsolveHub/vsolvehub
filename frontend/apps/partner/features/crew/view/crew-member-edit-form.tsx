"use client";

import { Button, ErrorState, Sheet, useT } from "@vsolve/ui";
import { useMemo, useState } from "react";

import type { CrewMemberPatch } from "@/features/capability/adapters/wire";

import type { CrewRow } from "../adapters/roster";
import type { CrewGender } from "./crew-gender";
import { CrewMemberFields } from "./crew-member-fields";

export interface CrewMemberEditFormProps {
  readonly row: CrewRow | null;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSubmit: (membershipId: string, patch: CrewMemberPatch) => void;
  readonly pending?: boolean;
  readonly submitError?: string | null;
}

/**
 * Editing one person on this agency's roster — the same four things the add form asks.
 *
 * ## Three fields with three different rules, and the screen says which is which
 *
 * **The name is editable and it is this agency's name for them.** It writes a per-roster label,
 * not the shared crew record, so correcting a typo cannot rename the person on another agency's
 * screen.
 *
 * **The number is shown and not editable, and that is not a gap.** It *is* the identity: it is
 * hashed to resolve one person across every agency roster, which is what makes the same-day
 * double-booking check possible. A different number is a different person, so the way to "change"
 * it is to remove this person and add the other one.
 *
 * **Gender is editable, and the server decides whether the edit lands.** It is on the shared crew
 * record because a Customer's men/women split is checked against it, so it cannot be per-roster.
 * The field is offered unconditionally and a conflict comes back as `m2_crew_gender_conflict` —
 * a second agency really does have them, and Operations arbitrates with a reason. The screen does
 * not ask the server up front whether a worker is shared: that answer is the fact the roster
 * withholds `crew_member_id` to hide.
 *
 * There is no skills question and no document upload. Nobody checks a document before a person
 * counts toward the roster, so asking for one here would only be homework.
 */
export function CrewMemberEditForm({
  row,
  open,
  onOpenChange,
  onSubmit,
  pending = false,
  submitError = null,
}: CrewMemberEditFormProps) {
  const t = useT();
  /* Seeded once per mount rather than synced by an effect. The container keys this component on
     the membership being edited, so opening a different person remounts it with their values —
     which is also what stops a half-typed name leaking onto the next person the Partner opens. */
  const [displayName, setDisplayName] = useState(row?.name ?? "");
  const [isSupervisor, setIsSupervisor] = useState(row?.isSupervisor ?? false);
  const [gender, setGender] = useState<CrewGender>(row?.gender ?? "");

  const trimmedName = displayName.trim();
  const nameProblem = trimmedName === "" ? t("crew.edit.nameRequired") : null;

  const hasChanges = useMemo(
    () =>
      row !== null &&
      (trimmedName !== row.name || isSupervisor !== row.isSupervisor || gender !== row.gender),
    [gender, isSupervisor, row, trimmedName],
  );

  if (row === null) return null;

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!pending) onOpenChange(next);
      }}
      title={t("crew.edit.title", { name: row.name })}
    >
      <form
        className="flex flex-col gap-4"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (nameProblem !== null) return;
          onSubmit(row.membershipId, {
            display_name: trimmedName,
            is_supervisor: isSupervisor,
            gender,
          });
        }}
      >
        <CrewMemberFields
          name={displayName}
          onName={setDisplayName}
          nameError={nameProblem}
          phoneMasked={row.phoneMasked}
          showProblems
          gender={gender}
          onGender={setGender}
          isSupervisor={isSupervisor}
          onSupervisor={setIsSupervisor}
          disabled={pending}
        />

        {submitError ? (
          <ErrorState
            inline
            title={t("crew.edit.errorTitle")}
            message={submitError}
            severity="error"
          />
        ) : null}

        <div className="flex flex-wrap gap-3">
          <Button
            type="submit"
            disabled={!hasChanges || nameProblem !== null}
            loading={pending}
            loadingLabel={t("common.saving")}
          >
            {t("crew.edit.save")}
          </Button>
          <Button
            type="button"
            variant="ghost"
            disabled={pending}
            onClick={() => onOpenChange(false)}
          >
            {t("common.cancel")}
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
