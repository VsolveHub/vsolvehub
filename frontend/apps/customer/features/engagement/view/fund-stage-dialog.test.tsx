import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { StageView } from "../adapters";
import { nounsFor } from "./engagement-status";
import { FundStageDialog } from "./engagement-screen";

/**
 * Paying for a project stage. What this prevents: the "Fund this stage?" box staying on top of
 * Razorpay Checkout, with a disabled Cancel, so the Customer could not reach the payment.
 */

const mocks = vi.hoisted(() => ({
  fund: vi.fn(),
  checkout: vi.fn(),
  release: { current: () => {} },
}));

vi.mock("../queries", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../queries")>()),
  useFundStage: () => ({ mutateAsync: mocks.fund, isPending: false, error: null }),
}));
vi.mock("@vsolve/query", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@vsolve/query")>()),
  usePaymentBox: () => ({
    preview: { to_pay_paise: 511800 },
    funding: { coupon_code: "", coin_burn_amount: 0, expected_to_pay_paise: 511800 },
    ready: true,
    refresh: vi.fn(),
  }),
}));
vi.mock("@/features/payment/view/pay-box", () => ({
  PayBox: () => <p>pay box</p>,
  AmountChangedNotice: () => null,
}));
vi.mock("@/features/payment/standalone-handoff", () => ({
  completeOrOpenCheckout: (...args: unknown[]) =>
    new Promise<void>((resolve) => {
      mocks.checkout(...args);
      mocks.release.current = resolve;
    }),
}));
vi.mock("@/lib/api/browser", () => ({ getApiClient: () => ({}) }));

const stage = { stageId: "stage-1", label: "To start", amountLabel: "₹5,118" } as unknown as StageView;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.fund.mockResolvedValue({ payment_attempt_id: "attempt-1" });
});
afterEach(cleanup);

describe("fund a stage", () => {
  it("hides its own box while Razorpay Checkout is open, and shows the outcome after", async () => {
    render(
      <FundStageDialog engagementId="eng-1" stage={stage} nouns={nounsFor("managed")} onClose={vi.fn()} />,
    );
    expect(screen.getByText("Fund this stage?")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Pay ₹5,118" }));

    await waitFor(() => expect(mocks.checkout).toHaveBeenCalledWith("attempt-1", expect.anything()));
    // The native <dialog> keeps its text in the page when closed; what matters is that it is shut.
    const box = screen.getByText("Fund this stage?").closest("dialog");
    expect(box).not.toHaveAttribute("open");

    mocks.release.current();
    await waitFor(() => expect(screen.getByText(/with the payment provider/)).toBeInTheDocument());
    expect(box).toHaveAttribute("open");
  });
});
