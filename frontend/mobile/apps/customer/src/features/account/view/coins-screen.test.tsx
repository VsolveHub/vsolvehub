import { render, screen } from "@testing-library/react-native";

import type { CoinTransaction } from "../queries";

import { CoinsScreen } from "./coins-screen";

const mockTransactions: CoinTransaction[] = [
  { id: "t-1", kind: "ADJUSTMENT", amount: -50, description: "Removed by V Solve Hub", notes: "ops: rule X" },
  { id: "t-2", kind: "UNLOCK", amount: 30, description: "Fan installation, 4 Aug", notes: "Granted via rule: Q4" },
  { id: "t-3", kind: "BURN", amount: -20, description: "Used on a booking", notes: "" },
]
  .map((row) => ({ ...row, status: "CAPTURED", created_at: "2026-08-04T10:00:00Z" }) as CoinTransaction)
  .concat([
    {
      id: "t-4",
      kind: "RESERVE",
      status: "RELEASED",
      amount: -40,
      description: "Held, then returned to your balance",
      notes: "",
      created_at: "2026-08-04T10:00:00Z",
    } as CoinTransaction,
  ]);

const mockSummary = {
  spendable_coins: 120,
  pending_coins: 10,
  locked_coins: 5,
  expiring_soon_coins: 2,
  next_pending_available_at: null as string | null,
  next_pending_coins: 0,
  active_burn_policy: { coin_value_paise: 10, max_burn_percent: 20 },
};

jest.mock("../queries", () => ({
  useCustomerCoins: () => ({ isLoading: false, isError: false, data: mockSummary, refetch: jest.fn() }),
  useCoinTransactions: () => ({
    items: mockTransactions,
    hasMore: false,
    loadMore: jest.fn(),
    loadingMore: false,
    refetch: jest.fn(),
  }),
  useCoinBurnPreview: () => ({ mutate: jest.fn(), isPending: false, isError: false }),
  useCustomerReferral: () => ({ data: undefined }),
}));

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), canGoBack: () => true }),
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

describe("CoinsScreen", () => {
  it("reads the website's balance card from the live burn policy", async () => {
    await render(<CoinsScreen embedded />);

    expect(screen.getByText("Spendable V Coins")).toBeTruthy();
    expect(screen.getByText(/≈ ₹12 discount/)).toBeTruthy();
    expect(screen.getByText("Use V Coins on any payment, up to 20% of the amount.")).toBeTruthy();
    expect(screen.getByText("Checkout Savings Preview")).toBeTruthy();
    expect(screen.getByText("How V Coins Work")).toBeTruthy();
  });
});

describe("CoinsScreen unlock line", () => {
  const original = { ...mockSummary };
  afterEach(() => {
    Object.assign(mockSummary, original);
  });

  it("says when coins unlock if none can be spent yet", async () => {
    Object.assign(mockSummary, {
      spendable_coins: 0,
      next_pending_coins: 120,
      next_pending_available_at: "2026-12-18T10:00:00+05:30",
    });
    await render(<CoinsScreen embedded />);

    expect(screen.getByText(/120 V Coins unlock on 18 Dec/)).toBeTruthy();
  });

  it("leaves the line out when some coins can already be spent", async () => {
    Object.assign(mockSummary, {
      next_pending_coins: 120,
      next_pending_available_at: "2026-12-18T10:00:00+05:30",
    });
    await render(<CoinsScreen embedded />);

    expect(screen.queryByText(/V Coins unlock on/)).toBeNull();
  });
});

describe("CoinsScreen returned coins", () => {
  afterEach(() => {
    mockTransactions.pop();
  });

  it("names coins that came back from a refund", async () => {
    mockTransactions.push({
      id: "t-5",
      kind: "RETURN",
      status: "CAPTURED",
      amount: 129,
      description: "From a refund",
      notes: "",
      created_at: "2026-08-04T10:00:00Z",
    } as CoinTransaction);
    await render(<CoinsScreen embedded />);

    expect(screen.getByText(/Coins Returned/)).toBeTruthy();
  });
});

describe("CoinsScreen history", () => {
  it("shows the customer's words, never the Operations notes", async () => {
    await render(<CoinsScreen embedded />);

    expect(screen.getByText(/Fan installation, 4 Aug/)).toBeTruthy();
    expect(screen.queryByText(/Granted via rule/)).toBeNull();
  });

  it("takes the sign from the server's amount, so a deduction never reads as a gift", async () => {
    await render(<CoinsScreen embedded />);

    expect(screen.getByText("-50 coins")).toBeTruthy();
    expect(screen.getByText("+30 coins")).toBeTruthy();
    expect(screen.getByText("-20 coins")).toBeTruthy();
  });

  it("shows a hold that was given back without a minus, since it took nothing", async () => {
    await render(<CoinsScreen embedded />);

    expect(screen.getByText("40 coins")).toBeTruthy();
  });
});
