import { Dialog, Text, useT } from "@vsolve/mobile-ui";
import { View } from "react-native";

import type { StayProperty } from "../model";
import { Button } from "./stays-controls";
import { VisitingHours } from "./visiting-hours";

export function VisitingHoursSheet({
  open,
  onOpenChange,
  property,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  property: StayProperty | null;
}) {
  const t = useT();
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t("stays.visitingHours.heading")} description={t("stays.visitingHours.intro")}>
      {open && property ? (
        <VisitingHours
          key={property.id}
          property={property}
          frame={(form, { save, saving, saved, error }) => (
            <View className="gap-4 py-2">
              {form}
              {error ? <Text accessibilityRole="alert" className="text-sm text-danger-text">{error}</Text> : null}
              {saved ? <Text className="text-sm text-success-text">{t("stays.visitingHours.saved")}</Text> : null}
              <Button loading={saving} loadingLabel={t("stays.visitingHours.saving")} onPress={save}>{t("stays.visitingHours.save")}</Button>
            </View>
          )}
        />
      ) : null}
    </Dialog>
  );
}
