import { Button, COLOR_TOKENS, Card, Text, useT } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { BellRing, CheckCircle2 } from "lucide-react-native";
import { Platform, View } from "react-native";

import { useJobAlertHealth } from "../queries";

/**
 * "Set up job alerts", once: on the last registration step and the application status page, and
 * as a row on Me afterwards. Once the Partner has heard a test alert it turns into a quiet "set
 * up" line with a way to test again; it never nags.
 */
export function JobAlertsCard() {
  const t = useT();
  const router = useRouter();
  const health = useJobAlertHealth(Platform.OS !== "web");

  if (Platform.OS === "web" || health.isPending) return null;
  const ready = health.data !== undefined && health.data.confirmed_at !== null && !health.data.needs_setup;

  if (ready) {
    return (
      <Card className="flex-row items-center gap-3 p-4">
        <CheckCircle2 size={22} color={COLOR_TOKENS.successText} />
        <Text className="min-w-0 flex-1 text-base font-semibold text-text">{t("jobAlerts.done")}</Text>
        <Button size="sm" variant="outline" onPress={() => router.push("/job-alerts" as never)}>
          {t("jobAlerts.card.test")}
        </Button>
      </Card>
    );
  }

  return (
    <Card className="gap-3 border-2 border-action p-4">
      <View className="flex-row items-start gap-3">
        <BellRing size={24} color={COLOR_TOKENS.warningText} />
        <View className="min-w-0 flex-1">
          <Text className="text-base font-bold text-text">{t("jobAlerts.card.setup")}</Text>
          <Text className="mt-0.5 text-sm text-text-secondary">{t("jobAlerts.card.setupHint")}</Text>
        </View>
      </View>
      <Button size="lg" onPress={() => router.push("/job-alerts" as never)}>
        {t("jobAlerts.card.setup")}
      </Button>
    </Card>
  );
}
