// Ported from frontend/packages/ui/src/i18n.tsx
import { createContext, useContext, useMemo, type ReactNode } from "react";

export type Locale = "en-IN" | "te-IN" | "hi-IN";
export const DEFAULT_LOCALE: Locale = "en-IN";
export type Message = string | ({ other: string } & Partial<Record<Intl.LDMLPluralRule, string>>);
export type Catalog = Record<string, Message>;

export interface Translator {
  locale: Locale;
  t: (key: string, params?: Record<string, string | number>) => string;
  n: (value: number, options?: Intl.NumberFormatOptions) => string;
  /**
   * The current language's version of an English message, or null. Text that reaches the screen
   * from a model or a variable (a status label, a step name) is translated by exact match against
   * the English catalog, so it follows the language without being rewritten to a t() call.
   */
  translateText?: (text: string) => string | null;
}

const I18nContext = createContext<Translator | null>(null);

function interpolate(template: string, params?: Record<string, string | number>): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
}

export function createTranslator(locale: Locale, catalog: Catalog, source?: Catalog): Translator {
  let pluralRules: Intl.PluralRules | null = null;
  if (typeof Intl !== "undefined" && typeof Intl.PluralRules === "function") {
    try {
      pluralRules = new Intl.PluralRules(locale);
    } catch {
      pluralRules = null;
    }
  }

  let numberFormat: Intl.NumberFormat | null = null;
  if (typeof Intl !== "undefined" && typeof Intl.NumberFormat === "function") {
    try {
      numberFormat = new Intl.NumberFormat(locale);
    } catch {
      numberFormat = null;
    }
  }

  const selectPlural = (count: number): Intl.LDMLPluralRule => {
    if (pluralRules) {
      try {
        return pluralRules.select(count);
      } catch {
        // fallback below
      }
    }
    // Standard CLDR plural rule fallback for Indian locales (en-IN, te-IN, hi-IN)
    // English (en): 1 -> 'one', otherwise -> 'other'
    // Telugu (te): 1 -> 'one', otherwise -> 'other'
    // Hindi (hi): 0, 1 -> 'one', otherwise -> 'other'
    if (locale === "hi-IN") {
      return count === 0 || count === 1 ? "one" : "other";
    }
    return count === 1 ? "one" : "other";
  };

  const t: Translator["t"] = (key, params) => {
    const entry = catalog[key];
    if (entry === undefined) {
      if (__DEV__) {
        console.warn(`[i18n] Missing message for key "${key}" in ${locale}.`);
      }
      return key;
    }
    if (typeof entry === "string") return interpolate(entry, params);
    const count = params?.count;
    if (typeof count !== "number") return interpolate(entry.other, params);
    const category = selectPlural(count);
    return interpolate(entry[category] ?? entry.other, params);
  };

  let byEnglish: Map<string, string> | null = null;
  const translateText = (text: string): string | null => {
    if (!source || locale === DEFAULT_LOCALE) return null;
    if (byEnglish === null) {
      byEnglish = new Map();
      for (const [key, message] of Object.entries(source)) {
        if (typeof message === "string" && !byEnglish.has(message)) byEnglish.set(message, key);
      }
    }
    const key = byEnglish.get(text.trim());
    if (key === undefined) return null;
    const message = catalog[key];
    if (typeof message !== "string") return null;
    // Keep the spaces around the words: they separate them from the text next to them.
    const lead = /^\s*/.exec(text)?.[0] ?? "";
    const trail = /\s*$/.exec(text)?.[0] ?? "";
    return `${lead}${message}${trail}`;
  };
  return {
    locale,
    t,
    translateText,
    n: (value, options) => {
      if (options && typeof Intl !== "undefined" && typeof Intl.NumberFormat === "function") {
        try {
          return new Intl.NumberFormat(locale, options).format(value);
        } catch {
          // fallback
        }
      }
      if (numberFormat) {
        try {
          return numberFormat.format(value);
        } catch {
          // fallback
        }
      }
      return typeof value.toLocaleString === "function" ? value.toLocaleString(locale) : String(value);
    },
  };
}

export function I18nProvider({
  locale = DEFAULT_LOCALE,
  catalog,
  source,
  children,
}: {
  locale?: Locale;
  catalog: Catalog;
  /** The English catalog: lets Text translate English it receives from models and variables. */
  source?: Catalog;
  children: ReactNode;
}) {
  const translator = useMemo(() => createTranslator(locale, catalog, source), [locale, catalog, source]);
  return <I18nContext.Provider value={translator}>{children}</I18nContext.Provider>;
}

let fallbackTranslator: Translator | null = null;

/**
 * What `useT` reads where no I18nProvider is mounted. The apps always mount one; this is for
 * tests that render a screen on its own, so they read the English text instead of message keys.
 */
export function setFallbackCatalog(locale: Locale, catalog: Catalog): void {
  fallbackTranslator = createTranslator(locale, catalog);
}

export function useTranslator(): Translator {
  const context = useContext(I18nContext);
  return useMemo(() => context ?? fallbackTranslator ?? createTranslator(DEFAULT_LOCALE, {}), [context]);
}

export function useT(): Translator["t"] {
  return useTranslator().t;
}
