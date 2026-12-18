// Ported from frontend/apps/partner/features/profile/view/service-preferences.tsx
import { Button, Input, Text, useT } from "@vsolve/mobile-ui";
import { View } from "react-native";
import { savedBase, type WorkBase } from "@vsolve/query/partner-preferences";
import { useState } from "react";

import { usePartnerApplication } from "../../application/queries";
import { WorkBasePicker } from "../../application/view/work-base-picker";
import { useUpdatePartnerProfile, type PartnerProfile } from "../queries";

export function ServicePreferences({ profile }: { profile: PartnerProfile }) {
  const t = useT();
  const application = usePartnerApplication();
  const save = useUpdatePartnerProfile();
  const [open, setOpen] = useState(false);
  const [bio, setBio] = useState<string>();
  const [base, setBase] = useState<WorkBase>();
  const [pending, setPending] = useState(false);
  if (application.data?.track !== "SERVICES") return null;

  function close() {
    setBio(undefined);
    setBase(undefined);
    setOpen(false);
    setPending(false);
  }

  return (
    <View className="flex flex-col gap-3">
      {!open ? <Button variant="outline" onPress={() => { save.reset(); setOpen(true); }}>{t("prefs.edit")}</Button> : <>
        <WorkBasePicker value={base ?? savedBase(profile)} disabled={save.isPending} onChange={setBase} onPending={setPending} />
        <Text className="text-sm font-semibold">{t("apply.about.bio.label")}</Text>
        <Input multiline accessibilityLabel={t("apply.about.bio.label")} value={bio ?? profile.biography}
          maxLength={2000} onChangeText={setBio} editable={!save.isPending} />
        {save.isError && <Text accessibilityRole="alert" className="text-danger-text">{t("prefs.error")}</Text>}
        <Button disabled={pending || (!base && bio === undefined) || save.isPending} loading={save.isPending}
          onPress={() => save.mutate({ ...(base && { work_base: base }), ...(bio !== undefined && { biography: bio }) }, { onSuccess: close })}>
          {t("prefs.save")}
        </Button>
        <Button disabled={save.isPending} variant="outline" onPress={close}>{t("common.cancel")}</Button>
      </>}
      {!open && save.isSuccess && <Text className="text-sm text-text-secondary">{t("prefs.saved")}</Text>}
    </View>
  );
}
