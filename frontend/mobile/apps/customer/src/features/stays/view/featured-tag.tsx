import { Text } from "@vsolve/mobile-ui";
import { Sparkles } from "lucide-react-native";
import { useState } from "react";
import { View, type LayoutRectangle } from "react-native";
import { SITE_COLORS } from "@/lib/site-colors";

export function FeaturedTag({ onMeasure }: { onMeasure?: (size: LayoutRectangle) => void } = {}) {
  return (
    <View
      onLayout={onMeasure ? (event) => onMeasure(event.nativeEvent.layout) : undefined}
      className="flex-row items-center gap-0.5 self-start rounded-full border border-site-featured-line bg-site-featured-bg px-1.5 py-0.5"
    >
      <Sparkles size={12} color={SITE_COLORS["featured-ink"]} />
      <Text numberOfLines={1} className="text-[10.5px] font-bold uppercase tracking-wide text-site-featured-ink">Featured</Text>
    </View>
  );
}

/** Reserve the measured pill on just the first line. The next line gets the full width. */
export function FeaturedTitle({ title, className }: { title: string; className: string }) {
  const [width, setWidth] = useState(0);
  const [pill, setPill] = useState<LayoutRectangle>();
  // Stack until measured and on narrow cards where the pill cannot fit with a title.
  const inline = pill && width >= pill.width + 6 + pill.height;
  return (
    <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      <View className={inline ? "absolute left-0 top-0" : "mb-1"}>
        <FeaturedTag onMeasure={setPill} />
      </View>
      <Text numberOfLines={2} className={className}>
        {inline ? <View accessible={false} style={{ width: pill.width + 6, height: pill.height }} /> : null}
        {title}
      </Text>
    </View>
  );
}
