import { render } from "@testing-library/react-native";
import type { Schemas } from "@vsolve/api-client";

import { toVisitTrackerView } from "../adapters";
import { VisitTracker } from "./visit-tracker";
import { paymentSummary } from "@/features/bookings/fixtures";

/**
 * A cancelled request whose visit nobody ever took must not look as if matching were still going.
 *
 * The defect: the request page showed "This request was cancelled." above "Matching in progress —
 * Finding the best professionals for this job", because the tracker chose the search animation from
 * the visit slot's own state, which the server settles a sweep later, and never from the request.
 */

jest.mock("lottie-react-native", () => () => null);

jest.mock("../queries", () => ({
  useCustomerVisitSlotGrid: () => ({ data: undefined, isPending: false, error: null, refetch: jest.fn() }),
  useDropVisitSlot: () => ({ mutate: jest.fn(), isPending: false, error: null }),
  useReplaceVisitSlot: () => ({ mutate: jest.fn(), isPending: false, error: null }),
}));

jest.mock("./visit-detail-body", () => ({
  VisitDetailPrimary: () => null,
  VisitDetailAside: () => null,
}));

const SEARCHING_TITLE = "Finding the best professionals for this job";
const CLOSED_NOTE = "This request is closed, so no visits will be arranged.";

function searchingPlan(): Schemas["VisitPlanState"] {
  return {
    payment_summary: paymentSummary(),
    plan: {
      id: "plan-1",
      status: "CHOSEN",
      plan_size: 1,
      price_paise: 7900,
      credit_paise: 0,
      chargeable_paise: 7900,
      payment_attempt_id: null,
      shares: [
        {
          id: "share-1",
          position: 0,
          status: "OPEN",
          matching_status: "SEARCHING",
          requested_start: "2026-12-29T03:30:00Z",
          duration_minutes: 60,
          amount_paise: 7900,
          vendor_payout_paise: 6320,
          platform_share_paise: 1580,
          settlement_reason_code: "",
          committed_at: null,
          earned_at: null,
          refunded_at: null,
        },
      ],
      receipt_series: "",
      receipt_sequence: null,
      fill_due_at: null,
      chosen_at: "2026-12-28T15:58:00.000Z",
      charged_at: null,
      settled_at: null,
    },
    available_tiers: [],
    visits: [],
    checkout_available: false,
    hold_expires_at: null,
    can_read_full_estimates: false,
    server_now: "2026-12-28T16:01:00.000Z",
  };
}

function renderTracker(isClosed: boolean) {
  return render(
    <VisitTracker
      requirementId="req-1"
      isClosed={isClosed}
      phase="chosen"
      tracker={toVisitTrackerView(searchingPlan())}
      isLoading={false}
      readError={null}
      onRetryRead={jest.fn()}
      onStartCheckout={jest.fn()}
      checkoutAvailable={false}
      holdExpiresAt={null}
      checkoutPriceLabel="₹79"
      isStartingCheckout={false}
      checkoutError={null}
      canResumePayment={false}
      onResumePayment={jest.fn()}
      estimatesHref="/requests/req-1/quotes"
      visitHref={(visitId) => `/requests/req-1/visits/${visitId}`}
    />,
  );
}

test("a cancelled request with an unstaffed visit says it is closed, not that matching is going on", async () => {
  const screen = await renderTracker(true);

  expect(screen.queryByText(SEARCHING_TITLE)).toBeNull();
  expect(screen.queryByText("Matching in progress")).toBeNull();
  expect(screen.getByText(CLOSED_NOTE)).toBeTruthy();
});

test("an open request with the same visit still shows the search", async () => {
  const screen = await renderTracker(false);

  expect(screen.getByText(SEARCHING_TITLE)).toBeTruthy();
  expect(screen.queryByText(CLOSED_NOTE)).toBeNull();
});
