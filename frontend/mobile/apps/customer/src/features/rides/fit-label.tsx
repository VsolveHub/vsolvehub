// A one-line label in a room that does not grow with it, such as a title beside its buttons or the
// home's "Where to?" (docs/rides-v3/DECISIONS.md V24, V25). A copy nobody sees or hears measures the
// label at the phone's normal size. The phone's large text then grows it only while it still fits
// the room, and a label too wide even at the normal size is set smaller, down to 85%, before it is
// cut with "…", as the preview's `.truncate` does. So it is never broken in two.
import { Text, cn, fluidTextStyle, useFluidType, useMaxFontScale, type TextProps } from "@vsolve/mobile-ui";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { LineClamp } from "./line-clamp";

/** The smallest a label is set before it is cut, as a share of its size. */
const SMALLEST = 0.85;

// The copy lies in a wide row, so it takes its own width, inside a box of no size, so it shows nowhere.
const OUT_OF_SIGHT = { position: "absolute", width: 0, height: 0, overflow: "hidden", opacity: 0 } as const;
const WIDE_ROW = { width: 4000, flexDirection: "row", alignItems: "flex-start" } as const;

export function FitLabel({
  children,
  containerClassName,
  className,
  style,
  ...props
}: Omit<TextProps, "children" | "maxFontSizeMultiplier" | "numberOfLines"> & {
  children: string;
  /** The room's own classes, such as a margin; it always takes the row's free width. */
  containerClassName?: string;
}) {
  const cap = useMaxFontScale();
  const fluid = useFluidType();
  const [room, setRoom] = useState(0);
  const [natural, setNatural] = useState(0);
  const flat = StyleSheet.flatten(style);
  // Its size before the phone's setting: its own, or its class's under the Rides type.
  const own =
    typeof flat?.fontSize === "number"
      ? { fontSize: flat.fontSize, lineHeight: flat.lineHeight }
      : fluidTextStyle(className, flat, fluid ?? ((points) => points));
  const measured = room > 0 && natural > 0;
  // Two points to spare, so a label that only just fits is not cut by rounding. Android grows the
  // letter spacing with large text and iOS keeps it as set, so the tighter of the two counts.
  const spare = room - 2;
  const spacing = typeof flat?.letterSpacing === "number" ? flat.letterSpacing * children.length : 0;
  const fits = measured ? Math.min(spare / natural, (spare - spacing) / (natural - spacing)) : 1;
  const size = own?.fontSize;
  const smaller = typeof size === "number" && fits < 1 ? Math.max(SMALLEST, fits) : 1;
  const shown =
    typeof size === "number" && smaller < 1
      ? [
          style,
          {
            fontSize: Math.floor(size * smaller * 10) / 10,
            lineHeight: typeof own?.lineHeight === "number" ? Math.round(own.lineHeight * smaller) : undefined,
            letterSpacing: typeof flat?.letterSpacing === "number" ? flat.letterSpacing * smaller : undefined,
          },
        ]
      : style;
  return (
    <View className={cn("flex-1", containerClassName)} onLayout={(event) => setRoom(event.nativeEvent.layout.width)}>
      <LineClamp
        {...props}
        className={className}
        style={shown}
        maxFontSizeMultiplier={measured ? Math.max(1, Math.min(cap, fits)) : 1}
      >
        {children}
      </LineClamp>
      <View pointerEvents="none" aria-hidden importantForAccessibility="no-hide-descendants" style={OUT_OF_SIGHT}>
        <View style={WIDE_ROW}>
          <Text
            className={className}
            style={style}
            allowFontScaling={false}
            onLayout={(event) => setNatural(event.nativeEvent.layout.width)}
          >
            {children}
          </Text>
        </View>
      </View>
    </View>
  );
}
