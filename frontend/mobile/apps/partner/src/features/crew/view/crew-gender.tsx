// Ported from frontend/apps/partner/features/crew/view/crew-gender.tsx
import { Field, Select, useT, type Translator } from "@vsolve/mobile-ui";

import type { CrewMemberRecord } from "@/features/capability/adapters/wire";

export type CrewGender = CrewMemberRecord["gender"];

function options(t: Translator["t"]): readonly { readonly value: CrewGender; readonly label: string }[] {
  return [
    { value: "", label: t("crew.gender.notRecorded") },
    { value: "MAN", label: t("crew.gender.man") },
    { value: "WOMAN", label: t("crew.gender.woman") },
    { value: "OTHER", label: t("crew.gender.other") },
    { value: "UNDISCLOSED", label: t("crew.gender.undisclosed") },
  ];
}

export function crewGenderLabel(gender: CrewGender, t: Translator["t"]): string {
  return options(t).find((option) => option.value === gender)?.label ?? t("crew.gender.notRecorded");
}

export function fillsNoGenderedSlot(gender: CrewGender): boolean {
  return gender === "" || gender === "OTHER" || gender === "UNDISCLOSED";
}

export function CrewGenderField({
  value,
  onChange,
  disabled = false,
}: {
  readonly value: CrewGender;
  readonly onChange: (gender: CrewGender) => void;
  readonly disabled?: boolean;
}) {
  const t = useT();
  return (
    <Field
      label={t("crew.gender.fieldLabel")}
      showOptional={false}
      description={t("crew.gender.fieldDescription")}
    >
      <Select
        value={value}
        disabled={disabled}
        options={options(t).map((option) => ({ value: option.value, label: option.label }))}
        onChange={(event) => onChange(event.target.value as CrewGender)}
      />
    </Field>
  );
}
