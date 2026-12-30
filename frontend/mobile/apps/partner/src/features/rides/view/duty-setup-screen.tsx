import { enablePush, kvSet } from "@vsolve/mobile-core";
import { ActionBar, AppHeader, Button, PALETTE, Screen, Text, useT } from "@vsolve/mobile-ui";
import { describeError } from "@vsolve/query/native";
import { useQueryClient } from "@tanstack/react-query";
import * as Location from "expo-location";
import { useRouter } from "expo-router";
import { CircleAlert, Crosshair, LocateFixed, MapPin, MapPinOff, type LucideIcon } from "lucide-react-native";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ActivityIndicator, AppState, Linking, View } from "react-native";

import { START_FAILED_MESSAGE, goOnDuty } from "../duty";
import { nextSetupStep, type SetupState } from "../model/duty-setup";
import { captainStatusKey } from "../queries";
import { BATTERY_SEEN, DISCLOSURE_SEEN, NOTIFICATIONS_ASKED, readSetup } from "../setup-state";
import { BatteryHelpSheet } from "./battery-help";
import { Disk } from "./captain-kit";
import { Skyline } from "./home-art";

/** One step: the city with the step's icon, a big title and why (the preview's `.setup`). */
function Step({ icon, alarm = false, title, body }: { icon: LucideIcon; alarm?: boolean; title: string; body: string }) {
  return (
    <View className="gap-4 px-5 pb-6 pt-4">
      <View className="h-48 items-center justify-center overflow-hidden rounded-3xl border border-line bg-action-surface">
        <View className="absolute inset-0">
          <Skyline />
        </View>
        <Disk icon={icon} tone={alarm ? "negative" : "warning"} size="xl" />
      </View>
      <Text accessibilityRole="header" className="text-2xl font-extrabold tracking-tight text-text">
        {title}
      </Text>
      <Text className="text-base leading-6 text-text-secondary">{body}</Text>
    </View>
  );
}

function Waiting({ label }: { label?: string }) {
  return (
    <View className="flex-1 items-center justify-center gap-3 py-16">
      <ActivityIndicator color={PALETTE.navy[700]} />
      {label ? <Text className="text-base font-semibold text-text">{label}</Text> : null}
    </View>
  );
}

/**
 * Everything between "Go on duty" and being on duty, in the brief's order. It re-reads the phone's
 * permissions whenever the app returns to the front (for example from Settings), and goes on duty
 * by itself once nothing is missing. Only a captain going on duty ever sees it.
 */
export function DutySetupScreen() {
  const t = useT();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [setup, setSetup] = useState<SetupState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const starting = useRef(false);
  const askingAlerts = useRef(false);

  const refresh = async () => setSetup(await readSetup());
  // Read the phone's state now, and again whenever the app returns (for example from Settings).
  useEffect(() => {
    let active = true;
    const load = () => {
      void readSetup().then((state) => {
        if (active) setSetup(state);
      });
    };
    load();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") load();
    });
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  const step = setup ? nextSetupStep(setup) : null;

  // Once nothing is missing, go on duty by itself. One attempt at a time; a failure stays on
  // screen until the captain taps Try again.
  useEffect(() => {
    if (step !== "ready" || error !== null || starting.current) return;
    starting.current = true;
    goOnDuty()
      .then(async () => {
        await queryClient.invalidateQueries({ queryKey: captainStatusKey });
        router.replace("/rides");
      })
      .catch((failure: unknown) => {
        setError(
          failure instanceof Error && failure.message === START_FAILED_MESSAGE
            ? START_FAILED_MESSAGE
            : describeError(failure, "mutation").message,
        );
      })
      .finally(() => {
        starting.current = false;
      });
  }, [step, error, queryClient, router]);

  const markAndRefresh = async (key: string) => {
    await kvSet(key, "1");
    await refresh();
  };

  // Ride alerts: Android's own notification pop-up, once, with no page of our own before it.
  // Whatever the answer, it is never asked again and never blocks duty.
  useEffect(() => {
    if (step !== "notifications" || askingAlerts.current) return;
    askingAlerts.current = true;
    void (async () => {
      try {
        await enablePush();
      } catch {
        // Refused or unavailable: Home says so while on duty.
      }
      await kvSet(NOTIFICATIONS_ASKED, "1");
      setSetup(await readSetup());
      askingAlerts.current = false;
    })();
  }, [step]);

  const askLocation = async () => {
    await Location.requestForegroundPermissionsAsync();
    await refresh();
  };

  let content: ReactNode;
  let actions: ReactNode = null;
  if (step === null) {
    content = <Waiting />;
  } else if (step === "disclosure") {
    content = <Step icon={MapPin} title={t("rides.setup.disclosure.title")} body={t("rides.setup.disclosure.body")} />;
    actions = (
      <Button size="lg" block onPress={() => void markAndRefresh(DISCLOSURE_SEEN)}>
        {t("rides.setup.continue")}
      </Button>
    );
  } else if (step === "location") {
    content = <Step icon={LocateFixed} title={t("rides.setup.allow.title")} body={t("rides.setup.allow.body")} />;
    actions = (
      <Button size="lg" block onPress={() => void askLocation()}>
        {t("rides.setup.allow.action")}
      </Button>
    );
  } else if (step === "location_denied") {
    content = <Step icon={MapPinOff} alarm title={t("rides.setup.denied.title")} body={t("rides.setup.denied.body")} />;
    actions = (
      <Button size="lg" block onPress={() => void Linking.openSettings()}>
        {t("rides.setup.openSettings")}
      </Button>
    );
  } else if (step === "precise") {
    content = <Step icon={Crosshair} title={t("rides.setup.precise.title")} body={t("rides.setup.precise.body")} />;
    actions = (
      <View className="gap-2">
        <Button size="lg" block onPress={() => void askLocation()}>
          {t("rides.setup.precise.action")}
        </Button>
        <Button size="lg" variant="outline" block onPress={() => void Linking.openSettings()}>
          {t("rides.setup.openSettings")}
        </Button>
      </View>
    );
  } else if (step === "notifications" || step === "battery") {
    // Android's alert pop-up, or the battery sheet, shows over this.
    content = <Waiting />;
  } else if (error) {
    content = <Step icon={CircleAlert} alarm title={t("rides.setup.failed.title")} body={error} />;
    actions = (
      <View className="gap-2">
        <Button size="lg" block onPress={() => setError(null)}>
          {t("common.tryAgain")}
        </Button>
        <Button size="lg" variant="ghost" block onPress={() => router.replace("/rides")}>
          {t("rides.setup.back")}
        </Button>
      </View>
    );
  } else {
    content = <Waiting label={t("rides.home.goingOn")} />;
  }

  return (
    <>
      <Screen
        scroll
        contentClassName="flex-grow"
        header={<AppHeader title={t("rides.setup.title")} onBack={() => router.replace("/rides")} />}
        footer={actions ? <ActionBar>{actions}</ActionBar> : undefined}
      >
        {content}
      </Screen>
      <BatteryHelpSheet
        open={step === "battery"}
        doneLabel={t("rides.setup.batteryDone")}
        onClose={() => void markAndRefresh(BATTERY_SEEN)}
      />
    </>
  );
}
