// Ported from frontend/apps/partner/features/crew/view/crew-member-form.tsx
import { Button, Card, ErrorState, Field, Input, Sheet, Text, useT } from "@vsolve/mobile-ui";
import { useState } from "react";
import { Pressable, View } from "react-native";

import type { CrewProblem, CrewRow } from "../adapters/roster";
import { CrewGenderField, type CrewGender } from "./crew-gender";

export function CrewMemberForm({
  open,
  onOpenChange,
  onSubmit,
  problems = [],
  probableDuplicate = null,
  pending = false,
  submitError = null,
  skillOptions = [],
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSubmit: (input: {
    displayName: string;
    phoneE164: string;
    isSupervisor: boolean;
    skillCodes: readonly string[];
    gender: CrewGender;
  }) => void;
  readonly problems?: readonly CrewProblem[];
  readonly probableDuplicate?: CrewRow | null;
  readonly pending?: boolean;
  readonly submitError?: string | null;
  readonly skillOptions?: readonly { readonly code: string; readonly label: string }[];
}) {
  const t = useT();
  const [displayName, setDisplayName] = useState("");
  const [phone, setPhone] = useState("");
  const [isSupervisor, setIsSupervisor] = useState(false);
  const [skillCodes, setSkillCodes] = useState<readonly string[]>([]);
  const [gender, setGender] = useState<CrewGender>("");
  const messageFor = (field: CrewProblem["field"]) => problems.find((problem) => problem.field === field)?.message;

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={t("crew.form.title")}>
      <View className="gap-4">
        <Field label={t("crew.form.nameLabel")} description={t("crew.form.nameDescription")} error={messageFor("display_name")} required>
          <Input value={displayName} onChangeText={setDisplayName} autoComplete="off" />
        </Field>
        <Field label={t("crew.form.phoneLabel")} description={t("crew.form.phoneDescription")} error={messageFor("phone_e164")} required>
          <Input value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="off" />
        </Field>
        {probableDuplicate ? (
          <Card className="bg-surface-sunken p-3">
            <Text className="text-sm leading-6 text-text-secondary">
              {t("crew.form.duplicateHintPrefix")}{" "}<Text className="font-semibold text-text">{probableDuplicate.name}</Text>{t("crew.form.duplicateHintSuffix")}
            </Text>
          </Card>
        ) : null}
        {skillOptions.length > 0 ? (
          <View>
            <Text className="text-sm font-semibold text-text">
              {t("crew.form.whatTheyDo")}{" "}<Text className="font-normal text-text-muted">{t("ui.serviceRating.optional")}</Text>
            </Text>
            <View className="mt-2 flex-row flex-wrap gap-2">
              {skillOptions.map((skill) => {
                const selected = skillCodes.includes(skill.code);
                return (
                  <Pressable
                    key={skill.code}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: selected }}
                    onPress={() =>
                      setSkillCodes((current) =>
                        selected ? current.filter((code) => code !== skill.code) : [...current, skill.code],
                      )
                    }
                    className={
                      selected
                        ? "min-h-11 flex-row items-center rounded-control border border-action bg-selected-surface px-3"
                        : "min-h-11 flex-row items-center rounded-control border border-line px-3"
                    }
                  >
                    <Text className="text-sm text-text-secondary">{skill.label}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : null}
        <CrewGenderField value={gender} onChange={setGender} disabled={pending} />
        <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: isSupervisor }} onPress={() => setIsSupervisor((value) => !value)} className="flex-row items-start gap-3">
          <View className={isSupervisor ? "mt-0.5 h-5 w-5 rounded border border-action bg-action" : "mt-0.5 h-5 w-5 rounded border border-line"} />
          <View className="flex-1">
            <Text className="text-sm text-text-secondary">{t("crew.form.supervisorLabel")}</Text>
            <Text className="mt-0.5 text-xs leading-5 text-text-muted">{t("crew.form.supervisorHelp")}</Text>
          </View>
        </Pressable>
        {submitError ? <ErrorState inline title={t("crew.form.errorTitle")} message={submitError} /> : null}
        <View className="flex-row gap-3">
          <Button
            loading={pending}
            loadingLabel={t("crew.form.adding")}
            onPress={() =>
              onSubmit({
                displayName,
                phoneE164: phone.trim().startsWith("+") ? phone.trim() : `+91${phone.replace(/\D/g, "")}`,
                isSupervisor,
                skillCodes,
                gender,
              })
            }
          >
            {t("crew.form.submit")}
          </Button>
          <Button variant="ghost" onPress={() => onOpenChange(false)}>
            {t("common.cancel")}
          </Button>
        </View>
      </View>
    </Sheet>
  );
}
