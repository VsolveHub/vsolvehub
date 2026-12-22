import { COLOR_TOKENS, Text, cn } from "@vsolve/mobile-ui";
import { Check } from "lucide-react-native";
import { View } from "react-native";

import { parcelStageLabel, parcelTrack, type ParcelRideLike } from "./model";

/**
 * The preview's progress track for a parcel: Captain, Pickup, In transit, At drop, Delivered (on
 * the way back: Picked up, At drop, Returning, Returned), from the server's state. Steps done are
 * green with a tick, the step now is orange, the rest wait in grey, and each step is also named, so
 * colour is never the only sign. A screen reader hears the stage once, as one line.
 */
export function ParcelTrack({ ride }: { ride: Pick<ParcelRideLike, "state" | "parcel"> }) {
  const { steps, current } = parcelTrack(ride);
  return (
    <View accessible accessibilityLabel={`Parcel stage: ${parcelStageLabel(ride)}`} className="flex-row py-1">
      {steps.map((label, index) => {
        const done = index < current;
        const now = index === current;
        return (
          <View key={label} className="flex-1 items-center gap-1.5">
            {index < steps.length - 1 ? (
              // The line to the next step, from this dot's centre to the next one's, behind the dots.
              <View className={cn("absolute left-1/2 top-[11px] h-0.5 w-full", done ? "bg-success" : "bg-line")} />
            ) : null}
            <View className={cn("h-6 w-6 items-center justify-center rounded-full", now ? "bg-signal-100" : "bg-surface")}>
              <View
                className={cn(
                  "h-4 w-4 items-center justify-center rounded-full",
                  done ? "bg-success" : now ? "bg-action" : "bg-line",
                )}
              >
                {done ? <Check size={11} strokeWidth={3} color={COLOR_TOKENS.white} /> : null}
              </View>
            </View>
            <Text className={cn("text-center text-xs font-bold", now ? "text-action-strong" : "text-text-muted")}>
              {label}
            </Text>
          </View>
        );
      })}
    </View>
  );
}
