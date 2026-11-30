import { useWindowDimensions } from "react-native";

/**
 * Most Android phones sold in India are 360 to 393dp wide. Below this width, or with the phone's
 * text size turned up, layouts take their compact form: smaller photos, rows that stack.
 */
export const COMPACT_WIDTH = 400;
export const COMPACT_FONT_SCALE = 1.15;

export function isCompactLayout(width: number, fontScale: number): boolean {
  return width < COMPACT_WIDTH || fontScale > COMPACT_FONT_SCALE;
}

export function useCompactLayout(): boolean {
  const { width, fontScale } = useWindowDimensions();
  return isCompactLayout(width, fontScale);
}
