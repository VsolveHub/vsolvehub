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

const JAKARTA_FAMILIES: readonly [string, string][] = [
  ["font-black", "PlusJakartaSans_800ExtraBold"],
  ["font-extrabold", "PlusJakartaSans_800ExtraBold"],
  ["font-bold", "PlusJakartaSans_700Bold"],
  ["font-semibold", "PlusJakartaSans_600SemiBold"],
  ["font-medium", "PlusJakartaSans_500Medium"],
  ["font-normal", "PlusJakartaSans_400Regular"],
];

const MUKTA_FAMILIES: readonly [string, string][] = [
  ["font-black", "Mukta_800ExtraBold"],
  ["font-extrabold", "Mukta_800ExtraBold"],
  ["font-bold", "Mukta_700Bold"],
  ["font-semibold", "Mukta_600SemiBold"],
  ["font-medium", "Mukta_500Medium"],
  ["font-normal", "Mukta_400Regular"],
];

const HIND_GUNTUR_FAMILIES: readonly [string, string][] = [
  ["font-black", "HindGuntur_700Bold"],
  ["font-extrabold", "HindGuntur_700Bold"],
  ["font-bold", "HindGuntur_700Bold"],
  ["font-semibold", "HindGuntur_600SemiBold"],
  ["font-medium", "HindGuntur_500Medium"],
  ["font-normal", "HindGuntur_400Regular"],
];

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

export type TextProps = RNTextProps & { className?: string };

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
  const translator = useTranslator();
  const locale = translator?.locale;
  const flat = StyleSheet.flatten(style);
  const tokens = new Set((className ?? "").split(/\s+/));
  const tabular = tokens.has("tabular-nums");
  const isWeb = Platform.OS === "web";
  const isMono = tokens.has("font-mono") || flat?.fontFamily === "monospace";
  const weight = resolvedWeight(className, flat?.fontWeight);

  const webFont = isMono
    ? "ui-monospace, Menlo, Monaco, Consolas, monospace"
    : locale?.startsWith("hi")
      ? "'Mukta', var(--font-devanagari), system-ui, sans-serif"
      : locale?.startsWith("te")
        ? "'Hind Guntur', var(--font-telugu), system-ui, sans-serif"
        : "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif";

  const textStyle: TextStyle = {
    fontFamily: isWeb ? webFont : familyFor(className, weight, locale),
    ...(isWeb ? { fontWeight: weight } : null),
    ...(tabular ? { fontVariant: ["tabular-nums"] } : null),
  };
  const content = localize(children, translator?.translateText);
  return (
    <RNText
      className={className}
      // First, so a screen's own style still wins. Not on web, where the browser already does this.
      style={[shrinkLongText && !isWeb && shouldShrink(className, content) ? SHRINK : null, style, textStyle]}
      maxFontSizeMultiplier={maxFontSizeMultiplier ?? cap}
      {...props}
    >
      {content}
    </RNText>
  );
}
