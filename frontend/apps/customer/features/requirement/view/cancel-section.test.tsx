import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mutate = vi.fn();
const notify = vi.fn();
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

vi.mock("@vsolve/ui", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@vsolve/ui")>()),
  useToast: () => ({ notify }),
}));

import { CancelSection } from "./cancel-section";

beforeEach(() => {
  vi.clearAllMocks();
  live = { data: null, isPending: false };
});

describe("CancelSection", () => {
  it("says what happened to the money when it was cancelled at once", () => {
    mutate.mockImplementation((_input, options) =>
      options.onSuccess({
        status: "EXECUTED",
        remedy: { products: { visit_plan: { earned_paise: 49_900, refundable_paise: 0 } } },
      }),
    );
    render(<CancelSection requirementId="r1" subject="request" />);

    fireEvent.click(screen.getByRole("button", { name: "Cancel request" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, cancel request" }));

    expect(notify).toHaveBeenCalledWith(
      "Cancelled. The ₹499 visit fee is not refunded because the visit was done.",
      "success",
    );
  });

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
