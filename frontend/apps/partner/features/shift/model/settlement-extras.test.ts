import { createTranslator } from "@vsolve/ui";
import { describe, expect, it } from "vitest";
import { catalogs } from "@/i18n/catalogs";
import { settlementExtraTitle } from "./settlement-extras";

const { t } = createTranslator("en-IN", catalogs["en-IN"]);

describe("settlement extra-work labels", () => {
  it("formats both code-only and quantity-bearing server descriptions", () => {
    expect(settlementExtraTitle("carry_distance_over_50m_per_worker_day", t)).toBe("Carrying distance over 50 m");
    expect(settlementExtraTitle("floor_above_first_per_worker_day: 1 worker-days", t)).toBe("Work above the first floor");
  });
  it("preserves free-form and overtime descriptions", () => {
    expect(settlementExtraTitle("Overtime: 2 workers x 4 hours", t)).toBe("Overtime: 2 workers x 4 hours");
    expect(settlementExtraTitle("Special access work", t)).toBe("Special access work");
  });
  it("humanizes unfamiliar codes and resolves known names in the selected language", () => {
    expect(settlementExtraTitle("special_access_per_worker_day", t)).toBe("Special access");
    const hindi = createTranslator("hi-IN", catalogs["hi-IN"]);
    expect(settlementExtraTitle("packing_materials_per_worker_day", hindi.t)).toBe("सामग्री की पैकिंग");
  });
});
