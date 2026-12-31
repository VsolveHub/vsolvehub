import { fireEvent, render, screen } from "@testing-library/react-native";
import type { ReactNode } from "react";

import { PayScreen } from "./pay";

const mockStart = jest.fn();
const mockOpen = jest.fn();
const mockRefetch = jest.fn();
const mockBooking = {
  id: "b1", status: "TO_PAY", ride_id: "r1", paid_paise: 0, platform_fee_paise: 2_000, passengers: [],
  driver: { name: "Arjun", photo_url: null, trips: 8, rating: 4.9 }, start: { id: "s0" }, end: { id: "s1" }, policy: {},
  pay_by: "2099-01-01T00:00:00Z", server_now: "2027-01-14T01:00:00Z",
};

jest.mock("expo-router", () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn() }) }));
jest.mock("@vsolve/mobile-core", () => ({ getApiClient: () => ({}) }));
jest.mock("@vsolve/mobile-ui", () => ({
  ...jest.requireActual("@vsolve/mobile-ui"),
  useToast: () => ({ notify: jest.fn() }),
}));
jest.mock("@vsolve/query/native", () => ({
  ...jest.requireActual("@vsolve/query/native"),
  usePaymentOffers: () => ({ data: [] }),
  usePaymentBox: () => ({
    preview: { to_pay_paise: 62_000, coupon: null, coins: { allowed: false, discount_paise: 0 }, wallet: { allowed: false, applied_paise: 0 } },
    funding: {}, locked: true, error: null, refresh: jest.fn(), refetch: jest.fn(),
  }),
}));
jest.mock("@/features/payment/view/pay-box", () => ({ CouponSheet: () => null }));
jest.mock("@/features/self-drive/open-payment", () => ({ useOpenPayment: () => mockOpen }));
jest.mock("./api", () => ({
  startPayment: (...args: unknown[]) => mockStart(...args),
  useSharedBooking: () => ({ isRefetching: false }),
}));
jest.mock("./booking-parts", () => ({
  BookingSummary: () => null,
  PolicyCard: () => null,
  priceRows: () => [],
  WithBooking: ({ children }: { children: (data: unknown, stale: boolean, refetch: () => void) => ReactNode }) =>
    children(mockBooking, false, mockRefetch),
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockStart.mockResolvedValue({ id: "p1", status: "CREATED" });
});

async function pay() {
  await render(<PayScreen id="b1" />);
  await fireEvent.press(screen.getByRole("button", { name: "Pay ₹620" }));
}

it("says the payment was not finished when its window was closed, and offers it again", async () => {
  mockOpen.mockResolvedValue("closed");
  await pay();
  expect(await screen.findByText("Payment not finished")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
});

it("never says a payment failed while it is not known", async () => {
  mockOpen.mockResolvedValue(null);
  await pay();
  expect(await screen.findByText("Still checking your payment")).toBeTruthy();
  await fireEvent.press(screen.getByRole("button", { name: "Check status" }));
  expect(mockRefetch).toHaveBeenCalled();
  await fireEvent.press(screen.getByText("Back to payment"));
  expect(await screen.findByRole("button", { name: "Pay ₹620" })).toBeTruthy();
});

it("opens no window when savings cover it all", async () => {
  mockStart.mockResolvedValue({ id: "p1", status: "CAPTURED" });
  await pay();
  expect(await screen.findByText("Confirming payment")).toBeTruthy();
  expect(mockOpen).not.toHaveBeenCalled();
});
