import { View } from "react-native";

import type { Side } from "./model";

/** The pickup's green dot or the drop's orange square, as on the search and tracking screens. */
export function EndMark({ side }: { side: Side }) {
  return side === "pickup" ? (
    <View className="h-3 w-3 rounded-full border-2 border-success bg-success-surface" />
  ) : (
    <View className="h-3 w-3 rounded-sm bg-action" />
  );
}
