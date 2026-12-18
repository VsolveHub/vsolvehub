import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";

import type { RentalBooking } from "../model";
import { DeliveryRequest } from "./delivery-request";

const mockAction = jest.fn();
const mockCheckout = jest.fn();
const mockRefresh = jest.fn();
const mockReference = jest.fn();
const mockNotify = jest.fn();
const mockFunding = { coupon_code: "SAVE100", coin_burn_amount: 20, expected_to_pay_paise: 280000 };
let mockBox: { preview: { to_pay_paise: number } | null; funding: typeof mockFunding | null };

jest.mock("../queries", () => ({
  rentalTransportAction: (...args: unknown[]) => mockAction(...args),
}));

jest.mock("@vsolve/mobile-core", () => ({
  getApiClient: () => ({}),
  useCompleteOrOpenCheckout: () => mockCheckout,
}));

jest.mock("@vsolve/mobile-ui", () => ({
  ...jest.requireActual("@vsolve/mobile-ui"),
  useToast: () => ({ notify: mockNotify }),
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

function booking(status: string) {
  return {
    id: "rental-1",
    status: "AWAITING_TRANSPORT_QUOTE",
    amount_due_paise: 310000,
    deposit: { payment_attempt_id: null },
    transport: { status, quote_paise: status === "QUOTED" ? 25000 : null },
  } as unknown as RentalBooking;
}

let client: QueryClient;

function renderRequest(status: string) {
  client = new QueryClient({ defaultOptions: { mutations: { retry: false, gcTime: Infinity } } });
  return render(
    <QueryClientProvider client={client}>
      <DeliveryRequest booking={booking(status)} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  mockBox = { preview: { to_pay_paise: 280000 }, funding: mockFunding };
  mockAction.mockResolvedValue({ deposit: { payment_attempt_id: "attempt-1" } });
  mockCheckout.mockResolvedValue({ mode: "checkout", attempt: { status: "CREATED" } });
});

afterEach(() => client.clear());

describe("DeliveryRequest pay box", () => {
  it("accepts with the coupon, coins and total the Customer was shown", async () => {
    const view = await renderRequest("QUOTED");

    expect(mockReference).toHaveBeenCalledWith({ kind: "RENTAL_BOOKING", reference_id: "rental-1" });
    fireEvent.press(view.getByText(/^Accept & pay/));

    await waitFor(() => {
      expect(mockAction).toHaveBeenCalledWith("rental-1", "accept", "", mockFunding);
      expect(mockCheckout).toHaveBeenCalledWith("attempt-1");
    });
  });

  it("switches to self pickup with the same pay box", async () => {
    const view = await renderRequest("DECLINED");

    expect(view.getByText("pay box")).toBeTruthy();
    fireEvent.press(view.getByText(/^Switch to self pickup & pay/));

    await waitFor(() => {
      expect(mockAction).toHaveBeenCalledWith("rental-1", "switch-to-pickup", "", mockFunding);
    });
  });

  it("shows no pay box while the owner is still pricing transport", async () => {
    const view = await renderRequest("REQUESTED");

    expect(view.queryByText("pay box")).toBeNull();
    expect(mockReference).toHaveBeenCalledWith(null);
  });

  it("does not accept before the total has loaded", async () => {
    mockBox = { preview: null, funding: null };
    const view = await renderRequest("QUOTED");

    fireEvent.press(view.getByText(/^Accept & pay/));

    expect(mockAction).not.toHaveBeenCalled();
  });

  it("asks to confirm when nothing is left to pay", async () => {
    mockBox = { preview: { to_pay_paise: 0 }, funding: { ...mockFunding, expected_to_pay_paise: 0 } };
    mockCheckout.mockResolvedValue({ mode: "pending", attempt: { status: "CAPTURED" } });
    const view = await renderRequest("QUOTED");

    fireEvent.press(view.getByText("Accept & confirm"));

    await waitFor(() => {
      expect(mockNotify).toHaveBeenCalledWith("Paid. Nothing was left to pay.", "success");
    });
  });

  it("asks for the total again when it changed", async () => {
    mockAction.mockRejectedValue({ code: "payment_preview_changed" });
    const view = await renderRequest("QUOTED");

    fireEvent.press(view.getByText(/^Accept & pay/));

    expect(await view.findByText("amount changed")).toBeTruthy();
    expect(mockRefresh).toHaveBeenCalled();
    expect(mockCheckout).not.toHaveBeenCalled();
  });
});
