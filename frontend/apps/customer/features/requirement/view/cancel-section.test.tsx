import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mutate = vi.fn();
let live: { data: unknown; isPending: boolean };

vi.mock("../cancellation-queries", () => ({
  useLiveCancellation: () => live,
  useCancelRequirement: () => ({
    mutate,
    reset: vi.fn(),
    isPending: false,
    isError: false,
    error: null,
  }),
}));

import { CancelSection } from "./cancel-section";

beforeEach(() => {
  vi.clearAllMocks();
  live = { data: null, isPending: false };
});

describe("CancelSection", () => {
  it("cancels only after the confirmation", () => {
    render(<CancelSection requirementId="r1" subject="request" />);

    fireEvent.click(screen.getByRole("button", { name: "Cancel request" }));
    expect(mutate).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Yes, cancel request" }));
    expect(mutate).toHaveBeenCalledTimes(1);
  });

  it("shows where a sent cancellation stands, with no second button", () => {
    live = {
      data: { status: "AWAITING_CONFIRMATION", actor_role: "CUSTOMER" },
      isPending: false,
    };
    render(<CancelSection requirementId="r1" subject="project" />);

    expect(screen.getByRole("status")).toHaveTextContent("asked your professional to agree");
    expect(screen.queryByRole("button", { name: "Cancel project" })).not.toBeInTheDocument();
  });
});
