import { useLocalSearchParams } from "expo-router";

import { JobAlertsSetupScreen } from "@/features/job-alerts/view/job-alerts-setup-screen";

export default function Screen() {
  // `?heard=1`: opened from the test alert itself, so "Did it ring?" is the first question.
  const { heard } = useLocalSearchParams<{ heard?: string }>();
  return <JobAlertsSetupScreen openedFromAlert={heard === "1"} />;
}
