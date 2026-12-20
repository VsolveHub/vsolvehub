import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { KEEP_READY_ICON_FALLBACK, ToolIcon, toolIconKey, toolLabel } from "./tool-icons";

// Which icon a label gets is tested in packages/query/src/service-sheet-icons.test.ts; this file
// checks the website draws it.

describe("ToolIcon", () => {
  it("draws the label's own icon, filled with the text colour and hidden from screen readers", () => {
    const { container } = render(<ToolIcon label="Drill" className="size-5" />);
    const svg = container.querySelector("svg");

    expect(svg).toHaveAttribute("data-tool-icon", "google:tools_power_drill");
    expect(svg).toHaveAttribute("viewBox", "0 -960 960 960");
    expect(svg).toHaveAttribute("fill", "currentColor");
    expect(svg).toHaveAttribute("aria-hidden", "true");
    expect(svg).toHaveClass("size-5");
    expect(svg?.querySelectorAll("path").length).toBeGreaterThan(0);
  });

  it("draws Phosphor icons in their own grid", () => {
    const { container } = render(<ToolIcon label="Ladder or stool" />);
    const svg = container.querySelector("svg");

    expect(svg).toHaveAttribute("data-tool-icon", "phosphor:ladder");
    expect(svg).toHaveAttribute("viewBox", "0 0 256 256");
  });

  it("draws the fallback it is given for a label nothing matches", () => {
    const { container } = render(<ToolIcon label="Sealant gun" fallback={KEEP_READY_ICON_FALLBACK} />);
    expect(container.querySelector("svg")).toHaveAttribute("data-tool-icon", "phosphor:check-circle");
  });
});

describe("toolIconKey and toolLabel", () => {
  it("are the shared lookups", () => {
    expect(toolIconKey("Measuring tape")).toBe("google:measuring_tape");
    expect(toolLabel("screwdriver set")).toBe("Screwdriver set");
  });
});
