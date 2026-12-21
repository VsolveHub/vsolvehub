import { describe, expect, it } from "vitest";

import { normalizeSearchText, stemSearchWord } from "./search-text";

/** The cleaning table from the search brief. Backend `test_search_text.py` has the same rows. */
describe("normalizeSearchText", () => {
  it.each([
    ["AC service.", "ac service"],
    ["A.C. Service", "ac service"],
    ["a c service", "ac service"],
    ["R.O. repair", "ro repair"],
    ["Tap/leak!", "tap leak"],
    // A lone letter stays a word.
    ["a plumber", "a plumber"],
    // Digits never join.
    ["2 BHK, Kukatpally.", "2 bhk kukatpally"],
  ])("cleans %j to %j", (input, expected) => {
    expect(normalizeSearchText(input)).toBe(expected);
  });

  it("joins a longer run of single letters", () => {
    expect(normalizeSearchText("a b c service")).toBe("abc service");
  });

  it("does not join a single letter onto a word next to it", () => {
    expect(normalizeSearchText("ac b service")).toBe("ac b service");
  });

  it("folds compatibility characters and case", () => {
    expect(normalizeSearchText("ＡＣ　Ｓｅｒｖｉｃｅ")).toBe("ac service");
  });

  it("collapses spaces and trims", () => {
    expect(normalizeSearchText("   deep   CLEAN  ")).toBe("deep clean");
  });

  it("returns an empty string for nothing but punctuation", () => {
    expect(normalizeSearchText(" ... ")).toBe("");
  });

  it("lets a booking reference match however it is punctuated", () => {
    expect(normalizeSearchText("VSH-1234")).toBe(normalizeSearchText("vsh 1234"));
  });
});

describe("stemSearchWord", () => {
  it.each([
    ["servicing", "servic"],
    ["services", "servic"],
    ["repairs", "repair"],
    ["cleaning", "clean"],
    ["plumbers", "plumb"],
    ["installation", "install"],
  ])("trims %j to %j", (word, stem) => {
    expect(stemSearchWord(word)).toBe(stem);
  });

  it("keeps at least four letters", () => {
    expect(stemSearchWord("gas")).toBe("gas");
    expect(stemSearchWord("tap")).toBe("tap");
    expect(stemSearchWord("fans")).toBe("fans");
    expect(stemSearchWord("ac")).toBe("ac");
  });
});
