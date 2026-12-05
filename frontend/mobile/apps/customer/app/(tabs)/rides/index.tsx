import { useLocalSearchParams } from "expo-router";

import { WhereToScreen } from "@/features/rides/screens/WhereToScreen";

/** `/rides?tab=RENTAL` or `?tab=OUTSTATION` (Home's tiles) opens on that tab. */
export default function RidesWhereToRoute() {
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  const initialTab = tab === "RENTAL" || tab === "OUTSTATION" ? tab : "RIDE";
  return <WhereToScreen initialTab={initialTab} />;
}
