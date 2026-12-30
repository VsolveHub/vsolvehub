import { Redirect, useLocalSearchParams } from "expo-router";

import { OUTSTATION_HOME } from "@/features/outstation/routes";

import { whereToPropsFrom, type HomeParams } from "@/features/rides/home/home-params";
import { WhereToScreen } from "@/features/rides/screens/WhereToScreen";

/**
 * `/rides?tab=RENTAL` opens on that tab; Outstation has its own home under Pick up & Drop. From there it also
 * carries the pickup, the field to open, a later time, a chosen vehicle and the microphone.
 */
export default function RidesWhereToRoute() {
  const { tab, ...params } = useLocalSearchParams<HomeParams & { tab?: string }>();
  if (tab === "OUTSTATION") return <Redirect href={OUTSTATION_HOME as never} />;
  const initialTab = tab === "RENTAL" ? tab : "RIDE";
  return <WhereToScreen initialTab={initialTab} {...whereToPropsFrom(params)} />;
}
