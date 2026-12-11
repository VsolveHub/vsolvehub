import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import type { PrivacyRequestRow } from "../queries";
import { PrivacyRequestsWorkspace } from "./privacy-requests-workspace";

const state = vi.hoisted(() => ({ rows: [] as PrivacyRequestRow[], mutate: vi.fn() }));

vi.mock("../queries", () => ({
  usePrivacyRequestQueue: () => ({ data: state.rows, isPending: false, isError: false }),
  usePrivacyRequestCommand: () => ({ mutate: state.mutate, isPending: false, error: null }),
}));

function deletion(overrides: Partial<PrivacyRequestRow> = {}): PrivacyRequestRow {
  return {
    id: "request-1",
    kind: "ERASURE",
    scope: "PARTNER",
    status: "RECEIVED",
    requested_at: "2026-12-10T00:00:00Z",
    scheduled_for: "2027-01-09T00:00:00Z",
    completed_at: null,
    cancelled_at: null,
    notes: "",
    handled_by_name: null,
    held_by_operations: false,
    holds: [],
    person: {
      user_id: "person-1",
      name: "Test partner",
      phone_number: "+919000000000",
      roles: ["customer", "partner"],
      partner_id: "partner-1",
      accounts: ["CUSTOMER", "PARTNER"],
    },
    ...overrides,
  };
}

beforeEach(() => { state.rows = []; state.mutate.mockReset(); });

it("explains an Operations hold and blocks erasure even without financial or booking holds", () => {
  state.rows = [deletion({ status: "IN_REVIEW", held_by_operations: true })];
  render(<PrivacyRequestsWorkspace />);

  expect(screen.getByText("Operations has put this deletion on hold. Release it before the account can be erased.")).toBeInTheDocument();
  expect(screen.queryByText(/Nothing stands in the way/)).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Erase now" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Release" })).toBeEnabled();
});

it("shows the server's outstanding work and blocks erasure", () => {
  state.rows = [deletion({ holds: [{ kind: "open_work", detail: "Finish the open booking first." }] })];
  render(<PrivacyRequestsWorkspace />);

  expect(screen.getByText("Finish the open booking first.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Erase now" })).toBeDisabled();
  expect(state.mutate).not.toHaveBeenCalled();
});

it("explains that Partner erasure keeps the Customer account and requires confirmation", () => {
  state.rows = [deletion()];
  render(<PrivacyRequestsWorkspace />);

  expect(screen.getByText("Partner account deletion")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Erase now" }));
  const dialog = screen.getByRole("dialog", { name: "Erase this account now?" });
  expect(within(dialog).getByText(/Their Customer account, name and number stay/)).toBeInTheDocument();
  expect(state.mutate).not.toHaveBeenCalled();
  fireEvent.click(within(dialog).getByRole("button", { name: "Erase now" }));
  expect(state.mutate).toHaveBeenCalledWith({ id: "request-1" }, expect.objectContaining({ onSuccess: expect.any(Function), onError: expect.any(Function) }));
});
