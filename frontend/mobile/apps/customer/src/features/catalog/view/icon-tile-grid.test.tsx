// Ported from frontend/apps/customer/features/catalog/components/icon-tile-grid.test.tsx
import { FontScaleCap } from "@vsolve/mobile-ui";
import { fireEvent, render, screen } from "@testing-library/react-native";

import { columnsFor, IconTileGrid } from "./icon-tile-grid";

async function layout(width: number) {
  await fireEvent(screen.getByTestId("icon-tile-list"), "layout", { nativeEvent: { layout: { width, height: 100, x: 0, y: 0 } } });
}

describe("columnsFor", () => {
  it.each([
    // [list width, text scale, columns]
    [0, 1, 2], // before layout: what most phones get
    [296, 1, 2], // a 360dp phone
    [296, 1.3, 1], // the same phone with large text
    [250, 1, 1], // a small phone
    [520, 1, 3], // a tablet or wide sheet
    [296, 0.85, 2], // small text never packs more than the normal size would
  ])("width %d at text scale %d fits %d", (width, scale, columns) => {
    expect(columnsFor(width, scale)).toBe(columns);
  });
});

describe("IconTileGrid", () => {
  it("renders nothing, not even its heading, when there are no items", async () => {
    await render(<IconTileGrid title="The professional brings" items={[]} />);

    expect(screen.queryByText("The professional brings")).toBeNull();
  });

  it("shows every label in full: no line limit cuts it short", async () => {
    await render(<IconTileGrid title="Please keep ready" items={["Clear space below AC", "Power socket nearby"]} />);

    for (const label of ["Clear space below AC", "Power socket nearby"]) {
      expect(screen.getByText(label).props.numberOfLines).toBeUndefined();
    }
  });

  it("puts two items in a row on a phone and one when the list is narrow", async () => {
    const items = ["Drill", "Screwdriver set", "Voltage tester"];
    await render(
      <FontScaleCap max={1}>
        <IconTileGrid title="The professional brings" items={items} />
      </FontScaleCap>,
    );

    await layout(296);
    expect(screen.getAllByTestId("icon-tile")).toHaveLength(3);
    expect(screen.getByTestId("icon-tile-list").props.children).toHaveLength(2);

    await layout(200);
    expect(screen.getByTestId("icon-tile-list").props.children).toHaveLength(3);
  });

  it("draws each label's own icon, and the tick for a keep-ready item nothing matches", async () => {
    await render(
      <IconTileGrid title="Please keep ready" items={["Ladder or stool", "Sealant gun"]} fallbackIcon="phosphor:check-circle" />,
    );

    // The icons are hidden from screen readers (the label is the accessible text), so the query
    // has to ask for hidden elements.
    const hidden = { includeHiddenElements: true };
    expect(screen.getByTestId("tool-icon-phosphor:ladder", hidden)).toBeTruthy();
    expect(screen.getByTestId("tool-icon-phosphor:check-circle", hidden)).toBeTruthy();
  });
});
