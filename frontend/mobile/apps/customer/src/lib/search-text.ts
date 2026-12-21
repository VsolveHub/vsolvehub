// Ported from frontend/apps/customer/lib/search-text.ts
/**
 * The one way search text is cleaned before it is compared.
 *
 * Speech engines hand back formatted text — a capital letter, a full stop,
 * sometimes "A.C." for the letters — and a person typing adds the odd slash or
 * exclamation mark. Comparing that raw text to a catalogue name meant that
 * `service.` never matched `service`.
 *
 * Both sides of every comparison go through this, so the query and the thing it
 * is compared to are always in the same shape. The backend has the same rules in
 * `backend/common/search_text.py`; keep the two in step, and the table of
 * examples in `search-text.test.ts` matches the one in its tests.
 *
 * The rules, in order:
 * 1. Unicode NFKC, then lowercase.
 * 2. Every character that is not a letter or a digit becomes a space.
 * 3. Two or more single letters in a row join into one word ("a c" → "ac").
 *    A single letter on its own stays, and digits never join.
 * 4. Collapse spaces and trim.
 */
export function normalizeSearchText(raw: string): string {
  const spaced = raw
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
  // Lookarounds rather than `\b`, which only knows ASCII letters.
  return spaced.replace(
    /(?<![\p{L}\p{N}])\p{L}(?: \p{L}(?![\p{L}\p{N}]))+/gu,
    (run) => run.replace(/ /g, ""),
  );
}

/** Endings trimmed from a query word, longest first. Same list as the assistant's. */
const WORD_ENDINGS = ["ation", "ing", "ers", "er", "es", "s"] as const;

/** A trimmed word never gets shorter than this, so "gas" stays "gas" and "tap" stays "tap". */
const MIN_STEM_LENGTH = 4;

/**
 * Trims one ending off a cleaned word: "servicing" and "services" → "servic".
 *
 * Words are matched by their start, so "servic" finds "Service". At least four
 * letters are always kept.
 */
export function stemSearchWord(word: string): string {
  for (const ending of WORD_ENDINGS) {
    if (word.endsWith(ending) && word.length - ending.length >= MIN_STEM_LENGTH) {
      return word.slice(0, -ending.length);
    }
  }
  return word;
}

/** The longest search the server accepts (`q` max_length in the search endpoint). */
export const MAX_SEARCH_LENGTH = 120;
