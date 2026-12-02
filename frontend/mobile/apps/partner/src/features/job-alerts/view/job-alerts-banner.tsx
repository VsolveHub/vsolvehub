import { enablePush } from "@vsolve/mobile-core";
import { COLOR_TOKENS, Text, cn, useT } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { AlertTriangle, BellOff } from "lucide-react-native";
import { Platform, Pressable, View } from "react-native";

import { firstProblem } from "../model/checks";
import { openJobAlertSettings } from "../native";
import { useJobAlertHealth } from "../queries";
import { usePhoneJobAlertChecks } from "../use-phone-checks";

/**
 * The silent go-online check, on Home beside "Go online".
 *
 * Reads the phone's settings every time the app comes to the front and asks nothing. Draws nothing
 * when all is well. When one setting changed since the setup it says what, in one line, with a
 * button straight to the page that fixes it; it never stops the Partner going online. Notifications
 * switched off is the one red warning, because then no job reaches this phone at all.
 *
 * The server adds what the phone cannot see about itself: a Partner who never finished the setup,
 * and a phone that stopped ringing for real offers (`needs_setup`), which is how a phone maker's
 * "Autostart" reset shows up.
 */
export function JobAlertsBanner() {
  const t = useT();
  const router = useRouter();
  const native = Platform.OS !== "web";
  const health = useJobAlertHealth(native);
  const { checks, refresh } = usePhoneJobAlertChecks();

  if (!native || checks === null) return null;
  const problem = firstProblem(checks);

  if (problem !== null) {
    const critical = problem.critical;
    return (
      <Banner
        tone={critical ? "danger" : "warning"}
        message={t(`jobAlerts.banner.${problem.id}`)}
        action={t("jobAlerts.fix")}
        onPress={() => {
          if (problem.fix === "permission") void enablePush().then(refresh);
          else void openJobAlertSettings(problem.fix);
        }}
      />
    );
  }

  if (health.data?.needs_setup) {
    return (
      <Banner
        tone="warning"
        message={health.data.missed_in_a_row > 0 ? t("jobAlerts.banner.missed") : t("jobAlerts.banner.setup")}
        action={t("jobAlerts.card.setup")}
        onPress={() => router.push("/job-alerts" as never)}
      />
    );
  }
  return null;
}

function Banner({
  tone,
  message,
  action,
  onPress,
}: {
  readonly tone: "danger" | "warning";
  readonly message: string;
  readonly action: string;
  readonly onPress: () => void;
}) {
  const danger = tone === "danger";
  return (
    <View
      accessibilityLiveRegion="polite"
      className={cn(
        "flex-row items-center gap-3 rounded-card border p-3",
        danger ? "border-danger-line bg-danger-surface" : "border-warning-line bg-warning-surface",
      )}
    >
      {danger ? (
        <BellOff size={22} color={COLOR_TOKENS.dangerText} />
      ) : (
        <AlertTriangle size={22} color={COLOR_TOKENS.warningText} />
      )}
      <Text className={cn("min-w-0 flex-1 text-sm font-semibold", danger ? "text-danger-text" : "text-warning-text")}>
        {message}
      </Text>
      <Pressable
        accessibilityRole="button"
        onPress={onPress}
        className="min-h-11 min-w-touch items-center justify-center rounded-control bg-surface px-3 active:opacity-70"
      >
        <Text className="text-sm font-bold text-text">{action}</Text>
      </Pressable>
    </View>
  );
}
