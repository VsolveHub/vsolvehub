import { useLocalSearchParams } from "expo-router";

import { whereToPropsFrom, type HomeParams } from "@/features/rides/home/home-params";
import { WhereToScreen } from "@/features/rides/screens/WhereToScreen";

export default function ParcelWhereToRoute() {
  const params = useLocalSearchParams<HomeParams>();
  return <WhereToScreen kind="PARCEL" {...whereToPropsFrom(params)} />;
}
