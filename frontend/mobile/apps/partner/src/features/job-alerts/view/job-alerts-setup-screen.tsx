import { ApiRequestError } from "@vsolve/api-client";
import { enablePush } from "@vsolve/mobile-core";
import { AppHeader, Button, COLOR_TOKENS, Card, Screen, Spinner, Text, cn, useT } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { AlertTriangle, CheckCircle2, HelpCircle } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Platform, Pressable, View } from "react-native";

import { checksPayload, type JobAlertCheck } from "../model/checks";
import { onTestAlertArrived } from "../model/test-alert-bus";
import { hasNativeJobAlerts, openJobAlertSettings } from "../native";
import { useConfirmJobAlerts, useJobAlertHealth, useSendTestAlert } from "../queries";
import { usePhoneJobAlertChecks } from "../use-phone-checks";
import { OverlaySheet, useOverlaySheet } from "./overlay-sheet";

/**
 * Job alerts, set up once: every setting a ring depends on, a real test alert, and "Did your phone
 * ring?".
 *
 * Asked during registration (owner decision, 2 December 2026), and reachable from Me and from the
 * go-online warning afterwards. Not on every go-online: then the app only re-reads the phone's
 * settings and speaks up when one has changed.
 *
 * The test is a real push sent through the same OneSignal app, channel and priority as a job
 * offer, so hearing it proves the whole path, with the screen locked.
 */
export function JobAlertsSetupScreen({ openedFromAlert = false }: { readonly openedFromAlert?: boolean }) {
  const t = useT();
  const router = useRouter();
  const health = useJobAlertHealth();
  const { checks, phone, refresh } = usePhoneJobAlertChecks();
  const overlay = useOverlaySheet(checks);
  const sendTest = useSendTestAlert();
  const confirm = useConfirmJobAlerts();
  // "Did it ring?" is asked once a test alert has gone out, arrived, or was tapped.
  const [asking, setAsking] = useState(openedFromAlert);
  const [answeredNo, setAnsweredNo] = useState(false);

  useEffect(() => onTestAlertArrived(() => setAsking(true)), []);

  const confirmed = health.data !== undefined && health.data.confirmed_at !== null && !health.data.needs_setup;

  function fix(check: JobAlertCheck) {
    if (check.fix === "permission") {
      void enablePush().then(refresh);
      return;
    }
    // No app can switch it on, so the steps come first (`OverlaySheet`), not a bare settings page.
    if (check.id === "overlay") {
      overlay.setOpen(true);
      return;
    }
    void openJobAlertSettings(check.fix);
  }

  function answer(heard: boolean) {
    setAnsweredNo(!heard);
    confirm.mutate(
      { heard, checks: checksPayload(checks ?? [], phone) },
      {
        onSuccess: () => {
          if (heard) setAsking(false);
        },
      },
    );
  }

  const testMessage = sendTest.isError
    ? sendTest.error instanceof ApiRequestError && sendTest.error.status === 429
      ? t("jobAlerts.test.wait")
      : t("jobAlerts.test.failed")
    : sendTest.data
      ? sendTest.data.sent
        ? t("jobAlerts.test.sent")
        : sendTest.data.failure_code === "no_subscribed_device"
          ? t("jobAlerts.test.noDevice")
          : t("jobAlerts.test.failed")
      : t("jobAlerts.test.hint");

  return (
    <Screen
      header={
        <AppHeader
          title={t("jobAlerts.title")}
          onBack={() => (router.canGoBack() ? router.back() : router.replace("/home" as never))}
        />
      }
    >
      <View className="gap-4 px-4 py-5">
        {confirmed ? (
          <Card className="flex-row items-start gap-3 border-success-line bg-success-surface p-4">
            <CheckCircle2 size={24} color={COLOR_TOKENS.successText} />
            <View className="min-w-0 flex-1">
              <Text className="text-base font-bold text-success-text">{t("jobAlerts.done")}</Text>
              <Text className="mt-0.5 text-sm text-success-text">{t("jobAlerts.doneHint")}</Text>
            </View>
          </Card>
        ) : (
          <Text className="text-base leading-6 text-text-secondary">{t("jobAlerts.intro")}</Text>
        )}

        {Platform.OS === "android" && !hasNativeJobAlerts() ? (
          <Text className="rounded-card bg-warning-surface p-3 text-sm text-warning-text">{t("jobAlerts.oldApp")}</Text>
        ) : null}

        <Card className="gap-1 p-2">
          {checks === null ? (
            <View className="flex-row items-center gap-2 p-3">
              <Spinner size="sm" />
            </View>
          ) : (
            checks.map((check) => <CheckRow key={check.id} check={check} onFix={() => fix(check)} />)
          )}
        </Card>

        <View className="gap-2">
          <Button
            size="xl"
            loading={sendTest.isPending}
            loadingLabel={t("jobAlerts.test.sending")}
            onPress={() =>
              sendTest.mutate(undefined, {
                onSuccess: (result) => {
                  if (result.sent) setAsking(true);
                },
              })
            }
          >
            {confirmed ? t("jobAlerts.card.test") : t("jobAlerts.test.cta")}
          </Button>
          <Text
            accessibilityLiveRegion="polite"
            className={cn(
              "text-center text-sm",
              sendTest.isError || sendTest.data?.sent === false ? "font-semibold text-danger-text" : "text-text-muted",
            )}
          >
            {testMessage}
          </Text>
        </View>

        {asking ? (
          <Card className="gap-3 p-4">
            <Text className="text-lg font-extrabold text-text">{t("jobAlerts.heard.question")}</Text>
            <View className="flex-row gap-3">
              <Button className="flex-1" size="lg" loading={confirm.isPending && !answeredNo} onPress={() => answer(true)}>
                {t("jobAlerts.heard.yes")}
              </Button>
              <Button className="flex-1" size="lg" variant="outline" disabled={confirm.isPending} onPress={() => answer(false)}>
                {t("jobAlerts.heard.no")}
              </Button>
            </View>
            {answeredNo && confirm.isSuccess ? (
              <Text className="text-sm font-semibold text-text">{t("jobAlerts.heard.noHelp")}</Text>
            ) : null}
          </Card>
        ) : null}
      </View>
      <OverlaySheet open={overlay.open} onOpenChange={overlay.setOpen} manufacturer={phone?.manufacturer ?? ""} />
    </Screen>
  );
}

function CheckRow({ check, onFix }: { readonly check: JobAlertCheck; readonly onFix: () => void }) {
  const t = useT();
  const icon =
    check.state === "ok" ? (
      <CheckCircle2 size={22} color={COLOR_TOKENS.successText} />
    ) : check.state === "fix" ? (
      <AlertTriangle size={22} color={COLOR_TOKENS.warningText} />
    ) : (
      <HelpCircle size={22} color={COLOR_TOKENS.textMuted} />
    );
  // An `unknown` item the phone cannot report is still worth a look when there is a page for it.
  const showButton =
    check.state === "fix" || (check.state === "unknown" && (check.id === "autostart" || check.id === "popups"));
  return (
    <View className="min-h-14 flex-row items-center gap-3 px-2 py-2">
      {icon}
      <Text className="min-w-0 flex-1 text-base font-semibold text-text">{t(`jobAlerts.check.${check.id}`)}</Text>
      {showButton ? (
        <Pressable
          accessibilityRole="button"
          onPress={onFix}
          className="min-h-11 min-w-touch items-center justify-center rounded-control border-2 border-action px-3 active:opacity-70"
        >
          <Text className="text-sm font-bold text-text">
            {check.state === "fix" ? t("jobAlerts.fix") : t("jobAlerts.checkByHand")}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}
