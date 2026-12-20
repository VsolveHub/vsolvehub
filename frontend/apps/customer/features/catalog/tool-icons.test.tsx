import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ToolIcon, toolIconKey, toolLabel } from "./tool-icons";

describe("toolIconKey", () => {
  it.each([
    ["drill", "drill"],
    ["Power drill", "drill"],
    ["screwdriver set", "screwdriver"],
    ["measuring tape", "ruler"],
    ["Spirit level", "ruler"],
    ["ladder", "ladder"],
    ["Ladder or stool", "ladder"],
    ["multimeter", "multimeter"],
    ["voltage tester", "tester"],
    ["hammer", "hammer"],
    ["paint roller", "paint-roller"],
    ["Paint brush", "paintbrush"],
    ["wire stripper", "cable"],
    ["Torch", "flashlight"],
    ["safety gloves", "hard-hat"],
    ["Water supply", "droplets"],
    ["pressure gauge", "gauge"],
    ["Clear work area", "move"],
    ["Power point", "plug-zap"],
    ["Extension board", "plug-zap"],
    ["spanner", "wrench"],
  ])("%s → %s", (label, key) => {
    expect(toolIconKey(label)).toBe(key);
  });

  it("gives a label nothing matches the wrench", () => {
    expect(toolIconKey("sealant gun")).toBe("wrench");
    expect(toolIconKey("")).toBe("wrench");
  });

  it("uses the caller's fallback when nothing matches", () => {
    expect(toolIconKey("Shelves emptied", "circle-check")).toBe("circle-check");
    expect(toolIconKey("Running water", "circle-check")).toBe("droplets");
  });

  it.each([
    // A keyword inside a longer word is not a match.
    ["Clamp meter", "gauge"],
    ["Medical records", "stethoscope"],
    ["Warranty card, if any", "file-text"],
    ["Plants moved aside", "move"],
    ["Design catalogue", "file-text"],
    // A whole word or its plural is.
    ["Two clean towels", "shirt"],
    ["Storage boxes", "package"],
    ["Pet's leash & collar", "paw-print"],
    // A keyword ending in * matches the words it starts.
    ["Floor cleared", "move"],
    ["Ironing board", "shirt"],
    ["Vaccination card", "stethoscope"],
  ])("matches words, not fragments: %s → %s", (label, key) => {
    expect(toolIconKey(label)).toBe(key);
  });

  it.each([
    ["Hair dryer", "wind"],
    ["Facial kit", "sparkles"],
    ["Hair extensions", "sparkles"],
    ["Wax heater", "flame"],
    ["Pruning shears", "scissors"],
    ["Bootable USB drive", "hard-drive"],
    ["Suction tanker", "car"],
    ["WiFi name & password", "wifi"],
    ["Screen lock code", "key"],
    ["Site contact person", "smartphone"],
    ["Event date & venue", "calendar-clock"],
    ["Work location", "map-pin"],
    ["Guest count", "users"],
    ["List of jobs", "list-checks"],
    ["Design ideas", "lightbulb"],
    ["New part, if bought", "package"],
    ["Outdoor unit access", "move"],
    ["MCB board access", "plug-zap"],
    ["Main valve access", "droplets"],
    ["Room sizes, if known", "ruler"],
  ])("knows the service-sheet vocabulary: %s → %s", (label, key) => {
    expect(toolIconKey(label)).toBe(key);
  });
});

describe("toolLabel", () => {
  it("capitalises the first letter and leaves the rest as written", () => {
    expect(toolLabel("screwdriver set")).toBe("Screwdriver set");
    expect(toolLabel("  drill ")).toBe("Drill");
    expect(toolLabel("MCB tester")).toBe("MCB tester");
  });
});

describe("ToolIcon", () => {
  it("draws the fallback it is given for an unmatched label", () => {
    const { container } = render(<ToolIcon label="Shelves emptied" fallback="circle-check" />);
    expect(container.querySelector("svg")).toHaveAttribute("data-tool-icon", "circle-check");
  });

  it("draws the four icons lucide lacks, hidden from screen readers", () => {
    for (const [label, key] of [
      ["ladder", "ladder"],
      ["screwdriver set", "screwdriver"],
      ["multimeter", "multimeter"],
      ["line tester", "tester"],
    ] as const) {
      const { container, unmount } = render(<ToolIcon label={label} />);
      const svg = container.querySelector("svg");
      expect(svg).not.toBeNull();
      expect(svg).toHaveAttribute("aria-hidden", "true");
      expect(svg).toHaveAttribute("data-tool-icon", key);
      unmount();
    }
  });
});
