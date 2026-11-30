/**
 * How `/login` on the phone fits the screen it is on, from the window size alone.
 *
 * - The photo is as wide as the screen and never taller than `HERO_SHARE` of it, so on every
 *   phone the form starts within the first screenful.
 * - Below `MIN_HEIGHT_FOR_HERO` (a phone held sideways, a split screen) there is no room for both,
 *   and the form wins: the photo is left out.
 * - From `CARD_MIN_WIDTH` (tablets, unfolded foldables) the form is a centred card no wider than
 *   `CARD_MAX_WIDTH`, not a sheet stretched across the screen.
 * - The form starts where the photo ends, its rounded top `HERO_OVERLAP` over the photo, so there
 *   is never a band of empty space between them; spare height goes below the form instead.
 */

/** Height / width of `assets/images/login-hero.jpg` (1206 × 1305). Keep in step with the file. */
export const HERO_ASPECT = 1305 / 1206;
export const HERO_SHARE = 0.6;
export const MIN_HEIGHT_FOR_HERO = 560;
export const CARD_MIN_WIDTH = 600;
export const CARD_MAX_WIDTH = 480;
/** How far the form's rounded top sits over the bottom of the photo. */
export const HERO_OVERLAP = 24;
/** Space between the logo and the form when the photo is left out. */
export const NO_HERO_GAP = 16;

export interface LoginLayout {
  /** 0 when the photo is left out. */
  heroHeight: number;
  /** A centred card (tablets) rather than a full-width sheet (phones). */
  floatingCard: boolean;
  /** Space between the logo pill and the top of the form. */
  spaceAboveForm: number;
}

export function loginLayout(width: number, height: number): LoginLayout {
  const heroHeight =
    height < MIN_HEIGHT_FOR_HERO ? 0 : Math.floor(Math.min(width * HERO_ASPECT, height * HERO_SHARE));
  return {
    heroHeight,
    floatingCard: width >= CARD_MIN_WIDTH,
    spaceAboveForm: heroHeight > 0 ? heroHeight - HERO_OVERLAP : NO_HERO_GAP,
  };
}
