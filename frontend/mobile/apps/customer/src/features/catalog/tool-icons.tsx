// Ported from frontend/apps/customer/features/catalog/tool-icons.tsx
import {
  KEEP_READY_ICON_FALLBACK,
  TOOL_ICON_FALLBACK,
  serviceSheetIcon,
  serviceSheetIconId,
  toolLabel,
  type ServiceSheetIconId,
} from "@vsolve/query/service-sheet-icons";
import { View } from "react-native";
import Svg, { Path } from "react-native-svg";

/**
 * The icon beside a tool or a "keep ready" item on a service sheet.
 *
 * Which icon a label gets, and the shapes themselves, live in `@vsolve/query/service-sheet-icons`,
 * shared with the website so the two always show the same picture: Google Material Symbols and
 * Phosphor icons (owner decision, 20 December 2026), one picked for every label in the service
 * content, keyword rules for labels Operations type, then the caller's fallback. The shapes are
 * bundled with the app (no icon font, nothing downloaded); this file only draws the chosen one
 * with `react-native-svg`.
 */

export type ToolIconKey = ServiceSheetIconId;
export { KEEP_READY_ICON_FALLBACK, TOOL_ICON_FALLBACK, toolLabel };

/** The icon id for a label: its own icon, else the first keyword rule, else `fallback`. */
export const toolIconKey = serviceSheetIconId;

/** The icon for a label. Decorative: the label beside it is the accessible text. */
export function ToolIcon({
  label,
  size = 20,
  color,
  fallback = TOOL_ICON_FALLBACK,
}: {
  label: string;
  size?: number;
  color?: string;
  /** The icon when nothing matches: a toolbox for tools, a tick for keep-ready items. */
  fallback?: ToolIconKey;
}) {
  const icon = serviceSheetIcon(label, fallback);
  return (
    <View testID={`tool-icon-${icon.id}`} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width={size} height={size} viewBox={icon.viewBox} fill={color ?? "currentColor"}>
        {icon.paths.map((d) => (
          <Path key={d} d={d} />
        ))}
      </Svg>
    </View>
  );
}
