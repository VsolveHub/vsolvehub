import { fireEvent, render, screen } from "@testing-library/react-native";
import { EarningsPanel } from "./earnings-panel";

const mockPush = jest.fn();
const mockBalance = jest.fn();
const mockPerformance = jest.fn();
const mockLedger = jest.fn();
jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock("@vsolve/mobile-core", () => ({ getApiClient: jest.fn() }));
jest.mock("./withdraw-card", () => ({ WithdrawCard: () => null }));
jest.mock("../queries", () => ({ usePartnerBalance: () => mockBalance(), usePartnerPerformance: () => mockPerformance(), usePartnerLedger: () => mockLedger(), isNoPayoutAccount: () => false, usePartnerPayoutAccount: () => ({ data: { status: "VERIFIED", account_last4: "4321", ifsc: "HDFC0000001", holder_name: "Lakeview PG", is_payable_now: true }, isPending: false }) }));
const balance = { available_paise: 11000, reserved_paise: 22000, pending_paise: 77000, clearing_paise: 33000, held_paise: 44000, paid_paise: 55000 };
beforeEach(() => {
  jest.clearAllMocks();
  mockBalance.mockReturnValue({ data: balance, refetch: jest.fn(), isPending: false });
  mockPerformance.mockReturnValue({ data: { month_net_paise: 88000, today_net_paise: 66000, month_jobs: 9, daily: [] }, isPending: false });
  mockLedger.mockReturnValue({ data: { pages: [{ results: [] }] }, isPending: false });
});
it("renders all four website balance categories from their actual server fields", async () => {
  await render(<EarningsPanel />);
  for (const label of ["Ready", "Clearing", "On hold", "On the way", "Earned today", "Jobs done this month"]) expect(screen.getByText(new RegExp(`^${label}$`, "i"))).toBeTruthy();
  for (const amount of ["₹110", "₹220", "₹330", "₹440", "₹660"]) expect(screen.getByText(amount)).toBeTruthy();
  expect(screen.getByText(/Paid to you so far:/)).toBeTruthy();
  expect(screen.getByText("9")).toBeTruthy();
});
it("orders trend before the payout account and supports changing the account", async () => {
  await render(<EarningsPanel />);
  const text = screen.getAllByText(/How you are doing|Payout account|Recent Activity/).map(node => node.props.children);
  expect(text).toEqual(["How you are doing", "Payout account", "Recent Activity"]);
  await fireEvent.press(screen.getByText("Change account")); expect(mockPush).toHaveBeenCalledWith("/money/bank-account");
});
it("shows the website loading and unavailable balance states", async () => {
  mockBalance.mockReturnValue({ isPending: true }); await render(<EarningsPanel />);
  expect(screen.queryByText("Clearing")).toBeNull(); expect(screen.getByText(/Loading/)).toBeTruthy();
});
it("shows a retry instead of invented balances after a failure", async () => {
  const refetch = jest.fn(); mockBalance.mockReturnValue({ isError: true, refetch }); await render(<EarningsPanel />);
  await fireEvent.press(screen.getByText("Try again")); expect(refetch).toHaveBeenCalled(); expect(screen.queryByText("Clearing")).toBeNull();
});
