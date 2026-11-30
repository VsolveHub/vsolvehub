import { createTranslator, type Message } from "@vsolve/mobile-ui";

import { catalogs } from "./index";

const english = catalogs["en-IN"];
const placeholders = (message: Message): string[] => {
  const texts = typeof message === "string" ? [message] : Object.values(message);
  return [...new Set(texts.flatMap((text) => [...(text ?? "").matchAll(/\{(\w+)\}/g)].map((m) => m[1])))].sort();
};

describe.each(["te-IN", "hi-IN"] as const)("the %s catalog", (locale) => {
  const catalog = catalogs[locale];

  it("has every English message", () => {
    const missing = Object.keys(english).filter((key) => catalog[key] === undefined);
    expect(missing).toEqual([]);
  });

  it("keeps every placeholder, so values still show in the sentence", () => {
    const broken = Object.keys(english).filter(
      (key) => JSON.stringify(placeholders(english[key])) !== JSON.stringify(placeholders(catalog[key])),
    );
    expect(broken).toEqual([]);
  });

  it("leaves no message in English, apart from brand names, sample names and values", () => {
    // What may stay as written: brands and products, the sample estimate's names, and units.
    const keep = /WhatsApp|V ?Solve( Hub)?|\bHub\b|Android|APK|Google Play|iOS|App Store|TestFlight|GSTIN|\bMB\b|Ramesh Electricals|Sunil Kumar/g;
    const english = Object.keys(catalogs["en-IN"]).filter((key) => {
      const own = catalog[key];
      if (typeof own !== "string" || own !== catalogs["en-IN"][key]) return false;
      return /[a-z]{3}/.test(own.replace(/\{\w+\}/g, "").replace(keep, ""));
    });
    expect(english).toEqual([]);
  });

  it("translates text that reaches the screen from models and variables", () => {
    const translator = createTranslator(locale, catalog, english);
    for (const shown of ["Your account is paused", "Not done", "Waiting on the customer", "Single Room"]) {
      const result = translator.translateText?.(shown);
      expect(result).toBeTruthy();
      expect(result).not.toBe(shown);
    }
  });
});

it("leaves English as it is for a partner who chose English", () => {
  const translator = createTranslator("en-IN", english, english);
  expect(translator.translateText?.("Your account is paused")).toBeNull();
});
