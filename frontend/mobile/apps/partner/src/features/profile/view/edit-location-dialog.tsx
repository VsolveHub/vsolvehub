// Ported from frontend/apps/partner/features/profile/view/edit-location-dialog.tsx
import { describeError } from "@vsolve/query/native";
import { Button, COLOR_TOKENS, Dialog, Field, Input, Text, useT } from "@vsolve/mobile-ui";
import { MapPin } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";

import { useUpdatePartnerProfile } from "../queries";

export interface EditLocationDialogProps {
  open: boolean;
  currentLocation: string;
  onClose: () => void;
}

export function EditLocationDialog(props: EditLocationDialogProps) {
  if (!props.open) return null;
  return <EditLocationForm {...props} />;
}

function EditLocationForm({ currentLocation, onClose }: EditLocationDialogProps) {
  const t = useT();
  const [location, setLocation] = useState(currentLocation);
  const update = useUpdatePartnerProfile();

  const trimmed = location.trim();
  const isUnchanged = trimmed === currentLocation.trim();

  function save() {
    if (isUnchanged) return;
    update.mutate({ default_location_text: trimmed }, { onSuccess: onClose });
  }

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next && !update.isPending) onClose();
      }}
      title={t("me.profile.editLocation.title")}
      description={t("me.profile.editLocation.description")}
      footer={
        <View className="w-full flex-row items-center justify-end gap-2.5">
          <Button variant="ghost" onPress={onClose} disabled={update.isPending} className="rounded-xl px-4">
            {t("common.cancel")}
          </Button>
          <Button
            onPress={save}
            disabled={isUnchanged}
            loading={update.isPending}
            loadingLabel={t("common.saving")}
            className="rounded-xl px-5"
          >
            {t("common.save")}
          </Button>
        </View>
      }
    >
      <View className="gap-4 py-1">
        <Field
          label={t("me.profile.editLocation.addressLabel")}
          error={update.isError ? describeError(update.error, "mutation").message : undefined}
          description={t("me.profile.editLocation.hint")}
        >
          <View className="relative justify-center">
            <Input
              value={location}
              autoFocus
              onChangeText={setLocation}
              placeholder={t("me.profile.editLocation.example")}
              maxLength={240}
              className="pl-3.5 pr-14 font-medium"
            />
            <View pointerEvents="none" className="absolute right-3">
              <Text className="text-[11px] font-medium text-text-muted">{location.length}/240</Text>
            </View>
          </View>
        </Field>

        <View className="flex-row items-start gap-2.5 rounded-xl border border-line/80 bg-surface-sunken p-3">
          <View className="mt-0.5 shrink-0">
            <MapPin size={16} color={COLOR_TOKENS.textMuted} />
          </View>
          <Text className="min-w-0 flex-1 text-xs text-text-secondary">{t("me.profile.editLocation.notice")}</Text>
        </View>
      </View>
    </Dialog>
  );
}
