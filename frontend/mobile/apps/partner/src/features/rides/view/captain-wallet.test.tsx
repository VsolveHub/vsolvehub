import { fireEvent, render, waitFor } from "@testing-library/react-native";

import { CaptainWallet } from "./captain-wallet";

const mockPayFees = jest.fn();
const mockCheckout = jest.fn();
let mockStatus: Record<string, unknown>;
let mockFees: Record<string, unknown>;

const OWED = { id: "f2", day: "2026-11-10", earned_paise: 8000, fee_paise: 900, paid_at: null };
const DUE = { total_paise: 900, days: [OWED] };
const PAST = [
  OWED,
  { id: "f1", day: "2026-11-09", earned_paise: 15000, fee_paise: 1900, paid_at: "2026-11-10T03:00:00Z" },
  { id: "f0", day: "2026-11-08", earned_paise: 7000, fee_paise: 0, paid_at: null },
];
const ACTIVE = {
  id: "p1",
  plan: { id: "day", code: "day-pass", name: "Day pass", price_paise: 4900, duration_hours: 24 },
  status: "ACTIVE",
  starts_at: "2026-11-11T08:00:00Z",
  ends_at: "2026-11-12T08:00:00Z",
  payment_attempt_id: null,
  created_at: "2026-11-11T08:00:00Z",
};

jest.mock("@vsolve/mobile-core", () => ({ useCompleteOrOpenCheckout: () => mockCheckout }));
jest.mock("../queries", () => ({
  payFees: (newestDay: string) => mockPayFees(newestDay),
  captainStatusKey: ["rides", "me"],
  feesKey: ["rides", "fees"],
  useCaptainStatus: () => mockStatus,
  useMyFees: () => mockFees,
  useEarnings: () => ({ isError: false, data: { rides: 3, earned_paise: 15300, cash_collected_paise: 10200 } }),
}));

function statusWith(overrides: Record<string, unknown>) {
  return {
    isPending: false,
    isError: false,
    isRefetching: false,
    refetch: jest.fn(),
    data: { active_pass: null, queued_pass: null, fee_due: null, ...overrides },
  };
}

async function renderWallet() {
  const { QueryClient, QueryClientProvider } = jest.requireActual("@tanstack/react-query");
  // No cache clean-up timers: they would keep the test worker alive after the run.
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false, gcTime: Infinity }, queries: { gcTime: Infinity } },
  });
  const wallet = () => (
    <QueryClientProvider client={client}>
      <CaptainWallet />
    </QueryClientProvider>
  );
  const view = await render(wallet());
  return { ...view, refresh: () => view.rerender(wallet()) };
}

beforeEach(() => {
  mockPayFees.mockReset().mockResolvedValue({ payment_attempt_id: "pa-1", amount_paise: 900 });
  mockCheckout.mockReset();
  mockStatus = statusWith({ fee_due: DUE });
  mockFees = { isError: false, data: { results: [] }, refetch: jest.fn() };
});

test("pays the fee through Razorpay and waits for its confirmation", async () => {
  mockCheckout.mockResolvedValue({ mode: "checkout", ended: "paid" });
  const view = await renderWallet();

  await fireEvent.press(view.getByText("Pay ₹9"));

  await waitFor(() =>
    expect(view.getByText("Payment sent. You can go on duty as soon as it is confirmed.")).toBeTruthy(),
  );
  expect(mockPayFees).toHaveBeenCalledWith("2026-11-10");
  expect(mockCheckout).toHaveBeenCalledWith("pa-1");
  expect(view.queryByText("Your fee is paid. You can go on duty.")).toBeNull();
});

test("says paid once the server has nothing due", async () => {
  mockCheckout.mockImplementation(async () => {
    mockStatus = statusWith({});
    return { mode: "checkout", ended: "paid" };
  });
  const view = await renderWallet();

  await fireEvent.press(view.getByText("Pay ₹9"));

  await waitFor(() => expect(view.getByText("Your fee is paid. You can go on duty.")).toBeTruthy());
  expect(view.getByText("Nothing to pay")).toBeTruthy();
});

test("a new day's fee is not said to be paid by yesterday's payment", async () => {
  mockCheckout.mockResolvedValue({ mode: "checkout", ended: "paid" });
  const view = await renderWallet();
  await fireEvent.press(view.getByText("Pay ₹9"));
  await waitFor(() => expect(view.getByText(/Payment sent/)).toBeTruthy());

  const next = { ...OWED, id: "f3", day: "2026-11-11", fee_paise: 1900 };
  mockStatus = statusWith({ fee_due: { total_paise: 1900, days: [next] } });
  await view.refresh();

  expect(view.queryByText(/Payment sent/)).toBeNull();
  expect(view.getByText("Pay ₹19")).toBeTruthy();
});

test("closing the payment screen is not called a payment", async () => {
  mockCheckout.mockResolvedValue({ mode: "checkout", ended: "dismissed" });
  const view = await renderWallet();

  await fireEvent.press(view.getByText("Pay ₹9"));

  await waitFor(() => expect(view.getByText(/You closed the payment screen/)).toBeTruthy());
  expect(view.queryByText(/Payment sent/)).toBeNull();
  expect(view.getByText("Pay ₹9")).toBeTruthy();
});

test("a payment that is not ready yet can be tried again", async () => {
  mockCheckout.mockResolvedValue({ mode: "pending" });
  const view = await renderWallet();

  await fireEvent.press(view.getByText("Pay ₹9"));
  await waitFor(() => expect(view.getByText(/still being prepared/)).toBeTruthy());
  await fireEvent.press(view.getByText("Try again"));

  await waitFor(() => expect(mockPayFees).toHaveBeenCalledTimes(2));
});

test("a refusal is shown in plain words", async () => {
  mockPayFees.mockRejectedValue(Object.assign(new Error("You have no fee to pay."), { name: "ApiRequestError" }));
  const view = await renderWallet();

  await fireEvent.press(view.getByText("Pay ₹9"));

  await waitFor(() => expect(view.getByRole("alert")).toBeTruthy());
  expect(mockCheckout).not.toHaveBeenCalled();
});

test("several unpaid days are paid together", async () => {
  const older = { ...OWED, id: "f1", day: "2026-11-09", earned_paise: 15000, fee_paise: 1900 };
  mockStatus = statusWith({ fee_due: { total_paise: 2800, days: [older, OWED] } });
  mockCheckout.mockResolvedValue({ mode: "checkout", ended: "paid" });
  const view = await renderWallet();

  expect(view.getByText("Earned ₹150")).toBeTruthy();
  expect(view.getByText("Earned ₹80")).toBeTruthy();
  await fireEvent.press(view.getByText("Pay ₹28"));

  await waitFor(() => expect(mockPayFees).toHaveBeenCalledWith("2026-11-10"));
});

test("with nothing due there is no pay button and no pass section", async () => {
  mockStatus = statusWith({});
  const view = await renderWallet();

  expect(view.getByText("Nothing to pay")).toBeTruthy();
  expect(view.queryByText(/^Pay ₹/)).toBeNull();
  expect(view.queryByText("Your pass")).toBeNull();
  expect(view.getByText("No fees yet.")).toBeTruthy();
});

test("a pass still running is shown, with the one queued after it", async () => {
  mockStatus = statusWith({ active_pass: ACTIVE, queued_pass: { ...ACTIVE, id: "q", status: "QUEUED" } });
  const view = await renderWallet();

  expect(view.getByText("You pay no daily fee until your pass ends.")).toBeTruthy();
  expect(view.getByText("Day pass")).toBeTruthy();
  expect(view.getByText("Next · Day pass")).toBeTruthy();
  expect(view.getByText("3 rides")).toBeTruthy();
  expect(view.getByText("₹102 cash collected")).toBeTruthy();
});

test("lists past days as to pay, paid or free", async () => {
  mockStatus = statusWith({});
  mockFees = { isError: false, data: { results: PAST }, refetch: jest.fn() };
  const view = await renderWallet();

  expect(view.getByText("To pay")).toBeTruthy();
  expect(view.getByText("Paid")).toBeTruthy();
  expect(view.getByText("No fee")).toBeTruthy();
  expect(view.getByText("₹19")).toBeTruthy();
});

test("shows an error with a retry when the wallet cannot load", async () => {
  mockStatus = { isPending: false, isError: true, error: new Error("down"), refetch: jest.fn() };
  const view = await renderWallet();

  expect(view.getByText("We couldn't load your wallet")).toBeTruthy();
});
