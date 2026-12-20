// Ported from frontend/apps/customer/features/catalog/components/icon-tile-grid.tsx
import { PALETTE, Text } from "@vsolve/mobile-ui";
import { View } from "react-native";

import { ToolIcon, toolLabel, type ToolIconKey } from "@/features/catalog/tool-icons";

/** The small uppercase heading every service-sheet section uses (web `SECTION_HEADING_CLASS`). */
export const SECTION_HEADING_CLASS = "text-sm font-bold uppercase tracking-[0.08em] text-text-secondary";

const PER_ROW = 4;

/**
 * "The professional brings" and "Please keep ready": small icon tiles, four to a row.
 *
 * One component for both lists so they always look alike. It renders nothing for an empty list,
 * so a service whose data has no tools shows no heading and no sample tiles. The website's
 * `grid-cols-4` becomes rows of four, with spacers keeping the last row's tiles the same width.
 */
export function IconTileGrid({
  title,
  items,
  className,
  fallbackIcon = "wrench",
}: {
  title: string;
  items: readonly string[];
  className?: string;
  /** The icon for an item no keyword matches: the wrench for tools, a tick for keep-ready items. */
  fallbackIcon?: ToolIconKey;
}) {
  if (items.length === 0) return null;
  const rows: string[][] = [];
  for (let start = 0; start < items.length; start += PER_ROW) rows.push(items.slice(start, start + PER_ROW));

  return (
    <View className={className} accessibilityLabel={title}>
      <Text accessibilityRole="header" className={SECTION_HEADING_CLASS}>
        {title}
      </Text>
      <View className="mt-3 gap-2" accessibilityRole="list">
        {rows.map((row) => (
          <View key={row.join("|")} className="flex-row gap-2">
            {row.map((item) => (
              <View
                key={item}
                testID="icon-tile"
                className="min-w-0 flex-1 items-center gap-1.5 rounded-xl border border-line/70 bg-white px-1 py-2.5"
              >
                <ToolIcon label={item} fallback={fallbackIcon} size={28} color={PALETTE.navy[800]} />
                <Text numberOfLines={2} className="text-center text-[11px] font-semibold leading-tight text-navy-900">
                  {toolLabel(item)}
                </Text>
              </View>
            ))}
            {Array.from({ length: PER_ROW - row.length }, (_, index) => (
              <View key={`spacer-${index}`} className="flex-1" />
            ))}
          </View>
        ))}
      </View>
    </View>
  );
}
