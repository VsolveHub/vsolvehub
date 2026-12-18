import { fireEvent, render, waitFor } from "@testing-library/react-native";
import { router } from "expo-router";

import { BookCrewFeeScreen } from "./book-crew-fee-screen";

/**
 * The booking-fee route never draws a held offer that is not there: with nobody holding the job
 * it hands over to the request page, and with a live hold it is the "Crew found" screen.
 */

const mockState = { current: null as unknown };
const mockMutate = jest.fn();
const mockFunding = { coupon_code: "CREW50", coin_burn_amount: 100, expected_to_pay_paise: 74_000 };

// The pay box has its own tests; here only that what it shows is what the checkout is sent.
jest.mock("./use-fee-pay-box", () => ({
  useFeePayBox: () => ({
    funding: mockFunding,
    refresh: jest.fn(),
    payBox: null,
    label: () => "Pay ₹740 & confirm",
  }),
  feeAmountChangedNotice: () => null,
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock("@vsolve/mobile-core", () => ({
  useCompleteOrOpenCheckout: () => jest.fn(),
}));

// The terms named beside Pay come from the API; none here, so the notice stays hidden.
jest.mock("./use-crew-booking-terms", () => ({
  useCrewBookingTerms: () => [],
}));

jest.mock("@/features/legal/acceptance", () => ({
  recordLegalAcceptance: jest.fn(),
}));

jest.mock("../queries", () => ({
  useRateCardState: () => ({
    isPending: false,
    isError: false,
    data: mockState.current ?? undefined,
    error: null,
    refetch: jest.fn(),
  }),
  useStartBookingFeeCheckout: () => ({ mutate: mockMutate, isPending: false, error: null }),
}));

function booking(overrides: Record<string, unknown> = {}) {
  return {
    id: "booking-1",
    status: "OFFER_HELD",
    headcount: 8,
    days: 2,
    day_rate_paise: 90_000,
    total_customer_paise: 1_440_000,
    lead_receipt_paise: 1_360_000,
    lead_day_receipt_paise: 680_000,
    booking_fee_paise: 80_000,
    standard_day_hours: 8,
    overtime_hourly_paise: 12_000,
    add_on_rates: {},
    inclusions: [],
    wave: 1,
    hold_expires_at: "2099-01-01T00:00:00.000Z",
    fallback_reason_code: "",
    fell_back_at: null,
    confirmed_at: null,
    ...overrides,
  };
}

function state(overrides: Record<string, unknown> = {}) {
  return {
    booking: booking(),
    booking_fee: null,
    cascade: null,
    checkout_available: true,
    confirmed_partner_id: null,
    confirmed_partner_name: null,
    engagement_id: null,
    server_now: "2026-11-29T08:00:00.000Z",
    ...overrides,
  };
}

let replace: jest.SpyInstance;

beforeEach(() => {
  replace = jest.spyOn(router, "replace").mockImplementation(() => {});
});

afterEach(() => replace.mockRestore());

test("with nobody holding the job it hands over to the request page", async () => {
  mockState.current = state({ booking: booking({ status: "MATCHING", hold_expires_at: null }), checkout_available: false });
  const screen = await render(<BookCrewFeeScreen requirementId="req-1" />);

  await waitFor(() => expect(replace).toHaveBeenCalledWith("/requests/req-1"));
  expect(screen.queryByText("A supervisor accepted")).toBeNull();
});

test("a live hold is the Crew found screen with the fee to pay", async () => {
  mockState.current = state();
  const screen = await render(<BookCrewFeeScreen requirementId="req-1" />);

  expect(screen.getByText("Crew found")).toBeTruthy();
  await fireEvent.press(screen.getByText("Pay ₹740 & confirm"));
  expect(mockMutate).toHaveBeenCalledWith(
    expect.objectContaining({ requirementId: "req-1", bookingId: "booking-1", funding: mockFunding }),
    expect.anything(),
  );
  expect(replace).not.toHaveBeenCalled();
});

test("a hold whose clock has run out says it ended, with nothing to pay", async () => {
  mockState.current = state({ booking: booking({ hold_expires_at: "2020-01-01T00:00:00.000Z" }) });
  const screen = await render(<BookCrewFeeScreen requirementId="req-1" />);

  expect(screen.getByText("The hold ended")).toBeTruthy();
  expect(screen.queryByText(/& confirm/)).toBeNull();
});
