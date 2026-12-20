import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { CouponCreate } from "./coupon-create";

const calls = vi.hoisted(() => ({
  create: vi.fn(),
  activate: vi.fn(),
}));

vi.mock("@/features/finance/view/step-up-gate", () => ({
  StepUpGate: () => <p>step-up</p>,
}));

vi.mock("../queries", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../queries")>()),
  useCouponBookingTypes: () => ({
    isLoading: false,
    error: null,
    refetch: vi.fn(),
    data: [
      {
        booking_type: "FIXED_PRICE",
        label: "Fixed price",
        live: true,
        payment_kinds: [{ kind: "BOOKING", label: "Booking" }],
        categories: [{ id: "cat-1", name: "Cleaning" }],
        we_earn: ["20% commission"],
      },
      {
        booking_type: "STAYS",
        label: "Stays",
        live: false,
        payment_kinds: [],
        categories: [],
        we_earn: [],
      },
    ],
  }),
  useCreateCoupon: () => ({
    mutateAsync: calls.create,
    isPending: false,
    error: null,
    reset: vi.fn(),
  }),
  useUpdateCoupon: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
    error: null,
    reset: vi.fn(),
  }),
  useActivateCoupon: () => ({
    mutateAsync: calls.activate,
    isPending: false,
    error: null,
    reset: vi.fn(),
  }),
}));

const next = () => fireEvent.click(screen.getByRole("button", { name: "Next" }));
const type = (label: RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

function fillToReview() {
  type(/^Code/, "flat50");
  type(/^Title/, "Flat 50");
  type(/^Customer line/, "50 off");
  next();
  fireEvent.click(screen.getByRole("checkbox", { name: /Fixed price/ }));
  next();
  next();
  type(/^Amount off/, "50");
  next();
  type(/^Starts/, "2099-01-01T10:00");
  type(/^Ends/, "2099-01-31T10:00");
  next();
}

describe("CouponCreate", () => {
  const onClose = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    calls.create.mockResolvedValue({ id: "c-1" });
    calls.activate.mockResolvedValue({ id: "c-1" });
    render(<CouponCreate onClose={onClose} />);
  });

  it("does not leave a step that is not filled in", () => {
    next();

    expect(screen.getByRole("alert")).toHaveTextContent("4 to 20 letters or digits");
    expect(screen.getByText("Step 1 of 6")).toBeInTheDocument();
  });

  it("shows Stays greyed out", () => {
    type(/^Code/, "flat50");
    type(/^Title/, "Flat 50");
    type(/^Customer line/, "50 off");
    next();

    expect(screen.getByRole("checkbox", { name: /Stays/ })).toBeDisabled();
  });

  it("shows what we earn and the OTP on the review step", () => {
    fillToReview();

    expect(screen.getByText("We earn: 20% commission")).toBeInTheDocument();
    expect(screen.getByText("step-up")).toBeInTheDocument();
  });

  it("saves a draft without activating it", async () => {
    fillToReview();
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(calls.create).toHaveBeenCalledTimes(1);
    expect(calls.activate).not.toHaveBeenCalled();
  });

  it("does not create the coupon twice when activating fails and is tried again", async () => {
    calls.activate.mockRejectedValueOnce(new Error("offline"));
    fillToReview();

    fireEvent.click(screen.getByRole("button", { name: "Activate" }));
    await screen.findByRole("button", { name: "Back to coupons" });
    fireEvent.click(screen.getByRole("button", { name: "Activate" }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(calls.create).toHaveBeenCalledTimes(1);
    expect(calls.activate).toHaveBeenCalledTimes(2);
  });
});
