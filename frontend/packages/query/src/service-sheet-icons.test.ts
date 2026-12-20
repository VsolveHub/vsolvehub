import { describe, expect, it } from "vitest";

import { SERVICE_SHEET_ICON_SHAPES, type ServiceSheetIconId } from "./service-sheet-icon-shapes";
import {
  KEEP_READY_ICON_FALLBACK,
  KEYWORD_RULES,
  SERVICE_SHEET_LABELS,
  TOOL_ICON_FALLBACK,
  serviceSheetIcon,
  serviceSheetIconId,
  toolLabel,
} from "./service-sheet-icons";

const normalise = (label: string) => label.trim().replace(/\s+/g, " ").toLocaleLowerCase();

describe("service sheet icon shapes", () => {
  it("has a drawable shape for every icon the tables, rules and fallbacks use", () => {
    const used = new Set<ServiceSheetIconId>([
      TOOL_ICON_FALLBACK,
      KEEP_READY_ICON_FALLBACK,
      ...KEYWORD_RULES.map(([id]) => id),
      ...[...SERVICE_SHEET_LABELS.tools, ...SERVICE_SHEET_LABELS.keepReady].map((label) =>
        serviceSheetIconId(label),
      ),
    ]);
    for (const id of used) {
      const shape = SERVICE_SHEET_ICON_SHAPES[id];
      expect(shape.viewBox.split(" ").map(Number).every(Number.isFinite), id).toBe(true);
      expect(shape.paths.length, id).toBeGreaterThan(0);
      // Every path starts with a move-to ("M", or "m", which is absolute at the start of a path).
      for (const d of shape.paths) expect(d, id).toMatch(/^[Mm]/);
    }
  });
});

describe("serviceSheetIconId", () => {
  it.each([
    ["Screwdriver set", "phosphor:screwdriver"],
    ["Drill", "google:tools_power_drill"],
    ["Combination pliers", "google:tools_pliers_wire_stripper"],
    ["Measuring tape", "google:measuring_tape"],
    ["Spirit level", "google:tools_level"],
    ["Hair dryer", "phosphor:hair-dryer"],
    ["Makeup kit", "google:lips"],
    ["Ladder or stool", "phosphor:ladder"],
    ["Two clean towels", "phosphor:towel"],
    ["Gas cylinder access", "google:propane_tank"],
    ["AC unit & stand", "google:heat_pump"],
    ["Your budget range", "google:currency_rupee"],
    ["Music choice", "phosphor:music-notes"],
    ["Shade ideas", "phosphor:swatches"],
  ])("gives %s its own icon: %s", (label, id) => {
    expect(serviceSheetIconId(label)).toBe(id);
  });

  it("looks a label up whatever its case and spacing", () => {
    expect(serviceSheetIconId("  screwdriver   SET ")).toBe("phosphor:screwdriver");
  });

  it("keeps the two lists apart: no label is in both tables", () => {
    const tools = new Set(SERVICE_SHEET_LABELS.tools.map(normalise));
    expect(SERVICE_SHEET_LABELS.keepReady.map(normalise).filter((label) => tools.has(label))).toEqual([]);
  });

  it.each([
    ["Cordless drill", "google:tools_power_drill"],
    ["Tall ladder", "phosphor:ladder"],
    ["Nose pliers", "google:tools_pliers_wire_stripper"],
    ["Power meter", "google:electric_meter"],
    ["Wall socket nearby", "phosphor:plug"],
    ["Pet's water bowl", "phosphor:dog"],
    ["Rubber mats", "phosphor:toolbox"],
    ["Rooms emptied", "google:crop_free"],
  ])("finds a new label by its words: %s → %s", (label, id) => {
    expect(serviceSheetIconId(label)).toBe(id);
  });

  it("matches whole words, not the inside of a longer word", () => {
    // "lamp" is not in "clamp", "car" is not in "cards"
    expect(serviceSheetIconId("Clamp tool")).toBe("phosphor:toolbox");
    expect(serviceSheetIconId("Gift cards", KEEP_READY_ICON_FALLBACK)).toBe(KEEP_READY_ICON_FALLBACK);
  });

  it("gives a label nothing matches the caller's fallback", () => {
    expect(serviceSheetIconId("Sealant gun")).toBe(TOOL_ICON_FALLBACK);
    expect(serviceSheetIconId("Sealant gun", KEEP_READY_ICON_FALLBACK)).toBe(KEEP_READY_ICON_FALLBACK);
    expect(serviceSheetIconId("   ", KEEP_READY_ICON_FALLBACK)).toBe(KEEP_READY_ICON_FALLBACK);
  });
});

describe("serviceSheetIcon", () => {
  it("returns the id with the shape to draw", () => {
    const icon = serviceSheetIcon("Drill");
    expect(icon.id).toBe("google:tools_power_drill");
    expect(icon.viewBox).toBe("0 -960 960 960");
    expect(icon.paths.length).toBeGreaterThan(0);
    expect(serviceSheetIcon("Screwdriver set").viewBox).toBe("0 0 256 256");
  });
});

describe("toolLabel", () => {
  it("capitalises the first letter and leaves the rest as written", () => {
    expect(toolLabel("screwdriver set")).toBe("Screwdriver set");
    expect(toolLabel("  drill ")).toBe("Drill");
    expect(toolLabel("MCB tester")).toBe("MCB tester");
  });
});
