import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mutate = vi.fn();
let live: { data: unknown };

vi.mock("../cancellation-queries", () => ({
  useLiveCancellation: () => live,
  useDecideCancellation: () => ({
    mutate,
    reset: vi.fn(),
    isPending: false,
    isError: false,
    error: null,
  }),
}));

import { withI18n } from "@/i18n/test-utils";

import { CancellationRequestCard } from "./cancellation-request-card";

const waiting = { id: "c1", status: "AWAITING_CONFIRMATION", actor_role: "CUSTOMER" };

function show() {
  return render(withI18n(<CancellationRequestCard requirementId="r1" />));
}

beforeEach(() => {
  vi.clearAllMocks();
  live = { data: waiting };
});

describe("CancellationRequestCard", () => {
  it("shows nothing when nobody has asked to cancel", () => {
    live = { data: null };
    show();
    expect(screen.queryByText("The customer wants to cancel this job")).not.toBeInTheDocument();
  });

  it("agrees only after the confirmation", () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "Agree to cancel" }));
    expect(mutate).not.toHaveBeenCalled();

    const buttons = screen.getAllByRole("button", { name: "Agree to cancel" });
    fireEvent.click(buttons[buttons.length - 1]!);
    expect(mutate.mock.calls[0]![0]).toEqual({ cancellationId: "c1", confirm: true });
  });

  it("sends a disagreement as confirm false", () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "I do not agree" }));
    const buttons = screen.getAllByRole("button", { name: "I do not agree" });
    fireEvent.click(buttons[buttons.length - 1]!);
    expect(mutate.mock.calls[0]![0]).toEqual({ cancellationId: "c1", confirm: false });
  });
});
