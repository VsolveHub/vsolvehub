import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";

import type { RentalAsset } from "../model";
import { RentalBookPanel } from "./rental-book-panel";

const mockBook = jest.fn();
const mockCheckout = jest.fn();
const mockRefresh = jest.fn();
const mockReference = jest.fn();
const mockFunding = { coupon_code: "SAVE10", coin_burn_amount: 2000, expected_to_pay_paise: 280000 };
let mockBox: { preview: { to_pay_paise: number } | null; funding: typeof mockFunding | null };

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn() }),
}));

jest.mock("../queries", () => ({
  bookRental: (...args: unknown[]) => mockBook(...args),
  fetchMyRentals: () => Promise.resolve([]),
  fetchRentalEstimate: () =>
    Promise.resolve({
      lines: [
        { code: "rent", label: "Rent", amount_paise: 100000 },
        { code: "platform_fee", label: "Platform fee", amount_paise: 10050 },
        { code: "deposit", label: "Refundable deposit", amount_paise: 200000 },
      ],
      total_paise: 310050,
    }),
}));

jest.mock("@vsolve/mobile-core", () => ({
  getApiClient: () => ({}),
  useAuthStore: (selector: (state: { status: string }) => unknown) =>
    selector({ status: "signedIn" }),
  useCompleteOrOpenCheckout: () => mockCheckout,
}));

jest.mock("@/features/account/queries", () => ({
  useCustomerProfile: () => ({ data: undefined }),
}));
jest.mock("@/features/addresses/queries", () => ({
  useAddresses: () => ({ data: [] }),
  preferredAddressId: () => null,
}));
jest.mock("@/features/session/customer-login-sheet", () => ({
  CustomerLoginSheet: () => null,
}));

jest.mock("@vsolve/mobile-ui", () => ({
  ...jest.requireActual("@vsolve/mobile-ui"),
  TouchDatePicker: () => null,
  useToast: () => ({ notify: jest.fn() }),
}));

jest.mock("@vsolve/query/native", () => ({
  ...jest.requireActual("@vsolve/query/native"),
  isPaymentPreviewChanged: (error: unknown) =>
    (error as { code?: string } | null)?.code === "payment_preview_changed",
  usePaymentBox: (_client: unknown, reference: unknown) => {
    mockReference(reference);
    return { ...mockBox, refresh: mockRefresh };
  },
}));

jest.mock("@/features/payment/view/pay-box", () => {
  const { Text } = jest.requireActual("@vsolve/mobile-ui");
  return {
    PayBox: () => <Text>pay box</Text>,
    AmountChangedNotice: () => <Text>amount changed</Text>,
  };
});

const asset = {
  id: "asset-1",
  slug: "drill",
  title: "Drill",
  daily_rate_paise: 50000,
  deposit_paise: 200000,
  quantity_available: 1,
  delivery_available: true,
  reserved_ranges: [],
} as unknown as RentalAsset;

let client: QueryClient;

function renderPanel() {
  client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity },
      mutations: { retry: false, gcTime: Infinity },
    },
  });
  return render(
    <QueryClientProvider client={client}>
      <RentalBookPanel asset={asset} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  mockBox = { preview: { to_pay_paise: 280000 }, funding: mockFunding };
  mockBook.mockResolvedValue({ deposit: { payment_attempt_id: "attempt-1" } });
  mockCheckout.mockResolvedValue({ mode: "checkout", attempt: { status: "CREATED" } });
});

afterEach(() => client.clear());

describe("RentalBookPanel pay box", () => {
  it("shows the pay box for self pickup, in place of the app's own total", async () => {
    const view = await renderPanel();

    expect(mockReference).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "SELF_PICKUP_RENTAL", asset_id: "asset-1", quantity: 1 }),
    );
    expect(view.getByText("pay box")).toBeTruthy();
    expect(view.queryByText("Total before transport")).toBeNull();
  });

  it("shows the server's price instead of the pay box for delivery", async () => {
    const view = await renderPanel();

    fireEvent.press(view.getByLabelText("Choose doorstep delivery"));

    await waitFor(() => expect(view.queryByText("pay box")).toBeNull());
    expect(await view.findByText("Total before transport")).toBeTruthy();
    expect(view.getByText("₹3,100.50")).toBeTruthy();
    expect(view.getByText("₹100.50")).toBeTruthy();
  });

  it("books with the coupon, coins and total the Customer was shown", async () => {
    const view = await renderPanel();

    fireEvent.press(view.getByText("Confirm booking"));

    await waitFor(() => {
      expect(mockBook).toHaveBeenCalledWith(expect.objectContaining({ funding: mockFunding }));
      expect(mockCheckout).toHaveBeenCalledWith("attempt-1");
    });
  });

  it("does not book before the total has loaded", async () => {
    mockBox = { preview: null, funding: null };
    const view = await renderPanel();

    fireEvent.press(view.getByText("Confirm booking"));

    expect(mockBook).not.toHaveBeenCalled();
  });

  it("asks for the total again when it changed", async () => {
    mockBook.mockRejectedValue({ code: "payment_preview_changed" });
    const view = await renderPanel();

    fireEvent.press(view.getByText("Confirm booking"));

    expect(await view.findByText("amount changed")).toBeTruthy();
    expect(mockRefresh).toHaveBeenCalled();
    expect(mockCheckout).not.toHaveBeenCalled();
  });
});
