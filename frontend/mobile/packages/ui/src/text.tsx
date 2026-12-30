// Ported from frontend/mobile/guide/03-design-system.md §2
import { createContext, useContext, type ReactNode } from "react";
import {
  Platform,
  StyleSheet,
  Text as RNText,
  type TextProps as RNTextProps,
  type TextStyle,
} from "react-native";
import { useTranslator } from "./i18n";

export const MONO_FONT_FAMILY = Platform.select({
  ios: "Menlo",
  android: "monospace",
  default: "monospace",
});

const WEIGHTS: readonly [string, TextStyle["fontWeight"]][] = [
  ["font-black", "900"],
  ["font-extrabold", "800"],
  ["font-bold", "700"],
  ["font-semibold", "600"],
  ["font-medium", "500"],
  ["font-normal", "400"],
];

function resolvedWeight(
  className: string | undefined,
  styleWeight?: TextStyle["fontWeight"],
): TextStyle["fontWeight"] {
  const tokens = new Set((className ?? "").split(/\s+/));
  for (const [token, weight] of WEIGHTS) {
    if (tokens.has(token)) return weight;
  }
  if (styleWeight) {
    const sw = String(styleWeight);
    if (sw === "900" || sw === "800" || sw === "700" || sw === "600" || sw === "500" || sw === "400") {
      return sw as TextStyle["fontWeight"];
    }
    if (sw === "bold") return "700";
    if (sw === "normal") return "400";
  }
  return "400";
}

function familyFor(
  className: string | undefined,
  weight: TextStyle["fontWeight"],
  locale?: string,
): string {
  const tokens = new Set((className ?? "").split(/\s+/));
  if (tokens.has("font-mono")) {
    return MONO_FONT_FAMILY ?? "monospace";
  }

  const isHindi = locale?.startsWith("hi");
  const isTelugu = locale?.startsWith("te");

  if (isHindi) {
    if (weight === "900" || weight === "800") return "Mukta_800ExtraBold";
    if (weight === "700") return "Mukta_700Bold";
    if (weight === "600") return "Mukta_600SemiBold";
    if (weight === "500") return "Mukta_500Medium";
    return "Mukta_400Regular";
  }

  if (isTelugu) {
    if (weight === "900" || weight === "800" || weight === "700") return "HindGuntur_700Bold";
    if (weight === "600") return "HindGuntur_600SemiBold";
    if (weight === "500") return "HindGuntur_500Medium";
    return "HindGuntur_400Regular";
  }

  if (weight === "900" || weight === "800") return "PlusJakartaSans_800ExtraBold";
  if (weight === "700") return "PlusJakartaSans_700Bold";
  if (weight === "600") return "PlusJakartaSans_600SemiBold";
  if (weight === "500") return "PlusJakartaSans_500Medium";
  return "PlusJakartaSans_400Regular";
}

/**
 * How far the phone's own text-size setting may enlarge app text (owner decision 2026-11-30:
 * no truncation on any phone). Android allows up to 2x; past 1.3x a 360dp-wide phone cannot fit
 * a card's words at all, and Android then breaks them mid-word ("Custo / m"). 1.3x still honours
 * a large-text setting. A screen can pass its own `maxFontSizeMultiplier` to a Text.
 */
export const MAX_FONT_SCALE = 1.3;

const FontScaleContext = createContext<number>(MAX_FONT_SCALE);

/**
 * Sets how far the phone's text-size setting may enlarge every kit Text and Input inside it.
 * The customer app's Rentals and Stays pages pass 1: the website's size, because Chrome does not
 * enlarge a page's text, so those pages look the same as the website on the same phone (owner,
 * 4 December 2026). A Text's own `maxFontSizeMultiplier` still wins.
 */
export function FontScaleCap({ max, children }: { max: number; children: ReactNode }) {
  return <FontScaleContext.Provider value={max}>{children}</FontScaleContext.Provider>;
}

/** The cap in force here: MAX_FONT_SCALE unless a FontScaleCap above sets another. */
export function useMaxFontScale(): number {
  return useContext(FontScaleContext);
}

/** One step lighter for each weight, so headings still stand out from the text under them. */
const SOFTER: Partial<Record<string, TextStyle["fontWeight"]>> = {
  "900": "700",
  "800": "700",
  "700": "600",
  "600": "500",
};

const SoftTypeContext = createContext(false);

/**
 * Lighter type for every kit Text inside it (the customer app's Pick up & Drop: heavy titles and
 * bold everywhere looked crowded on phones). Opt-in, so other screens keep their weights.
 */
export function SoftType({ children }: { children: ReactNode }) {
  return <SoftTypeContext.Provider value>{children}</SoftTypeContext.Provider>;
}

export type TextProps = RNTextProps & { className?: string };

/**
 * Tailwind's font sizes and their line heights, in points (the app sets 1rem to 16, as on the
 * web), in the order Tailwind writes them: where a class list holds two, the later one wins, as in
 * CSS.
 */
const TEXT_SIZES: readonly (readonly [string, number, number])[] = [
  ["text-xs", 12, 16],
  ["text-sm", 14, 20],
  ["text-base", 16, 24],
  ["text-lg", 18, 28],
  ["text-xl", 20, 28],
  ["text-2xl", 24, 32],
  ["text-3xl", 30, 36],
  ["text-4xl", 36, 40],
  ["text-5xl", 48, 48],
  ["text-6xl", 60, 60],
];

/** Tailwind's line heights that are a share of the font size. */
const LEADING: Record<string, number> = {
  "leading-none": 1,
  "leading-tight": 1.25,
  "leading-snug": 1.375,
  "leading-normal": 1.5,
  "leading-relaxed": 1.625,
  "leading-loose": 2,
};

/** Turns a text's own size, in points, into the size to show. */
export type FluidSize = (points: number) => number;

const FluidTypeContext = createContext<FluidSize | null>(null);

/** Whether the FluidType in force also turns the sizes screens set in a style. */
const FluidOwnSizesContext = createContext(false);

/**
 * Type that follows the screen. Inside it, every kit Text, Input and Textarea shows its `text-*`
 * size as `size` turns it, so a screen's text grows and shrinks with the screen (Rides:
 * docs/rides-v3/DECISIONS.md V24). The phone's own text-size setting still applies on top, up to
 * the cap. A Text whose style sets its own `fontSize` keeps it, as its screen has sized it
 * already, unless `ownSizes` says that screens set their sizes in styles and these follow too.
 */
export function FluidType({ size, ownSizes = false, children }: { size: FluidSize; ownSizes?: boolean; children: ReactNode }) {
  return (
    <FluidTypeContext.Provider value={size}>
      <FluidOwnSizesContext.Provider value={ownSizes}>{children}</FluidOwnSizesContext.Provider>
    </FluidTypeContext.Provider>
  );
}

/** The size rule in force here, or null outside a FluidType. */
export function useFluidType(): FluidSize | null {
  return useContext(FluidTypeContext);
}

/** Whether the FluidType in force turns a size a style sets, too. */
export function useFluidOwnSizes(): boolean {
  return useContext(FluidOwnSizesContext);
}

/** A letter of a short bold label, in em: bold Plus Jakarta Sans runs about 0.53 ("Outstation" measures 5.29em). */
const LABEL_EM = 0.56;

/**
 * How far the phone's text size may enlarge a short label that has a fixed room, such as a tab's
 * name or a button's: as far as `cap` allows, but only while it still fits on one line, so it is
 * never broken in two. Never below the phone's normal size: a label too long even then wraps.
 */
export function fitScale(room: number, fontSize: number, label: string, cap: number, emPerLetter = LABEL_EM): number {
  const fits = room / (fontSize * Math.max(1, label.length) * emPerLetter);
  return Math.max(1, Math.min(cap, fits));
}

/** An arbitrary size or line height, a `text-` or `leading-` class with a value in brackets (px or rem), in points (1rem is 16). */
function arbitraryPoints(token: string, prefix: "text" | "leading"): number | null {
  const match = new RegExp(`^${prefix}-\\[(\\d*\\.?\\d+)(px|rem)\\]$`).exec(token);
  if (!match) return null;
  const value = Number(match[1]);
  return match[2] === "rem" ? value * 16 : value;
}

/**
 * The font size and line height a text shows under `size`, read from its `text-*` and `leading-*`
 * classes, the scale's (`text-sm`) or an arbitrary one (15px in brackets); null where it keeps its own
 * (no rule here, a size of its own in `style`, or no size class). An arbitrary size has no line
 * height of its own, so it gets one only from a `leading-*` class or its style.
 */
export function fluidTextStyle(
  className: string | undefined,
  style: Readonly<Partial<TextStyle>> | null | undefined,
  size: FluidSize | null,
  ownSizes = false,
): TextStyle | null {
  if (!size) return null;
  if (typeof style?.fontSize === "number") {
    if (!ownSizes) return null;
    const shown = size(style.fontSize);
    const ratio = shown / style.fontSize;
    return typeof style.lineHeight === "number"
      ? { fontSize: shown, lineHeight: Math.round(style.lineHeight * ratio * 10) / 10 }
      : { fontSize: shown };
  }
  const tokens = [...new Set((className ?? "").split(/\s+/))];
  let points: number | undefined;
  let line: number | undefined;
  for (const [token, own, height] of TEXT_SIZES) {
    if (tokens.includes(token)) {
      points = own;
      line = height;
    }
  }
  // Tailwind writes arbitrary values after the scale's, so one wins over a scale class.
  for (const token of tokens) {
    const own = arbitraryPoints(token, "text");
    if (own !== null) {
      points = own;
      line = undefined;
    }
  }
  if (points === undefined) return null;
  const shown = size(points);
  const ratio = shown / points;
  let leading: number | undefined;
  for (const [token, share] of Object.entries(LEADING)) {
    if (tokens.includes(token)) leading = share;
  }
  // `leading-5` is 1.25rem: 20 points at the class's own size; `leading-[22px]` is 22.
  const fixed = tokens.map((token) => /^leading-(\d+)$/.exec(token)).find((match) => match !== null);
  const arbitraryLeading = tokens.map((token) => arbitraryPoints(token, "leading")).find((value) => value !== null);
  const lineHeight =
    typeof style?.lineHeight === "number"
      ? style.lineHeight * ratio
      : leading !== undefined
        ? shown * leading
        : fixed
          ? Number(fixed[1]) * 4 * ratio
          : arbitraryLeading !== undefined && arbitraryLeading !== null
            ? arbitraryLeading * ratio
            : line !== undefined
              ? line * ratio
              : undefined;
  return lineHeight === undefined ? { fontSize: shown } : { fontSize: shown, lineHeight: Math.round(lineHeight * 10) / 10 };
}

/** English text from a model or a variable, in the partner's language when the catalog has it. */
function localize(children: TextProps["children"], translate: ((text: string) => string | null) | undefined) {
  if (!translate) return children;
  if (typeof children === "string") return translate(children) ?? children;
  if (Array.isArray(children)) {
    return children.map((child) => (typeof child === "string" ? (translate(child) ?? child) : child));
  }
  return children;
}

/** The words a Text will show, or null when it holds something other than words. */
function wordsOf(children: TextProps["children"]): string | null {
  if (children === null || children === undefined || typeof children === "boolean") return "";
  if (typeof children === "string" || typeof children === "number") return String(children);
  if (!Array.isArray(children)) return null;
  const parts = children.map(wordsOf);
  return parts.includes(null) ? null : parts.join("");
}

/**
 * Whether this text should give way in a row. A browser lets text shrink and wrap beside an icon or
 * a button; a phone does not unless told, so a sentence ran off the screen there while looking
 * right in Expo web. Short labels ("Edit", "Selected", a price) stay whole: unlike a browser, a
 * phone would otherwise break them mid-word.
 */
export function shouldShrink(className: string | undefined, children: TextProps["children"]): boolean {
  if (/(^|\s)(shrink-0|flex-shrink-0|flex-none)(\s|$)/.test(className ?? "")) return false;
  const words = wordsOf(children);
  if (words === null) return true;
  return words.length > 24 || (words.length > 14 && words.trim().includes(" "));
}

const SHRINK: TextStyle = { flexShrink: 1 };

const ShrinkLongTextContext = createContext(false);

/**
 * Turns on `shouldShrink` for every kit Text inside it. Opt-in, because it changes how text sits in
 * every row of a screen: the customer app turns it on at its root, where its screens copy the
 * website; the partner app's screens were laid out without it and do not.
 */
export function ShrinkLongText({ children }: { children: ReactNode }) {
  return <ShrinkLongTextContext.Provider value>{children}</ShrinkLongTextContext.Provider>;
}

export function Text({ className, style, maxFontSizeMultiplier, children, ...props }: TextProps) {
  const cap = useMaxFontScale();
  const shrinkLongText = useContext(ShrinkLongTextContext);
  const fluidSize = useContext(FluidTypeContext);
  const ownSizes = useContext(FluidOwnSizesContext);
  const translator = useTranslator();
  const locale = translator?.locale;
  const flat = StyleSheet.flatten(style);
  const tokens = new Set((className ?? "").split(/\s+/));
  const tabular = tokens.has("tabular-nums");
  const isWeb = Platform.OS === "web";
  const isMono = tokens.has("font-mono") || flat?.fontFamily === "monospace";
  const soft = useContext(SoftTypeContext);
  const asked = resolvedWeight(className, flat?.fontWeight);
  const weight = (soft ? SOFTER[String(asked)] : undefined) ?? asked;

  const webFont = isMono
    ? "ui-monospace, Menlo, Monaco, Consolas, monospace"
    : locale?.startsWith("hi")
      ? "'Mukta', var(--font-devanagari), system-ui, sans-serif"
      : locale?.startsWith("te")
        ? "'Hind Guntur', var(--font-telugu), system-ui, sans-serif"
        : "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif";

  const textStyle: TextStyle = {
    fontFamily: isWeb ? webFont : familyFor(className, weight, locale),
    // The font file already has its weight. Left with the class's `fontWeight`, Android may
    // thicken it a second time.
    ...(isWeb ? { fontWeight: weight } : soft && !isMono ? { fontWeight: "normal" as const } : null),
    ...(tabular ? { fontVariant: ["tabular-nums"] } : null),
  };
  const content = localize(children, translator?.translateText);
  return (
    <RNText
      className={className}
      // First, so a screen's own style still wins. Not on web, where the browser already does this.
      style={[
        shrinkLongText && !isWeb && shouldShrink(className, content) ? SHRINK : null,
        style,
        textStyle,
        fluidTextStyle(className, flat, fluidSize, ownSizes),
      ]}
      maxFontSizeMultiplier={maxFontSizeMultiplier ?? cap}
      {...props}
    >
      {content}
    </RNText>
  );
}
