// Ported from frontend/apps/customer/features/bookings/view/paid-celebration.test.tsx
import AsyncStorage from "@react-native-async-storage/async-storage";
import { sessionRemove } from "@vsolve/mobile-core/storage";
import { act, render } from "@testing-library/react-native";
import { AccessibilityInfo } from "react-native";

import { group, money, paidSummary, unit } from "../fixtures";
import { markPayStarted, readPaidCelebrated, readPayStarted } from "../model/celebrations";
import { PaidCelebration } from "./paid-celebration";

jest.mock("lottie-react-native", () => () => null);

const mockWhatsApp = { current: { isPending: false, isError: false, data: null as boolean | null } };
const mockSave = { mutate: jest.fn(), isPending: false, isError: false, isSuccess: false, error: null };

jest.mock("@vsolve/mobile-core", () => ({
  useWhatsAppUpdates: () => mockWhatsApp.current,
  useSetWhatsAppUpdates: () => mockSave,
}));

const ROHITH = { display_name: "Rohith", headline: "", experience_band: "", experience_years: 1 };

function paidGroup(units = [unit({ status: "BOOKED", booking_status: "CONFIRMED", booking_id: "b-1", professional: ROHITH })], summary = paidSummary()) {
  return group({ id: "g-1", status: "BOOKED", order_id: "order-1", units, pending_payment: null, payment_summary: summary });
}

let reduceMotion = false;

beforeEach(() => {
  reduceMotion = false;
  mockWhatsApp.current = { isPending: false, isError: false, data: null };
  mockSave.mutate.mockReset();
  jest.spyOn(AccessibilityInfo, "isReduceMotionEnabled").mockImplementation(async () => reduceMotion);
  jest.spyOn(AccessibilityInfo, "announceForAccessibility").mockImplementation(() => undefined);
});

afterEach(async () => {
  sessionRemove("vsolve.pay-started.g-1");
  await AsyncStorage.clear();
  jest.restoreAllMocks();
});

test("says the booking is confirmed with what was paid, the visit and the professional, once", async () => {
  markPayStarted("g-1");
  const screen = await render(<PaidCelebration group={paidGroup()} />);

  expect(await screen.findByText("Booking confirmed")).toBeTruthy();
  expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith("Booking confirmed");
  // A ₹358.93 bill with a ₹100 coupon: what was paid, never the bill.
  expect(screen.getByText("Paid ₹258.93")).toBeTruthy();
  expect(screen.getByText("Coupon applied · You saved ₹100")).toBeTruthy();
  expect(screen.queryByText(/358\.93/)).toBeNull();
  expect(screen.getByText("Fan installation")).toBeTruthy();
  expect(screen.getByText(/4 Aug · .* – /)).toBeTruthy();
  expect(screen.getByText("With Rohith")).toBeTruthy();
  expect(screen.getByText("Your start code shows here when Rohith arrives.")).toBeTruthy();
  expect(screen.getByRole("button", { name: "View my booking" })).toBeTruthy();
  // Remembered as shown, and the session flag it answered is gone.
  expect(await readPaidCelebrated("g-1")).toBe(true);
  expect(readPayStarted("g-1")).toBe(false);
});

test("names the visit count and first date for several visits, and no single name", async () => {
  markPayStarted("g-1");
  const units = [
    unit({ id: "u-1", status: "BOOKED", booking_status: "CONFIRMED", booking_id: "b-1", professional: ROHITH, total: money(10000) }),
    unit({ id: "u-2", status: "BOOKED", booking_status: "CONFIRMED", booking_id: "b-2", starts_at: "2026-08-06T10:00:00Z", total: money(5000) }),
  ];
  const screen = await render(<PaidCelebration group={paidGroup(units)} />);

  expect(await screen.findByText("2 visits booked")).toBeTruthy();
  // The server's figure for the whole booking, not a sum of the visits on this screen (₹150).
  expect(screen.getByText("Paid ₹258.93")).toBeTruthy();
  expect(screen.getByText(/First visit .*4 Aug/)).toBeTruthy();
  expect(screen.queryByText(/Rohith/)).toBeNull();
  expect(screen.getByText("Your start code shows here when your professional arrives.")).toBeTruthy();
});

test("says no payment was required when the coupon covered the bill", async () => {
  markPayStarted("g-1");
  const covered = paidSummary({ coupon_discount_paise: 35_893, online_paise: 0, customer_paid_paise: 0 });
  const screen = await render(<PaidCelebration group={paidGroup(undefined, covered)} />);

  expect(await screen.findByText("No payment required")).toBeTruthy();
  expect(screen.getByText("Coupon applied · You saved ₹358.93")).toBeTruthy();
  expect(screen.queryByText(/^Paid/)).toBeNull();
});

test("shows a still tick when reduce motion is on", async () => {
  markPayStarted("g-1");
  reduceMotion = true;
  const screen = await render(<PaidCelebration group={paidGroup()} />);

  expect(await screen.findByTestId("paid-tick-static", { includeHiddenElements: true })).toBeTruthy();
});

test("still opens when the booking turns confirmed while the 'shown' flag is being read", async () => {
  markPayStarted("g-1");
  let finishRead: (value: string | null) => void = () => undefined;
  jest.spyOn(AsyncStorage, "getItem").mockImplementationOnce(
    () =>
      new Promise<string | null>((resolve) => {
        finishRead = resolve;
      }),
  );
  const paying = group({ id: "g-1", status: "PAYMENT_PENDING", recovery_action: "PAYMENT_REQUIRED" });
  const screen = await render(<PaidCelebration group={paying} />);

  // Back from the payment page: the group re-read lands before the storage read does.
  await screen.rerender(<PaidCelebration group={paidGroup()} />);
  await act(async () => {
    finishRead(null);
  });

  expect(await screen.findByText("Booking confirmed")).toBeTruthy();
});

test("stays hidden for a booking this app did not just pay for", async () => {
  const screen = await render(<PaidCelebration group={paidGroup()} />);

  expect(screen.queryByText("Booking confirmed")).toBeNull();
});

test("offers WhatsApp updates only to a customer who has not turned them on", async () => {
  markPayStarted("g-1");
  mockWhatsApp.current = { isPending: false, isError: false, data: false };
  const first = await render(<PaidCelebration group={paidGroup()} />);
  expect(await first.findByRole("switch")).toBeTruthy();
  first.unmount();

  await AsyncStorage.clear();
  markPayStarted("g-1");
  mockWhatsApp.current = { isPending: false, isError: false, data: true };
  const second = await render(<PaidCelebration group={paidGroup()} />);
  await second.findByText("Booking confirmed");
  expect(second.queryByRole("switch")).toBeNull();
});
