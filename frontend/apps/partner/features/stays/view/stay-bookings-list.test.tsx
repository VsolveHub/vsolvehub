import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const action = vi.fn(async () => ({}));

vi.mock("@/features/stays/queries", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/stays/queries")>();
  const booking = {
    id: "hold-1",
    source: "MANUAL",
    status: "BOOKED",
    phase: "UPCOMING",
    property_id: "prop-1",
    property_title: "Lakeview PG",
    unit_id: "unit-1",
    unit_name: "Single",
    room_id: "room-101",
    room_number: "101",
    bed: null,
    bed_label: "",
    check_in: "2026-12-21",
    check_out: null,
    needs_dates: false,
    guest_name: "Ravi",
    guest_phone: "+919811112222",
    note: "",
    enquiry_id: null,
    visit_id: null,
    actions: ["set_move_out", "cancel"],
    monthly: true,
  };
  return {
    ...actual,
    fetchPartnerStayBookingsPage: vi.fn(async () => ({ next: null, previous: null, results: [booking] })),
    fetchPartnerStayProperties: vi.fn(async () => []),
    partnerStayBookingAction: (...args: unknown[]) => action(...(args as [])),
  };
});

import { withI18n } from "@/i18n/test-utils";

import { StayBookingsList } from "./stay-bookings-list";

let client: QueryClient;
beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  action.mockClear();
});

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

describe("bookings list", () => {
  it("shows an open-ended monthly booking with the actions the server allows", async () => {
    render(withI18n(<StayBookingsList tab="current" />), { wrapper });
    expect(await screen.findByText("Ravi")).toBeInTheDocument();
    expect(screen.getByText(/no move-out date/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Set move-out" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Complete stay" })).not.toBeInTheDocument();
  });

  it("cancels a booking after confirming", async () => {
    render(withI18n(<StayBookingsList tab="current" />), { wrapper });
    fireEvent.click(await screen.findByRole("button", { name: "Cancel booking" }));
    const buttons = await screen.findAllByRole("button", { name: "Cancel booking" });
    fireEvent.click(buttons[buttons.length - 1]!);
    await waitFor(() => expect(action).toHaveBeenCalledWith("hold-1", "cancel", undefined));
  });
});
