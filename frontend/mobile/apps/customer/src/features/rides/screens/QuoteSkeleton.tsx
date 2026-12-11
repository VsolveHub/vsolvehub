import { useEffect, useState } from "react";
import { Animated, View } from "react-native";

/** Grey rows in the shape of the vehicle rows, breathing softly while the prices load. */
export function QuoteSkeleton({ reduceMotion }: { reduceMotion: boolean }) {
  const [fade] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (reduceMotion) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(fade, { toValue: 0.45, duration: 700, useNativeDriver: true }),
        Animated.timing(fade, { toValue: 1, duration: 700, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [fade, reduceMotion]);

  return (
    <Animated.View accessibilityLabel="Getting prices" style={{ opacity: fade }} className="gap-2 pt-1">
      {[0, 1, 2].map((row) => (
        <View key={row} className="flex-row items-center gap-3 rounded-xl border border-line px-3 py-2">
          <View className="h-9 w-9 rounded-full bg-slate-200" />
          <View className="flex-1 gap-1.5">
            <View className="h-3 w-24 rounded bg-slate-200" />
            <View className="h-2.5 w-32 rounded bg-slate-100" />
          </View>
          <View className="h-4 w-12 rounded bg-slate-200" />
        </View>
      ))}
    </Animated.View>
  );
}
