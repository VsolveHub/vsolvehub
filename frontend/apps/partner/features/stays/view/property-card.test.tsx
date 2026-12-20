import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

import type { StayProperty } from "@/features/stays/queries";
import { withI18n } from "@/i18n/test-utils";

import { PropertyCard } from "./property-card";

const property = {
  id: "property-1",
  title: "Lake view",
  location_text: "Gachibowli, Hyderabad",
  description: "",
  price_period: "MONTH",
  moderation_status: "PENDING",
  listing_status: "ACTIVE",
  structured_fields: {},
  custom_amenities: [],
  media: [{ id: "m1", url: "https://media.example/lake-view.jpg", caption: "", display_order: 0 }],
  units: [],
  visit_slots: [],
} as unknown as StayProperty;

function renderCard(over: Partial<StayProperty> = {}) {
  render(withI18n(
    <QueryClientProvider client={new QueryClient()}>
      <PropertyCard property={{ ...property, ...over }} variant={undefined} />
    </QueryClientProvider>,
  ));
}

describe("a stay property's card", () => {
  it("shows the host's photo whole rather than cropped to the frame", () => {
    renderCard();
    const photo = screen.getByRole("img", { name: "Lake view" });
    expect(photo).toHaveClass("object-contain");
    expect(photo).not.toHaveClass("object-cover");
  });

  it("puts Rooms first and Manage after it, with Archive set apart at the end of the menu", () => {
    renderCard();
    const rooms = screen.getByRole("link", { name: "Rooms" });
    const manage = screen.getByText("Manage");
    // Manage follows the main action, at the right end of the row.
    expect(rooms.compareDocumentPosition(manage) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    const menu = manage.closest("details")!;
    const choices = within(menu).getAllByRole("button").map((button) => button.textContent);
    expect(choices).toEqual(["Edit details", "Building photos", "Room types & rooms", "Visiting hours", "Archive"]);
    const separator = within(menu).getByRole("separator");
    expect(separator.nextElementSibling).toHaveTextContent("Archive");
  });

  it("asks to share the number only while an approved listing's owner has not agreed", () => {
    renderCard({ moderation_status: "APPROVED", contact_consent_at: "2026-12-01T00:00:00Z" });
    expect(screen.queryByRole("checkbox", { name: /Share my number/ })).toBeNull();
    cleanup();
    renderCard({ moderation_status: "APPROVED", contact_consent_at: null });
    expect(screen.getByRole("checkbox", { name: /Share my number/ })).not.toBeChecked();
  });
});
