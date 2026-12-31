// The captain card's layout (docs/rides-v3/DECISIONS.md V24). The preview's live card has the
// captain on the left and the number plate on the right, and a plate never breaks over two lines.
// Where the screen is too narrow for both at the text size in use, the card takes the preview's
// trip-details form instead: the captain on one row, then the vehicle and its plate.
import { widthScale } from "./fluid-type";

/** A plate's letter at 14 points, extra bold with wide tracking (measured: "TS 09 FA 4821" is 102). */
const PLATE_LETTER = 8.9;
/** The plate chip's padding and border. */
const PLATE_CHIP = 18;
/** The name's room beside the plate: a 10-letter word at 16 points, extra bold. */
const NAME_ROOM = 96;
/** The page's and the card's padding, the photo and the two gaps beside the name. */
const AROUND = 32 + 28 + 48 + 24;

/**
 * Whether the captain and the plate fit one row on this screen. `textScale` is the phone's text
 * size as far as the app lets it grow; the type also follows the screen's width (V24).
 */
export function captainFitsOneRow(screenWidth: number, plate: string, textScale: number): boolean {
  const grow = widthScale(screenWidth) * textScale;
  return screenWidth - AROUND >= (plate.length * PLATE_LETTER + NAME_ROOM) * grow + PLATE_CHIP;
}
