import { Redirect, useLocalSearchParams } from "expo-router";

import { jobAlertHref } from "@/features/notifications/push-routing";

/**
 * The Android job alert's link, `vsolvepartner://job-alert?data=<the push's data>&action=<answer>`
 * (1.5.2 and later). It opens whatever screen a tap on that push would open.
 */
export default function JobAlertRoute() {
  const { data, action } = useLocalSearchParams<{ data?: string; action?: string }>();
  return <Redirect href={jobAlertHref(data, action) as never} />;
}
