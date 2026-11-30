import { Text, useT } from "@vsolve/mobile-ui";
import { View } from "react-native";

import { ScheduleStep } from "@/features/application/view/schedule-step";

export default function SchedulePage() {
  const t = useT();
  return (
    <View className="gap-5 px-4 py-4">
      <View className="gap-1 border-b border-line pb-4">
        <Text className="text-xl font-extrabold text-navy-900">{t("apply.schedule.pageTitle")}</Text>
        <Text className="text-sm text-text-secondary">
          {t("apply.schedule.pageDescription")}
        </Text>
      </View>
      <ScheduleStep />
    </View>
  );
}
