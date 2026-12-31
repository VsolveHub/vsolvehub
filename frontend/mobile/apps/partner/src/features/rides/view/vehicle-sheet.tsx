import { Button, Sheet, Text, useT } from "@vsolve/mobile-ui";
import { Image, View } from "react-native";

import { ART_RATIO, VEHICLE_ART } from "../art";
import type { CaptainStatus } from "../model/shell";
import type { VehicleType } from "../model/vehicle";
import { Note, Panel } from "./captain-kit";

type Vehicle = NonNullable<CaptainStatus["vehicle"]>;

/**
 * The captain's saved vehicle, to read only (Partner-Captain-Premium-V3.html "Your vehicle"): an
 * approved captain's vehicle is changed by support, so there is nothing to edit here.
 */
export function VehicleSheet({ vehicle, open, onClose }: { vehicle: Vehicle; open: boolean; onClose: () => void }) {
  const t = useT();
  const type = vehicle.vehicle_type as VehicleType;
  const fields = [
    { label: t("rides.vehicle.plate"), value: vehicle.registration_number },
    { label: t("rides.vehicle.model"), value: vehicle.make_model },
    { label: t("rides.vehicle.colour"), value: vehicle.colour },
  ];
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={t("rides.vehicle.title")}
      footer={
        <Button size="lg" block onPress={onClose}>
          {t("common.done")}
        </Button>
      }
    >
      <View className="gap-4">
        <View className="items-center gap-1">
          {VEHICLE_ART[type] ? (
            <Image
              source={VEHICLE_ART[type]}
              resizeMode="contain"
              style={{ width: 150, height: 150 / ART_RATIO }}
              accessibilityIgnoresInvertColors
            />
          ) : null}
          <Text className="text-xl font-extrabold text-text">{t(`rides.vehicleType.${type}`)}</Text>
        </View>
        <Panel className="gap-3">
          {fields.map((field) => (
            <View key={field.label} className="gap-0.5">
              <Text className="text-xs font-semibold text-text-muted">{field.label}</Text>
              <Text className="text-base font-extrabold text-text">{field.value}</Text>
            </View>
          ))}
        </Panel>
        <Note tone="muted">{t("rides.vehicle.locked")}</Note>
      </View>
    </Sheet>
  );
}
