import { useLocalSearchParams } from "expo-router";

import { whereToPropsFrom, type HomeParams } from "@/features/rides/home/home-params";
import { WhereToScreen } from "@/features/rides/screens/WhereToScreen";

/**
 * `/rides?tab=RENTAL` or `?tab=OUTSTATION` opens on that tab. From the Pick up & Drop home it also
 * carries the pickup, the field to open, a later time, a chosen vehicle and the microphone.
 */
export default function RidesWhereToRoute() {
  const { tab, ...params } = useLocalSearchParams<HomeParams & { tab?: string }>();
  const initialTab = tab === "RENTAL" || tab === "OUTSTATION" ? tab : "RIDE";
  return <WhereToScreen initialTab={initialTab} {...whereToPropsFrom(params)} />;
}
