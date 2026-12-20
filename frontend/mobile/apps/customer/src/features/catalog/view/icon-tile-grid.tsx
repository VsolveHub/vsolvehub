// Ported from frontend/apps/customer/features/catalog/components/icon-tile-grid.tsx
import { PALETTE, Text, useMaxFontScale } from "@vsolve/mobile-ui";
import { useState } from "react";
import { useWindowDimensions, View, type LayoutChangeEvent } from "react-native";

import { TOOL_ICON_FALLBACK, ToolIcon, toolLabel, type ToolIconKey } from "@/features/catalog/tool-icons";

/** The small uppercase heading every service-sheet section uses (web `SECTION_HEADING_CLASS`). */
export const SECTION_HEADING_CLASS = "text-sm font-bold uppercase tracking-[0.08em] text-text-secondary";

/** The narrowest a column may be at normal text size (the website's 8.5rem): an icon and ~13 letters. */
const MIN_COLUMN_WIDTH = 136;
const COLUMN_GAP = 12;
/** Before the first layout pass there is no width yet; two columns is what most phones get. */
const DEFAULT_COLUMNS = 2;

/**
 * How many columns fit `width` when every column is at least `MIN_COLUMN_WIDTH` grown by the text
 * scale in force: two on most phones, one on a small screen or with large text. The website's
 * `repeat(auto-fill, minmax(8.5rem, 1fr))` does the same from the reader's font size.
 */
export function columnsFor(width: number, textScale: number): number {
  if (width <= 0) return DEFAULT_COLUMNS;
  const column = MIN_COLUMN_WIDTH * Math.max(1, textScale);
  return Math.max(1, Math.floor((width + COLUMN_GAP) / (column + COLUMN_GAP)));
}

/**
 * "The professional brings" and "Please keep ready": a short checklist, each item with its icon.
 *
 * Every label shows in full, on any phone and at any text size: it sits beside its icon and wraps
 * onto a second line instead of being cut short (no `numberOfLines`). The columns follow the room
 * there is, measured on layout, rather than a fixed four that left about eight letters a line.
 * The text scale is the phone's setting within the screen's `FontScaleCap`, so a capped page keeps
 * the website's two columns.
 *
 * One component for both lists so they always look alike. It renders nothing for an empty list,
 * so a service whose data has no tools shows no heading and no sample items.
 */
export function IconTileGrid({
  title,
  items,
  className,
  fallbackIcon = TOOL_ICON_FALLBACK,
}: {
  title: string;
  items: readonly string[];
  className?: string;
  /** The icon for an item nothing matches: a toolbox for tools, a tick for keep-ready items. */
  fallbackIcon?: ToolIconKey;
}) {
  const { fontScale } = useWindowDimensions();
  const textScale = Math.min(fontScale, useMaxFontScale());
  const [width, setWidth] = useState(0);
  if (items.length === 0) return null;

  const perRow = columnsFor(width, textScale);
  const rows: string[][] = [];
  for (let start = 0; start < items.length; start += perRow) rows.push(items.slice(start, start + perRow));
  const onLayout = (event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width);

  return (
    <View className={className} accessibilityLabel={title}>
      <Text accessibilityRole="header" className={SECTION_HEADING_CLASS}>
        {title}
      </Text>
      <View testID="icon-tile-list" className="mt-3 gap-2.5" accessibilityRole="list" onLayout={onLayout}>
        {rows.map((row) => (
          <View key={row.join("|")} className="flex-row gap-3">
            {row.map((item) => (
              <View key={item} testID="icon-tile" className="min-w-0 flex-1 flex-row items-center gap-2.5">
                <View className="size-8 items-center justify-center rounded-full bg-navy-50">
                  <ToolIcon label={item} fallback={fallbackIcon} size={20} color={PALETTE.navy[800]} />
                </View>
                <Text className="min-w-0 flex-1 text-sm leading-snug text-navy-900">{toolLabel(item)}</Text>
              </View>
            ))}
            {Array.from({ length: perRow - row.length }, (_, index) => (
              <View key={`spacer-${index}`} className="flex-1" />
            ))}
          </View>
        ))}
      </View>
    </View>
  );
}
