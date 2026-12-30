import { render } from "@testing-library/react-native";
import type { Schemas } from "@vsolve/api-client";

import { toVisitTrackerView } from "../adapters";
import { VisitTracker } from "./visit-tracker";
import { paymentSummary } from "@/features/bookings/fixtures";

/**
 * A professional holds the accepted visit time while the Customer pays, for a limited time. The
 * pay rail counts the hold down ("held for you for 28:41", never "held until you do") and, once it
 * has ended, takes the pay button away and says any payment comes back.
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

function share(position: number): Schemas["VisitPlanShare"] {
  return {
    id: `share-${position + 1}`,
    position,
    status: position === 0 ? "COMMITTED" : "OPEN",
    matching_status: position === 0 ? "HELD" : "SEARCHING",
    requested_start: "2026-12-04T04:30:00Z",
    duration_minutes: 60,
    amount_paise: 9900,
    vendor_payout_paise: 8000,
    platform_share_paise: 1900,
    settlement_reason_code: "",
    committed_at: null,
    earned_at: null,
    refunded_at: null,
  };
}

function state(holdExpiresAt: string): Schemas["VisitPlanState"] {
  return {
    payment_summary: paymentSummary(),
    plan: {
      id: "plan-1",
      status: "CHOSEN",
      plan_size: 1,
      price_paise: 9900,
      credit_paise: 0,
      chargeable_paise: 9900,
      payment_attempt_id: null,
      shares: [share(0)],
      receipt_series: "",
      receipt_sequence: null,
      fill_due_at: null,
      chosen_at: "2026-11-29T10:00:00.000Z",
      charged_at: null,
      settled_at: null,
    },
    available_tiers: [],
    visits: [
      {
        id: "visit-1",
        status: "REQUESTED",
        is_plan_visit: true,
        timezone: "Asia/Kolkata",
        vendor: null,
        fee_paise: 9900,
        adjusts_against_final_price: true,
        scheduled_for: "2026-12-04T04:30:00.000Z",
        duration_minutes: 60,
        arrival_confirmed_at: null,
        arrival_method: "START_OTP",
        completed_at: null,
        estimate_due_at: null,
        cancellation_reason_code: "",
        arrival_code_length: 4,
      },
    ],
    checkout_available: true,
    hold_expires_at: holdExpiresAt,
    can_read_full_estimates: false,
    server_now: "2026-11-29T10:05:00.000Z",
  };
}

function renderTracker(holdExpiresAt: string) {
  const read = state(holdExpiresAt);
  return render(
    <VisitTracker
      requirementId="req-1"
      phase="chosen"
      tracker={toVisitTrackerView(read)}
      isLoading={false}
      readError={null}
      onRetryRead={jest.fn()}
      onStartCheckout={jest.fn()}
      checkoutAvailable
      holdExpiresAt={read.hold_expires_at}
      checkoutPriceLabel="₹99"
      isStartingCheckout={false}
      checkoutError={null}
      canResumePayment={false}
      onResumePayment={jest.fn()}
      estimatesHref="/requests/req-1/quotes"
      visitHref={(visitId) => `/requests/req-1/visits/${visitId}`}
    />,
  );
}

test("a live hold is counted down beside the pay button", async () => {
  const screen = await renderTracker("2099-01-01T00:00:00.000Z");

  expect(screen.getByText("Pay ₹99 and lock the visits")).toBeTruthy();
  expect(screen.getByText(/is held for you for /)).toBeTruthy();
  expect(screen.queryByText(/held until you do/)).toBeNull();
});

test("an ended hold takes the pay button away and says any payment comes back", async () => {
  const screen = await renderTracker("2020-01-01T00:00:00.000Z");

  expect(screen.queryByText("Pay ₹99 and lock the visits")).toBeNull();
  expect(
    screen.getByText("The professional’s hold on this time ended. If any payment was taken, it will be returned. We are offering your visit again."),
  ).toBeTruthy();
});
