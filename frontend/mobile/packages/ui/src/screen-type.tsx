// Text that follows the screen's width, in every app (first built for Rides,
// docs/rides-v3/DECISIONS.md V24): laid out for a 390-point phone, it shrinks on a smaller one and
// grows on a larger one, from 88% to 115%. The desktop layout keeps its sizes. The phone's own
// text-size setting still applies on top, up to the kit's cap.
import { useCallback, type ReactNode } from "react";
import { useWindowDimensions } from "react-native";

import { FluidType } from "./text";

/** The phone the screens are laid out for: at this width every size is the design's own. */
export const DESIGN_WIDTH = 390;

/** Where the apps' desktop layout starts (the website's `lg`). */
export const DESKTOP_WIDTH = 1024;

/** How much a phone's or a tablet's width scales text: 1 at 390 points, from 88% to 115%. */
export function phoneTextScale(width: number): number {
  return Math.min(1.15, Math.max(0.88, width / DESIGN_WIDTH));
}

/** A size under a scale, to a tenth of a point; never under 12 points by it (a smaller text keeps its own). */
export function scaledTextSize(points: number, scale: number): number {
  const shown = Math.round(points * scale * 10) / 10;
  return Math.max(Math.min(points, 12), shown);
}

/** A text's size on a screen this wide: the phone scale below the desktop layout, its own above. */
export function screenTextSize(points: number, width: number): number {
  return width >= DESKTOP_WIDTH ? points : scaledTextSize(points, phoneTextScale(width));
}

/**
 * Every kit Text and field inside follows the screen's width. `ownSizes` also turns the sizes
 * screens set in a style, for an app whose screens were sized that way.
 */
export function ScreenType({ ownSizes = false, children }: { ownSizes?: boolean; children: ReactNode }) {
  const { width } = useWindowDimensions();
  const size = useCallback((points: number) => screenTextSize(points, width), [width]);
  return (
    <FluidType size={size} ownSizes={ownSizes}>
      {children}
    </FluidType>
  );
}
