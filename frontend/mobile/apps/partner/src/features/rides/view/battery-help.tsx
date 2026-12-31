import { Button, PALETTE, Select, Sheet, Text, useT } from "@vsolve/mobile-ui";
import * as Device from "expo-device";
import * as IntentLauncher from "expo-intent-launcher";
import { Settings } from "lucide-react-native";
import { useState } from "react";
import { Linking, View } from "react-native";

import { BATTERY_MAKERS, BATTERY_STEP_COUNT, batteryMaker, type BatteryMaker } from "../model/duty-setup";

async function openBatterySettings(): Promise<void> {
  try {
    // The list of apps' battery settings. We never ask for REQUEST_IGNORE_BATTERY_OPTIMIZATIONS:
    // Google Play restricts it (brief §5.13).
    await IntentLauncher.startActivityAsync(IntentLauncher.ActivityAction.IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
  } catch {
    await Linking.openSettings();
  }
}

/**
 * Battery help as a bottom sheet (Partner-Captain-Premium-V3.html "Keep VSolve running"): the steps
 * for this phone's maker, picked by itself and changeable, so the phone does not stop the app
 * while on duty. Closing it, by Done or a swipe, counts as read.
 */
export function BatteryHelpSheet({
  open,
  onClose,
  doneLabel,
}: {
  open: boolean;
  onClose: () => void;
  doneLabel?: string;
}) {
  const t = useT();
  const [maker, setMaker] = useState<BatteryMaker>(() => batteryMaker(Device.manufacturer));
  const steps = Array.from({ length: BATTERY_STEP_COUNT[maker] }, (_, index) => t(`rides.battery.${maker}.${index + 1}`));
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={t("rides.battery.title")}
      description={t("rides.battery.description")}
      footer={
        <Button size="lg" block onPress={onClose}>
          {doneLabel ?? t("common.done")}
        </Button>
      }
    >
      <View className="gap-4">
        <Text className="text-sm text-text-secondary">{t("rides.battery.intro")}</Text>
        <View className="gap-1.5">
          <Text className="text-xs font-semibold text-text-muted">{t("rides.battery.phone")}</Text>
          <Select
            value={maker}
            options={BATTERY_MAKERS.map((value) => ({ value, label: t(`rides.battery.maker.${value}`) }))}
            onChange={(event) => setMaker(event.target.value as BatteryMaker)}
          />
        </View>
        <View className="gap-3">
          {steps.map((step, index) => (
            <View key={step} className="flex-row items-start gap-3">
              <View className="h-7 w-7 items-center justify-center rounded-full bg-action-surface">
                <Text className="text-sm font-extrabold text-signal-700">{index + 1}</Text>
              </View>
              <Text className="min-w-0 flex-1 pt-0.5 text-sm leading-5 text-text">{step}</Text>
            </View>
          ))}
        </View>
        <Button
          variant="outline"
          block
          icon={<Settings size={18} strokeWidth={2.2} color={PALETTE.navy[900]} />}
          onPress={() => void openBatterySettings()}
        >
          {t("rides.battery.openSettings")}
        </Button>
      </View>
    </Sheet>
  );
}
