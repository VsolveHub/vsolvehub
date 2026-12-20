import { createElement } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/features/session/queries", () => ({ useCustomerSession: () => ({ isAuthenticated: true }) }));
vi.mock("@vsolve/query", () => ({ usePagedList: () => ({ items: [], isLoading: false, hasMore: false }) }));
vi.mock("@/features/stays/view", () => ({ StayEnquiryCard: () => null, StayVisitCard: () => null, UnlockedContacts: () => createElement("p", null, "Unlocked owners") }));
const { default: MyStays } = await import("./page");

describe("My stays", () => {
  it("opens on Unlocked and keeps enquiries and visits in separate tabs with honest empty states", () => {
    render(createElement(MyStays));
    expect(screen.getByRole("heading", { name: "My stays" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Unlocked" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("Unlocked owners")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Enquiries" }));
    expect(screen.getByText("No enquiries yet")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Visits" }));
    expect(screen.getByText("No visits yet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Browse stays" })).toHaveAttribute("href", "/stays");
  });
});
