import { ScrollView } from "react-native";
import { Text, useT } from "@vsolve/mobile-ui";
import { ScheduleStep } from "@/features/application/view/schedule-step";
export default function HoursPage() {
  const t = useT();
  return <ScrollView contentContainerClassName="gap-4 p-4 pb-12"><Text className="text-xl font-bold">{t("apply.schedule.pageTitle")}</Text><Text>{t("apply.schedule.pageDescription")}</Text><ScheduleStep profileMode /></ScrollView>;
}
