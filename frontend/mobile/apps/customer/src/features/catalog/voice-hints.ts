import type { Category } from "./client-queries";

/** Most phrases the speech engine is told to expect. */
export const MAX_VOICE_HINTS = 100;

/**
 * The words this catalogue is made of, to tell the phone's speech engine what to expect, so it
 * hears "AC", "RO" or "geyser" instead of something that sounds similar.
 *
 * Built only from the **loaded** catalogue (category names, then subcategory names, each once, at
 * most 100) and never typed into the app. `undefined` while the catalogue is not loaded, which
 * leaves the engine's own vocabulary alone.
 */
export function voiceHintsFromCategories(
  categories: readonly Category[] | undefined,
): string[] | undefined {
  if (!categories || categories.length === 0) return undefined;
  const seen = new Set<string>();
  const hints: string[] = [];
  const add = (name: string) => {
    const hint = name.trim();
    const key = hint.toLowerCase();
    if (hint === "" || seen.has(key) || hints.length >= MAX_VOICE_HINTS) return;
    seen.add(key);
    hints.push(hint);
  };
  categories.forEach((category) => add(category.name));
  categories.forEach((category) => category.subcategories.forEach((sub) => add(sub.name)));
  return hints.length > 0 ? hints : undefined;
}
