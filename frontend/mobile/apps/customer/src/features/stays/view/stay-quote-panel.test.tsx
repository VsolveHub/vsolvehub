import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";

import { StayQuotePanel } from "./stay-quote-panel";
import { mockProperty, refusal } from "./stay-test-data";

const mockPush = jest.fn();
let mockStatus = "signedIn";
const mockQuote = jest.fn();
const mockEnquire = jest.fn();

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush, replace: jest.fn() }),
}));
jest.mock("react-native-safe-area-context", () => ({
  ...jest.requireActual("react-native-safe-area-context"),
  useSafeAreaInsets: () => ({ top: 24, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("@vsolve/mobile-core", () => ({
  useAuthStore: (selector: (state: { status: string }) => unknown) => selector({ status: mockStatus }),
}));
jest.mock("@/features/session/customer-login-sheet", () => ({ CustomerLoginSheet: () => null }));
jest.mock("../queries", () => ({
  fetchStayQuote: (params: unknown) => mockQuote(params),
  createStayEnquiry: (payload: unknown) => mockEnquire(payload),
}));

let client: QueryClient;

async function renderPanel(property = mockProperty()) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const tree = (p: typeof property) => (
    <QueryClientProvider client={client}>
      <StayQuotePanel property={p} />
    </QueryClientProvider>
  );
  const view = await render(tree(property));
  return { ...view, again: () => view.rerender(tree(property)) };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockStatus = "signedIn";
  mockQuote.mockResolvedValue({ nightly_rate_paise: 900_000, total_quote_paise: 900_000 });
});
afterEach(() => client.clear());

describe("StayQuotePanel", () => {
  it("asks a monthly stay in months and shows the server's estimate", async () => {
    await renderPanel();
    expect(screen.getByText("Move-in date")).toBeTruthy();
    expect(screen.getByLabelText("For how many months").props.value).toBe("1");
    expect(await screen.findByText("about ₹9,000")).toBeTruthy();
  });

  it("asks a nightly stay in nights", async () => {
    await renderPanel(mockProperty({ price_period: "NIGHT" }));
    expect(screen.getByText("Check-in date")).toBeTruthy();
    expect(screen.getByLabelText("For how many nights")).toBeTruthy();
  });

  it("tells the guest their number goes to the host and nothing is paid", async () => {
    await renderPanel();
    expect(screen.getByText("The host calls you to talk it through. Nothing is paid here.")).toBeTruthy();
    expect(screen.getByText("Your name and phone go to the owner.")).toBeTruthy();
    expect(screen.getByText("Estimate only. Agree the final price with the owner.")).toBeTruthy();
    expect(screen.queryByText(/^Pay/i)).toBeNull();
  });

  it("never works out a price itself: without a server quote it says to ask the owner", async () => {
    mockQuote.mockRejectedValue(new Error("offline"));
    await renderPanel();
    expect(await screen.findByText("Ask the owner")).toBeTruthy();
  });

  it("sends the length and price period, not a check-out date, then shows the owner", async () => {
    mockEnquire.mockResolvedValue({
      id: "enq-1",
      property_slug: "demo-pg",
      host_name: "Ramesh Rao",
      host_phone: "+919876500003",
    });
    await renderPanel();
    await screen.findByText("about ₹9,000");
    await fireEvent.press(screen.getByText("Send enquiry"));

    await waitFor(() => expect(mockEnquire).toHaveBeenCalled());
    const body = mockEnquire.mock.calls[0]![0];
    expect(body).toMatchObject({
      property_id: "prop-1",
      unit_id: "unit-1",
      stay_length: 1,
      price_period: "MONTH",
      guest_count: 1,
      adults: 1,
      children: 0,
    });
    expect(body).not.toHaveProperty("check_out");
    expect(body).not.toHaveProperty("length");
    expect(await screen.findByText("Enquiry sent")).toBeTruthy();
    expect(screen.getByText("Ramesh Rao")).toBeTruthy();
    expect(screen.getByText("+91 98765 00003")).toBeTruthy();
    expect(screen.getByText("Never pay before you see the room.")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("My stays"));
    expect(mockPush).toHaveBeenCalledWith("/stays/mine");
  });

  it("explains a minimum stay in the property's unit and blocks Send", async () => {
    mockQuote.mockRejectedValue(refusal("min_stay_not_met"));
    await renderPanel(mockProperty({ min_stay_nights: 3 }));
    expect(await screen.findByText("Minimum stay is 3 months.")).toBeTruthy();
    await fireEvent.press(screen.getByText("Send enquiry"));
    expect(mockEnquire).not.toHaveBeenCalled();
  });

  it("shows a signed-out guest the estimate and a sign-in card instead of Send", async () => {
    mockStatus = "signedOut";
    await renderPanel();
    expect(await screen.findByText("about ₹9,000")).toBeTruthy();
    expect(screen.queryByText("Send enquiry")).toBeNull();
    expect(screen.getByText("Sign in to send an enquiry")).toBeTruthy();
    expect(mockEnquire).not.toHaveBeenCalled();
  });

  it("says the session ended instead of the raw 401 message", async () => {
    mockEnquire.mockRejectedValue(refusal("not_authenticated", 401, "Authentication credentials were not provided."));
    await renderPanel();
    await screen.findByText("about ₹9,000");
    await fireEvent.press(screen.getByText("Send enquiry"));

    expect(await screen.findByText("Your session ended. Sign in again")).toBeTruthy();
    expect(screen.queryByText(/Authentication credentials/)).toBeNull();
  });

  it("only offers the room type's periods, and quotes per bed for every guest", async () => {
    mockQuote.mockImplementation((query: { price_period: string; length: number; guest_count: number }) => {
      const rate = query.price_period === "WEEK" ? 450_000 : 100_000;
      return Promise.resolve({ nightly_rate_paise: rate, total_quote_paise: rate * query.length * query.guest_count });
    });
    const base = mockProperty();
    await renderPanel(
      mockProperty({
        units: [
          { ...base.units[0]!, prices: [{ period: "HOUR", amount_paise: 100_000 }, { period: "WEEK", amount_paise: 450_000 }] },
        ],
      } as never),
    );
    expect(await screen.findByText("about ₹1,000")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Increase adults"));
    expect(await screen.findByText("about ₹2,000")).toBeTruthy();
    expect(mockQuote).toHaveBeenLastCalledWith(expect.objectContaining({ price_period: "HOUR", guest_count: 2 }));

    await fireEvent.press(screen.getByText(/per bed/));
    expect(screen.getByTestId("select-dropdown")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Close options"));
    expect(screen.queryByTestId("select-dropdown")).toBeNull();
    await fireEvent.press(screen.getByText(/per bed/));
    await fireEvent.press(screen.getAllByText(/week/)[0]!);
    await waitFor(() =>
      expect(mockQuote).toHaveBeenLastCalledWith(expect.objectContaining({ price_period: "WEEK", guest_count: 2 })),
    );
    expect(await screen.findByText("about ₹9,000")).toBeTruthy();
  });

  it("keeps the form while a signed-out guest signs in", async () => {
    mockStatus = "signedOut";
    mockEnquire.mockResolvedValue({ id: "enq-1", property_slug: "demo-pg" });
    const view = await renderPanel();
    await fireEvent.changeText(screen.getByLabelText("For how many months"), "2");
    await fireEvent.changeText(screen.getByLabelText("Message to the host (optional)"), "Can visit on Sunday");

    mockStatus = "signedIn";
    await view.again();
    await screen.findByText("about ₹9,000");
    await fireEvent.press(screen.getByText("Send enquiry"));
    await waitFor(() =>
      expect(mockEnquire).toHaveBeenCalledWith(expect.objectContaining({ stay_length: 2, message: "Can visit on Sunday" })),
    );
  });
});
