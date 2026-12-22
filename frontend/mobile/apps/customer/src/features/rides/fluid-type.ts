// Rides type that follows the screen (docs/rides-v3/DECISIONS.md V24). The approved preview sizes
// its type from the phone's width with CSS clamp(): laid out for a 390-point phone, it shrinks on a
// smaller one and grows on a larger one, within about 88% and 115% of that. Every kit Text on the
// Rides screens does the same (`FluidType` in the Rides layout); the phone's own text-size setting
// still applies on top.
import { fitScale } from "@vsolve/mobile-ui";

/** The preview's phone: at this width every size is the design's own. */
const DESIGN_WIDTH = 390;

/** How much this screen's width scales the type: the design's at 390 points, from 88% to 115%. */
export function widthScale(screenWidth: number): number {
  return Math.min(1.15, Math.max(0.88, screenWidth / DESIGN_WIDTH));
}

/** A Rides text size on this screen, to a tenth of a point, and never under the app's smallest, 12. */
export function rideTextSize(points: number, screenWidth: number): number {
  const scaled = Math.round(points * widthScale(screenWidth) * 10) / 10;
  return Math.max(Math.min(points, 12), scaled);
}

/** `clamp(min, value, max)`, to a tenth of a point. */
function clamp(min: number, value: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(value * 10) / 10));
}

/** The Pick up & Drop home's title and the Rides headers: the preview's `clamp(17px, 5cqw, 22px)`. */
export function titleSize(screenWidth: number): number {
  return clamp(17, screenWidth * 0.05, 22);
}

/** A tab's name on the home: the preview's `clamp(12px, 3.54cqw, 16px)`. */
export function tabLabelSize(screenWidth: number): number {
  return clamp(12, screenWidth * 0.0354, 16);
}

/** The tab names, bold with the preview's -0.03em spacing: "Outstation" is 5.04em. */
export function tabLabelScale(tabWidth: number, fontSize: number, names: readonly string[], cap: number): number {
  const longest = names.reduce((a, b) => (b.length > a.length ? b : a), "");
  return fitScale(tabWidth - 4, fontSize, longest, cap, 0.52);
}
