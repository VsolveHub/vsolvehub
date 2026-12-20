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
});

describe("toolLabel", () => {
  it("capitalises the first letter and leaves the rest as written", () => {
    expect(toolLabel("screwdriver set")).toBe("Screwdriver set");
    expect(toolLabel("  drill ")).toBe("Drill");
    expect(toolLabel("MCB tester")).toBe("MCB tester");
  });
});

describe("ToolIcon", () => {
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
