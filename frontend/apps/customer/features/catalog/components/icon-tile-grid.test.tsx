import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { ServiceDetail } from "../queries";
import { keepReadyItems, serviceEquipment } from "../service-prep";
import { IconTileGrid } from "./icon-tile-grid";

type Policy = ServiceDetail["policies"][number];

describe("IconTileGrid", () => {
  it("renders nothing, not even its heading, when there are no items", () => {
    const { container } = render(<IconTileGrid title="The professional brings" items={[]} />);

    expect(container).toBeEmptyDOMElement();
  });

  it("lists each item with its label as the text and the icon hidden", () => {
    render(<IconTileGrid title="The professional brings" items={["drill", "screwdriver set"]} />);

    const list = screen.getByRole("list");
    const items = within(list).getAllByRole("listitem");
    expect(screen.getByRole("heading", { name: "The professional brings" })).toBeInTheDocument();
    expect(items.map((item) => item.textContent)).toEqual(["Drill", "Screwdriver set"]);
    for (const item of items) {
      expect(item.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    }
  });

  it("shows every label in full: nothing clamps, truncates or shrinks it below text-sm", () => {
    render(<IconTileGrid title="Please keep ready" items={["Clear space below AC", "Power socket nearby"]} />);

    for (const item of within(screen.getByRole("list")).getAllByRole("listitem")) {
      const label = item.querySelector("span:last-child");
      expect(label).not.toBeNull();
      expect(label?.className).not.toMatch(/line-clamp|truncate|text-\[1[01]px\]/);
      expect(label?.className).toContain("text-sm");
    }
    expect(screen.getByText("Clear space below AC")).toBeInTheDocument();
  });

  it("lets the columns follow the room there is instead of a fixed four", () => {
    render(<IconTileGrid title="The professional brings" items={["Drill"]} />);

    const list = screen.getByRole("list");
    expect(list.className).toContain("auto-fill");
    expect(list.className).not.toContain("grid-cols-4");
  });
});

describe("serviceEquipment", () => {
  it("combines every option's tools in option order, without duplicates", () => {
    expect(
      serviceEquipment([
        { equipment: ["screwdriver set", "drill"] },
        { equipment: ["Drill", "measuring tape", " drill "] },
        {},
        { equipment: ["spirit level"] },
      ]),
    ).toEqual(["screwdriver set", "drill", "measuring tape", "spirit level"]);
  });

  it("is empty when no option publishes a tool", () => {
    expect(serviceEquipment(undefined)).toEqual([]);
    expect(serviceEquipment([{ equipment: [] }, {}])).toEqual([]);
  });
});

describe("keepReadyItems", () => {
  function row(text: string, display_order: number, kind: Policy["kind"] = "CUSTOMER_PROVIDES") {
    return { id: text, kind, title: "", text, display_order, image_url: "" } as Policy;
  }

  it("takes only the keep-ready rows, in display order", () => {
    expect(
      keepReadyItems([
        row("Clear work area", 3),
        row("Spare parts", 1, "EXCLUDED"),
        row("Power point", 1),
        row("Ladder or stool", 2),
      ]),
    ).toEqual(["Power point", "Ladder or stool", "Clear work area"]);
  });
});
