import { fireEvent, render } from "@testing-library/react-native";

import { CheckoutScreen } from "./checkout-screen";

const mockReplace = jest.fn();
let mockGroups: { key: string; label: string; estimated_duration_minutes: number; cart_item_ids: string[] }[] = [];
let mockCartError: unknown = null;

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn(), replace: mockReplace }),
  useLocalSearchParams: () => ({}),
}));

beforeEach(() => {
  mockReplace.mockClear();
  mockGroups = [];
  mockCartError = null;
});

jest.mock("react-native-safe-area-context", () => ({
  ...jest.requireActual("react-native-safe-area-context"),
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const mockSaveWhatsApp = jest.fn((_input: unknown, options?: { onSuccess?: () => void }) => options?.onSuccess?.());

jest.mock("@vsolve/mobile-core", () => ({
  getApiClient: () => ({}),
  useAuthStore: (selector: (state: { status: string }) => unknown) => selector({ status: "signedIn" }),
  useWhatsAppUpdates: () => ({ data: null, isPending: false }),
  useSetWhatsAppUpdates: () => ({ mutate: mockSaveWhatsApp, isPending: false, isError: false, error: null }),
  useMobileOtpFlow: () => ({
    step: "phone",
    phone: "",
    otp: "",
    isPending: false,
    error: null,
    setPhone: jest.fn(),
    setOtp: jest.fn(),
    requestOtp: jest.fn(),
    verifyOtp: jest.fn(),
    reset: jest.fn(),
  }),
}));

jest.mock("@vsolve/query/native", () => ({
  ...jest.requireActual("@vsolve/query/native"),
  usePaymentBox: () => ({
    preview: { coupon: null, coupon_error: null, to_pay_paise: 150000 },
    ready: true,
    error: null,
    applyCoupon: jest.fn(),
    removeCoupon: jest.fn(),
    refetch: jest.fn(),
  }),
  usePaymentOffers: () => ({ data: [], isPending: false, isError: false, refetch: jest.fn() }),
}));

jest.mock("@/features/addresses/queries", () => ({
  useAddresses: () => ({ data: [{ id: "addr-1", label: "Home", line1: "12 Lake Road", locality: "Huzurnagar" }] }),
  useCreateAddress: () => ({ mutate: jest.fn(), isPending: false }),
  useUpdateAddress: () => ({ mutate: jest.fn(), isPending: false }),
  useReverseGeocode: () => ({ mutate: jest.fn(), isPending: false }),
}));

jest.mock("@/features/account/queries", () => ({
  useCustomerProfile: () => ({ data: { full_name: "John Doe", phone_number: "+919999999999" } }),
}));

jest.mock("@/features/catalog/client-queries", () => ({
  useServiceDetail: () => ({
    isPending: false,
    data: null,
  }),
}));

// The terms named beside Confirm come from the API; none here, so the notice stays hidden.
jest.mock("@/features/legal/booking-terms", () => ({
  useBookingTerms: () => ({ data: [] }),
}));

jest.mock("@/features/legal/acceptance", () => ({
  recordLegalAcceptance: jest.fn(),
}));

jest.mock("@/features/booking/queries", () => ({
  useServiceability: () => ({ isPending: false, data: { is_serviceable: true } }),
}));

jest.mock("@/features/checkout/queries", () => ({
  useCart: () =>
    mockCartError
      ? { data: undefined, isError: true, error: mockCartError }
      : {
          data: {
            version: 1,
            items: [{ id: "line-1", service_name: "Painting", quantity: 1 }],
            estimate: { total: { amount_paise: 150000 } },
          },
        },
  useSchedulingGroups: () => ({ data: mockGroups, isPending: false }),
  useCreatePlanSet: () => ({ mutate: jest.fn(), isPending: false, error: null, data: null }),
  useCreatePlanQuote: () => ({ mutate: jest.fn(), isPending: false, error: null }),
  useCreateCheckout: () => ({ mutate: jest.fn(), isPending: false, error: null }),
  usePlanSet: () => ({ data: null, isPending: false }),
  usePlanQuote: () => ({
    data: {
      id: "quote-1",
      status: "ACTIVE",
      total: { amount_paise: 150000 },
      units: [
        {
          id: "u-1",
          total: { amount_paise: 150000 },
          starts_at: "2026-10-15T10:00:00Z",
          arrival_window_minutes: 60,
          lines: [
            { id: "l-1", kind: "SERVICE", label: "Painting", quantity: 1, amount: { amount_paise: 150000 } },
            {
              id: "l-2",
              kind: "MINIMUM_VISIT_ADJUSTMENT",
              label: "Minimum visit charge top-up",
              quantity: 1,
              amount: { amount_paise: 0 },
            },
          ],
        },
      ],
    },
    isPending: false,
  }),
  useCandidateStarts: () => ({ data: null, isPending: false }),
}));

test("checkout shows the cart total", async () => {
  const view = await render(<CheckoutScreen />);
  expect(view.getByText("Painting")).toBeTruthy();
  expect(view.getByText("Total bill")).toBeTruthy();
  expect(view.getByText(/Home/)).toBeTruthy();
});

test("the address preview reveals the full address on demand", async () => {
  const view = await render(<CheckoutScreen />);

  await fireEvent.press(view.getByText("Show more"));

  expect(view.getByText(/12 Lake Road, Huzurnagar/)).toBeTruthy();
  expect(view.getByText("Show less")).toBeTruthy();
});

test("a priced checkout has one confirm button, the amount beside it, and no ₹0 charge lines", async () => {
  const view = await render(<CheckoutScreen />);

  expect(view.getAllByText("Confirm booking")).toHaveLength(1);
  expect(view.getByText("Amount to pay")).toBeTruthy();
  // The Painting line, the summary's total, and the bottom bar.
  expect(view.getAllByText("₹1,500")).toHaveLength(3);
  expect(view.getByText("You will pay after we have assigned your professionals.")).toBeTruthy();
  expect(view.queryByText("Pay on completion")).toBeNull();
  expect(view.queryByText("Minimum visit charge top-up")).toBeNull();
});

test("the slot picker opens by itself once the server has published the visits", async () => {
  mockGroups = [{ key: "group-1", label: "Painting visit", estimated_duration_minutes: 120, cart_item_ids: ["line-1"] }];
  const view = await render(<CheckoutScreen />);

  // One visit opens straight on its times, as on the web; several visits open on the list.
  expect(view.getByText("Select time for Painting visit")).toBeTruthy();
  expect(view.queryByText("Select service slots")).toBeNull();
});

test("no slot picker and no guessed visits until the server has answered", async () => {
  mockGroups = [];
  const view = await render(<CheckoutScreen />);

  expect(view.queryByText("Select service slots")).toBeNull();
  expect(view.queryByText(/^Select time for/)).toBeNull();
});

test("a cart that needs a merge decision after logging in is resolved on the cart screen", async () => {
  mockCartError = {
    code: "cart_merge_conflict",
    details: { customer_cart_version: 4, session_cart_version: 2, conflicts: [] },
  };
  await render(<CheckoutScreen />);

  expect(mockReplace).toHaveBeenCalledWith("/cart");
});

test("confirming waits for the customer to OK where booking updates go", async () => {
  mockSaveWhatsApp.mockClear();
  const view = await render(<CheckoutScreen />);

  expect(view.getByText("Booking updates")).toBeTruthy();
  expect(view.getByText("Press Confirm under Booking updates first.")).toBeTruthy();
  expect(view.getByLabelText("Confirm booking").props.accessibilityState?.disabled).toBe(true);

  await fireEvent.press(view.getByText("Confirm"));

  // On by default for someone who never chose, saved as a choice made at checkout.
  expect(mockSaveWhatsApp).toHaveBeenCalledWith(
    { enabled: true, source: "checkout" },
    expect.objectContaining({ onSuccess: expect.any(Function) }),
  );
  expect(view.queryByText("Press Confirm under Booking updates first.")).toBeNull();
  expect(view.getByText(/by SMS and WhatsApp/)).toBeTruthy();
});
