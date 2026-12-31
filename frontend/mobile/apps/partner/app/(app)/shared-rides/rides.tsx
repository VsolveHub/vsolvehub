import { useLocalSearchParams } from "expo-router";

import { OwnerRidesScreen } from "@/features/shared-rides/rides-screen";

export default function Route() {
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  return <OwnerRidesScreen past={tab === "past"} />;
}
