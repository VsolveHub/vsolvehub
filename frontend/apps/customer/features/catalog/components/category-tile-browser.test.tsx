import { fireEvent, render, screen, within } from "@testing-library/react";
import { fixtures } from "@vsolve/testing";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ServiceDetail } from "../queries";
import { CategoryTileBrowser } from "./category-tile-browser";

const state = vi.hoisted(() => ({ detail: undefined as unknown }));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("../client-queries", () => ({
  useServiceDetail: () => ({ data: state.detail, isLoading: false }),
}));
vi.mock("@/features/legal/client-queries", () => ({
  useCancellationPolicy: () => ({ data: undefined, isLoading: false }),
}));
vi.mock("@/features/checkout/queries", () => ({ useCart: () => ({ data: undefined }) }));
vi.mock("./tile-desktop-split-pane", () => ({ TileDesktopSplitPane: () => null }));
vi.mock("./add-to-cart-button", () => ({ AddToCartButton: () => null }));

function policy(id: string, kind: ServiceDetail["policies"][number]["kind"], title: string, text: string, order: number) {
  return { id, kind, title, text, display_order: order, image_url: "" };
}

const WITH_PROCESS = fixtures.serviceDetail({
  variants: [fixtures.serviceVariantConfiguration({ equipment: ["drill"] })],
  policies: [
    policy("p1", "INCLUDED", "", "Testing after the repair", 1),
    policy("p2", "PROCESS", "Fix the fault", "The professional repairs what was found.", 2),
    policy("p3", "PROCESS", "Check the problem", "The professional looks at the issue first.", 1),
  ],
});

function openSheet() {
  render(
    <CategoryTileBrowser
      category={fixtures.category()}
      services={[fixtures.serviceCard()]}
      activeTileSlug={null}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Add" }));
  return screen.getByRole("dialog");
}

describe("What you can book pop-up: Our process", () => {
  beforeEach(() => {
    state.detail = WITH_PROCESS;
  });

  it("shows the service page's process steps after the included card", () => {
    const sheet = openSheet();

    const heading = within(sheet).getByRole("heading", { name: "Our process" });
    expect(within(sheet).getAllByText("Check the problem").length).toBeGreaterThan(0);
    expect(within(sheet).getAllByText("Fix the fault").length).toBeGreaterThan(0);
    // Not the service page's heading.
    expect(within(sheet).queryByText("How it works")).toBeNull();

    // After "What's included", before the visit-needs sections.
    const included = within(sheet).getByText("Testing after the repair");
    const brings = within(sheet).getByRole("heading", { name: "The professional brings" });
    expect(included.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(heading.compareDocumentPosition(brings) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("is hidden when the service has no process steps", () => {
    state.detail = fixtures.serviceDetail({
      policies: [policy("p1", "INCLUDED", "", "Testing after the repair", 1)],
    });
    const sheet = openSheet();

    expect(within(sheet).queryByRole("heading", { name: "Our process" })).toBeNull();
  });
});
