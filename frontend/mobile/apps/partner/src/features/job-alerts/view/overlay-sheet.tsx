import { Button, Sheet, Text, useT } from "@vsolve/mobile-ui";
import { useState } from "react";
import { Linking, Pressable, View } from "react-native";

import type { JobAlertCheck } from "../model/checks";
import { needsBackgroundPopups, openJobAlertSettings } from "../native";

const STEPS = ["jobAlerts.overlay.step1", "jobAlerts.overlay.step2", "jobAlerts.overlay.step3"] as const;

/**
 * Asks for "Display over other apps", which the floating offer card needs while the phone is in
 * use, in three plain steps.
 *
 * Android lets no app switch it on, and since Android 11 no app can open its own switch directly:
 * the page the system offers for it is the list of every app. So "Open settings" goes to this
 * app's own page instead (App info, one tap from the switch), or on Xiaomi, Redmi and Poco to
 * their permission page, which holds the switch itself. The full list stays one tap away for a
 * phone that hides it from App info. The sheet closes by itself once the setting is on.
 */
export function OverlaySheet({
  open,
  onOpenChange,
  manufacturer,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** `JobAlertPhoneStatus.manufacturer`: which page holds the switch. */
  readonly manufacturer: string;
}) {
  const t = useT();
  const openSettings = () => {
    if (needsBackgroundPopups(manufacturer)) void openJobAlertSettings("popups");
    else void Linking.openSettings();
  };
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={t("jobAlerts.overlay.title")}
      description={t("jobAlerts.overlay.why")}
      footer={
        <>
          <Button variant="outline" size="lg" onPress={() => onOpenChange(false)}>
            {t("jobAlerts.overlay.later")}
          </Button>
          <Button size="lg" onPress={openSettings}>
            {t("jobAlerts.overlay.open")}
          </Button>
        </>
      }
    >
      <View className="gap-3">
        {STEPS.map((key, index) => (
          <View key={key} className="flex-row items-start gap-3">
            <View className="h-8 w-8 items-center justify-center rounded-full bg-action">
              <Text className="text-base font-extrabold text-action-text">{index + 1}</Text>
            </View>
            <Text className="min-w-0 flex-1 text-base leading-6 text-text">{t(key)}</Text>
          </View>
        ))}
        <Pressable
          accessibilityRole="button"
          onPress={() => void openJobAlertSettings("overlay")}
          className="min-h-11 justify-center active:opacity-70"
        >
          <Text className="text-sm font-bold text-text underline">{t("jobAlerts.overlay.list")}</Text>
        </Pressable>
      </View>
    </Sheet>
  );
}

/**
 * Open-or-closed for `OverlaySheet`, which only ever shows while the setting is off: it closes
 * itself when the Partner comes back from settings with it switched on (the checks are read again
 * every time the app returns to the front).
 */
export function useOverlaySheet(checks: readonly JobAlertCheck[] | null): {
  readonly open: boolean;
  readonly setOpen: (open: boolean) => void;
} {
  const [wanted, setWanted] = useState(false);
  const off = checks?.some((check) => check.id === "overlay" && check.state === "fix") === true;
  // Switched on: forget the open request, so switching it off later does not reopen the sheet.
  const [wasOff, setWasOff] = useState(off);
  if (wasOff !== off) {
    setWasOff(off);
    if (!off) setWanted(false);
  }
  return { open: wanted && off, setOpen: setWanted };
}
