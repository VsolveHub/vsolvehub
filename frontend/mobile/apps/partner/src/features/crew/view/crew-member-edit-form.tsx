// Ported from frontend/apps/partner/features/crew/view/crew-member-edit-form.tsx
import { Button, ErrorState, Sheet, useT } from "@vsolve/mobile-ui";
import { useMemo, useState } from "react";
import { View } from "react-native";

import type { CrewMemberPatch } from "@/features/capability/adapters/wire";

import type { CrewRow } from "../adapters/roster";
import type { CrewGender } from "./crew-gender";
import { CrewMemberFields } from "./crew-member-fields";

/**
 * Editing one person on this agency's roster — the same four things the add form asks.
 *
 * The name is this agency's label for them (a per-roster name, so a typo fix cannot rename the
 * person on another agency's screen). The number is shown and not editable: it *is* the identity.
 * Gender is editable and the server decides whether the edit lands (`m2_crew_gender_conflict`).
 * No skills, no documents.
 *
 * Keyed by the container on the membership being edited, so opening a different person remounts
 * it with their values.
 */
export function CrewMemberEditForm({
  row,
  open,
  onOpenChange,
  onSubmit,
  pending = false,
  submitError = null,
}: {
  readonly row: CrewRow | null;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSubmit: (membershipId: string, patch: CrewMemberPatch) => void;
  readonly pending?: boolean;
  readonly submitError?: string | null;
}) {
  const t = useT();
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
      <View className="gap-4">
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
          <ErrorState inline title={t("crew.edit.errorTitle")} message={submitError} />
        ) : null}
        <View className="flex-row flex-wrap gap-3">
          <Button
            disabled={!hasChanges || nameProblem !== null}
            loading={pending}
            loadingLabel={t("common.saving")}
            onPress={() => {
              if (nameProblem !== null) return;
              onSubmit(row.membershipId, {
                display_name: trimmedName,
                is_supervisor: isSupervisor,
                gender,
              });
            }}
          >
            {t("crew.edit.save")}
          </Button>
          <Button variant="ghost" disabled={pending} onPress={() => onOpenChange(false)}>
            {t("common.cancel")}
          </Button>
        </View>
      </View>
    </Sheet>
  );
}
