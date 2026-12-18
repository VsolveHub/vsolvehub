import { Text } from "@vsolve/mobile-ui";
import { useState } from "react";
import { Platform, View, type LayoutChangeEvent, type TextLayoutEvent } from "react-native";

/**
 * A side-menu name in whole words, at the website's size in the website's narrow rail. One
 * label for every left rail in the customer app: a trade's services, Rentals and Stays.
 *
 * A browser lets a word longer than its box run into the rail's padding; Android splits it
 * instead ("Constr / uction", "Waterproo / fing"). So the name's widest word is measured once,
 * unseen, and the size steps down only as far as that word needs: at 10px "Construction" is
 * 64.3 wide and fits a 68 box; "Waterproofing" is 72.5 and is drawn a little smaller. Like the
 * website's `line-clamp-2`, the name never takes more than two lines.
 */
export function RailLabel({
  name,
  basePx,
  className,
  boxClassName = "w-full",
}: {
  name: string;
  /** The website's size for this label, in px: the label never grows past it. */
  basePx: number;
  className: string;
  /** The label's box: its width and side padding, as the website gives it. */
  boxClassName?: string;
}) {
  const [box, setBox] = useState(0);
  const [widest, setWidest] = useState(0);
  // 1% under an exact fit, so rounding cannot tip the word back onto two lines.
  const fontSize = box > 0 && widest > box ? ((basePx * box) / widest) * 0.99 : basePx;
  const onBox = (event: LayoutChangeEvent) => setBox(event.nativeEvent.layout.width);
  const onWords = (event: TextLayoutEvent) =>
    setWidest(Math.max(0, ...event.nativeEvent.lines.map((line) => line.width)));
  return (
    <View className={boxClassName}>
      <View
        aria-hidden
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        style={{ position: "absolute", left: 0, top: 0, width: 1000, opacity: 0, alignItems: "flex-start" }}
      >
        {/* Web has no onTextLayout. An unstretched block takes the width of its longest line. */}
        <Text
          accessible={false}
          maxFontSizeMultiplier={1}
          className={className}
          style={{ fontSize: basePx }}
          onLayout={Platform.OS === "web" ? (event) => setWidest(event.nativeEvent.layout.width) : undefined}
          onTextLayout={Platform.OS === "web" ? undefined : onWords}
        >
          {name.split(/\s+/).join("\n")}
        </Text>
      </View>
      <Text
        numberOfLines={2}
        maxFontSizeMultiplier={1}
        className={className}
        style={{ fontSize }}
        onLayout={onBox}
      >
        {name}
      </Text>
    </View>
  );
}
