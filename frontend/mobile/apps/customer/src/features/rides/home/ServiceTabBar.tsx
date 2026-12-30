// The Pick up & Drop home's tab bar (docs/rides-v3/DECISIONS.md V1, V3): a picture and a name per
// service, and one orange underline that slides to the chosen tab, as wide as one tab.
import { Text, useMaxFontScale } from "@vsolve/mobile-ui";
import { Image } from "expo-image";
import { useEffect, useState } from "react";
import { Animated, Pressable, View, useWindowDimensions } from "react-native";

import { TAB_ART } from "../art";
import { tabLabelScale, tabLabelSize } from "../fluid-type";
import { useReduceMotion } from "../use-reduce-motion";
import { SERVICE_TAB_NAMES, type ServiceTab } from "./service-tabs";

interface Props {
  tabs: readonly ServiceTab[];
  selected: ServiceTab;
  onSelect: (tab: ServiceTab) => void;
}

export function ServiceTabBar({ tabs, selected, onSelect }: Props) {
  const [width, setWidth] = useState(0);
  const reduceMotion = useReduceMotion();
  const index = Math.max(0, tabs.indexOf(selected));
  const tabWidth = tabs.length > 0 ? width / tabs.length : 0;
  // The names follow the screen's width, as the preview's (V24), and large text grows them only
  // while the longest still fits its tab: a name cannot wrap there.
  const { width: screenWidth } = useWindowDimensions();
  const cap = useMaxFontScale();
  const labelSize = tabLabelSize(screenWidth);
  const labelScale = tabLabelScale(
    tabWidth || (screenWidth - 32) / Math.max(1, tabs.length),
    labelSize,
    tabs.map((tab) => SERVICE_TAB_NAMES[tab]),
    cap,
  );
  // One animated value for the life of the bar.
  const [offset] = useState(() => new Animated.Value(0));

  useEffect(() => {
    const to = index * tabWidth;
    if (reduceMotion) {
      offset.setValue(to);
      return;
    }
    Animated.timing(offset, { toValue: to, duration: 320, useNativeDriver: true }).start();
  }, [index, tabWidth, reduceMotion, offset]);

  return (
    <View
      accessibilityRole="tablist"
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      className="mx-4 flex-row"
    >
      {tabWidth > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={{ position: "absolute", top: 0, bottom: 0, left: 0, width: tabWidth, transform: [{ translateX: offset }] }}
        >
          {/* A warm glow behind the chosen tab, and its underline. */}
          <View className="absolute inset-x-0 top-0 h-3/4 rounded-2xl bg-signal-50" />
          <View className="absolute bottom-0 left-[23%] right-[23%] h-[3px] rounded-full bg-action" />
        </Animated.View>
      ) : null}
      {tabs.map((tab) => {
        const chosen = tab === selected;
        return (
          <Pressable
            key={tab}
            accessibilityRole="tab"
            accessibilityState={{ selected: chosen }}
            accessibilityLabel={SERVICE_TAB_NAMES[tab]}
            onPress={() => onSelect(tab)}
            className="min-h-touch flex-1 items-center gap-1 pb-3 pt-1"
          >
            <Image
              source={TAB_ART[tab]}
              contentFit="contain"
              style={{ width: "62%", aspectRatio: 1.2, transform: [{ scale: chosen ? 1.04 : 1 }] }}
            />
            <Text
              maxFontSizeMultiplier={labelScale}
              style={{ fontSize: labelSize, lineHeight: Math.round(labelSize * 1.35), letterSpacing: -0.03 * labelSize }}
              className={chosen ? "font-extrabold text-text" : "font-bold text-text-secondary"}
            >
              {SERVICE_TAB_NAMES[tab]}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
