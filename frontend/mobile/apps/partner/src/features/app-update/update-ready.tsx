import { Button, Text, useT } from "@vsolve/mobile-ui";
import { usePathname } from "expo-router";
import * as Updates from "expo-updates";
import { useEffect, useState } from "react";
import { AppState, Platform, View } from "react-native";

import { isCaptainShell } from "@/features/rides/model/shell";
import { useCaptainStatus, useCurrentRide } from "@/features/rides/queries";
import { usePartnerJobs } from "@/features/work/queries";

/** Home (a captain's is /rides) and Me: nothing half filled in or half paid lives on these. */
const CALM_PATHS = new Set(["/home", "/rides", "/me"]);
/** The partner is travelling to this job or working on it. */
const ON_THE_JOB = new Set(["EN_ROUTE", "ARRIVED", "IN_PROGRESS"]);
const CHECK_EVERY_MS = 10 * 60_000;

/**
 * Offers a restart once an app update has been downloaded.
 *
 * Android only looks for an update, and only applies one, when the app starts from nothing. While
 * a partner is online the location service keeps the app running even after it is swiped away, so
 * that start may not come for days. This looks again each time the app is opened, and lets the
 * partner restart into the update. It never restarts by itself.
 */
export function UpdateReady() {
  if (Platform.OS === "web" || !Updates.isEnabled) return null;
  return <NativeUpdateReady />;
}

function NativeUpdateReady() {
  const { isUpdatePending } = Updates.useUpdates();
  const pathname = usePathname();

  useEffect(() => {
    let lastCheck = 0;
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active" || Date.now() - lastCheck < CHECK_EVERY_MS) return;
      lastCheck = Date.now();
      void downloadUpdate();
    });
    return () => subscription.remove();
  }, []);

  if (!isUpdatePending || !CALM_PATHS.has(pathname)) return null;
  return <RestartMessage />;
}

async function downloadUpdate(): Promise<void> {
  try {
    if ((await Updates.checkForUpdateAsync()).isAvailable) await Updates.fetchUpdateAsync();
  } catch {
    // No connection, or a check is already running. The next time the app is opened tries again.
  }
}

function RestartMessage() {
  const t = useT();
  const [restarting, setRestarting] = useState(false);
  const [failed, setFailed] = useState(false);
  const captain = useCaptainStatus();
  const isCaptain = isCaptainShell(captain.data, Platform.OS);
  const ride = useCurrentRide(isCaptain);
  const jobs = usePartnerJobs("active");

  // Wait for the answers: a partner in the middle of work is not asked to restart.
  if (captain.isPending || jobs.isPending || (isCaptain && ride.isPending)) return null;
  if (ride.data?.ride || jobs.data?.some((job) => ON_THE_JOB.has(job.status))) return null;

  const restart = async () => {
    setFailed(false);
    setRestarting(true);
    try {
      await Updates.reloadAsync();
    } catch {
      setRestarting(false);
      setFailed(true);
    }
  };

  return (
    <View className="mx-4 my-2.5 gap-3 rounded-card border border-line bg-surface p-4">
      <View className="gap-1">
        <Text className="text-base font-bold text-text">{t("appUpdate.ready.title")}</Text>
        <Text className="text-sm leading-6 text-text-secondary">{t("appUpdate.ready.message")}</Text>
        {failed ? <Text className="text-sm leading-6 text-danger-text">{t("appUpdate.ready.failed")}</Text> : null}
      </View>
      <Button block loading={restarting} onPress={() => void restart()}>
        {t("appUpdate.ready.restart")}
      </Button>
    </View>
  );
}
