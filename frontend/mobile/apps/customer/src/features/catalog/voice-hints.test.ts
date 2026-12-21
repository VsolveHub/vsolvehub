import * as fixtures from "../../../../../../packages/testing/src/fixtures";

import { MAX_VOICE_HINTS, voiceHintsFromCategories } from "./voice-hints";

describe("voiceHintsFromCategories", () => {
  it("lists category names, then subcategory names, each once", () => {
    const hints = voiceHintsFromCategories([
      fixtures.category({
        slug: "ac",
        name: "AC Services",
        subcategories: [
          fixtures.subcategory({ slug: "split", name: "Split AC" }),
          fixtures.subcategory({ id: "2", slug: "ro", name: "RO" }),
        ],
      }),
      fixtures.category({
        id: "c2",
        slug: "ro-cat",
        name: "ro",
        subcategories: [fixtures.subcategory({ id: "3", slug: "geyser", name: "Geyser" })],
      }),
    ]);

    expect(hints).toEqual(["AC Services", "ro", "Split AC", "Geyser"]);
  });

  it("stops at 100", () => {
    const many = Array.from({ length: 150 }, (_, index) =>
      fixtures.category({ id: `c${index}`, slug: `c${index}`, name: `Category ${index}`, subcategories: [] }),
    );

    expect(voiceHintsFromCategories(many)).toHaveLength(MAX_VOICE_HINTS);
  });

  it("is undefined until the catalogue has loaded", () => {
    expect(voiceHintsFromCategories(undefined)).toBeUndefined();
    expect(voiceHintsFromCategories([])).toBeUndefined();
  });
});
