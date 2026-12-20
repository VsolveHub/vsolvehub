import { fireEvent, render } from "@testing-library/react-native";

import type { BookingView, RateTermsView } from "../adapters";
import { OfferHeldScreen, type OfferHeldScreenProps } from "./offer-held-screen";

/**
 * "Crew found — pay to confirm", the third whole-screen crew moment. Pay is offered only while
 * the hold is live; once it has ended the screen says so instead of drawing the held offer, and
 * while a charge is in flight it offers only to continue that charge.
 */

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const BOOKING: BookingView = {
  headcount: 8,
  days: 2,
  dayRateLabel: "₹900",
  totalLabel: "₹14,400",
  leadReceiptLabel: "₹13,600",
  leadDayReceiptLabel: "₹6,800",
  bookingFeeLabel: "₹800",
  standardDayHours: 8,
  overtimeHourlyLabel: "₹120",
  inclusions: [],
  addOns: [],
  wave: 1,
  holdExpiresAt: "2099-01-01T00:00:00.000Z",
  fallbackReasonCode: "",
  fellBackAt: null,
  confirmedAt: null,
};

const TERMS: RateTermsView = {
  headcount: 8,
  days: 2,
  dayRateLabel: "₹900",
  totalLabel: "₹14,400",
  leadReceiptLabel: "₹13,600",
  leadDayReceiptLabel: "₹6,800",
  bookingFeeLabel: "₹800",
  standardDayHours: 8,
  overtimeHourlyLabel: null,
  inclusions: [],
  addOns: [],
};

function props(overrides: Partial<OfferHeldScreenProps> = {}): OfferHeldScreenProps {
  return {
    title: "Event staff by the day",
    booking: BOOKING,
    crewName: null,
    crewLine: "8 people · 2 days",
    terms: TERMS,
    moment: "payable",
    canResumePendingFee: false,
    isPaymentPending: false,
    onPay: jest.fn(),
    onResumePending: jest.fn(),
    onBack: jest.fn(),
    payBox: null,
    payText: "Pay ₹800 & confirm",
    payDisabled: false,
    ...overrides,
  };
}

test("a live hold shows the offer and docks one Pay button", async () => {
  const onPay = jest.fn();
  const screen = await render(<OfferHeldScreen {...props({ onPay })} />);

  expect(screen.getByText("Crew found")).toBeTruthy();
  expect(screen.getByText("A supervisor accepted")).toBeTruthy();
  // The price in three lines: the whole booking, what is paid now, the crew each day.
  expect(screen.getByText("₹14,400")).toBeTruthy();
  expect(screen.getByText("Booking fee")).toBeTruthy();
  expect(screen.getByText("₹800")).toBeTruthy();
  expect(screen.getByText("To the crew, each day")).toBeTruthy();
  expect(screen.getByText("₹6,800")).toBeTruthy();
  expect(screen.getByText("Not now — hold lapses, ₹0 charged")).toBeTruthy();

  await fireEvent.press(screen.getByText("Pay ₹800 & confirm"));
  expect(onPay).toHaveBeenCalledTimes(1);
});

test("an ended hold says so, with no offer card and nothing to pay", async () => {
  const screen = await render(<OfferHeldScreen {...props({ moment: "ended" })} />);

  expect(screen.getByText("The hold ended")).toBeTruthy();
  expect(screen.getByText("Nobody is holding this job any more")).toBeTruthy();
  expect(screen.queryByText("A supervisor accepted")).toBeNull();
  expect(screen.queryByText(/& confirm/)).toBeNull();
});

test("a charge in flight offers only to continue it", async () => {
  const onResumePending = jest.fn();
  const screen = await render(
    <OfferHeldScreen {...props({ moment: "confirming", canResumePendingFee: true, onResumePending })} />,
  );

  expect(screen.getByText("Confirming your payment… don’t pay again.")).toBeTruthy();
  expect(screen.queryByText(/& confirm/)).toBeNull();
  await fireEvent.press(screen.getByText("Continue payment"));
  expect(onResumePending).toHaveBeenCalledTimes(1);
});

test("Pay waits until the server has priced the fee", async () => {
  const onPay = jest.fn();
  const screen = await render(<OfferHeldScreen {...props({ onPay, payDisabled: true })} />);

  await fireEvent.press(screen.getByText("Pay ₹800 & confirm"));
  expect(onPay).not.toHaveBeenCalled();
});
