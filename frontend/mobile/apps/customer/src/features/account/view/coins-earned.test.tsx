// Ported from frontend/apps/customer/features/coins/view/coins-earned.test.tsx
import AsyncStorage from "@react-native-async-storage/async-storage";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { AccessibilityInfo } from "react-native";

import type { Visit } from "@/features/visit/queries";

import { CoinsCelebration } from "./coins-earned";

jest.mock("lottie-react-native", () => () => null);

// The coin value never loads here: the "Worth up to" line is simply left out.
jest.mock("@vsolve/mobile-core", () => ({ getApiClient: () => ({ GET: () => new Promise(() => {}) }) }));

function finished(id: string, coinsReward: Visit["coins_reward"]): Visit {
  return {
    id,
    status: "COMPLETED",
    server_now: "2026-12-07T10:00:00Z",
    coins_reward: coinsReward,
    completion: { response: { responded_at: "2026-12-05T10:00:00Z" } },
  } as Visit;
}

let queryClient: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  jest.spyOn(AccessibilityInfo, "isReduceMotionEnabled").mockResolvedValue(false);
  jest.spyOn(AccessibilityInfo, "announceForAccessibility").mockImplementation(() => undefined);
});

afterEach(async () => {
  queryClient.clear();
  await AsyncStorage.clear();
  jest.restoreAllMocks();
});

describe("CoinsCelebration", () => {
  it("shows once per visit, with when the coins can be used", async () => {
    const visit = finished("b-once", { coins: 50, status: "WAITING", usable_from: "2026-12-12T09:00:00Z" });

    const first = await render(<CoinsCelebration visits={[visit]} />, { wrapper });
    expect(await screen.findByText("V Coins earned")).toBeTruthy();
    expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith("V Coins earned");
    expect(screen.getByText("Usable from Sat, 12 Dec")).toBeTruthy();
    expect(screen.queryByText(/Worth up to/)).toBeNull();
    first.unmount();

    await render(<CoinsCelebration visits={[visit]} />, { wrapper });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByText("V Coins earned")).toBeNull();
  });

  it("never for cancelled coins", async () => {
    await render(
      <CoinsCelebration visits={[finished("b-cancelled", { coins: 50, status: "CANCELLED", usable_from: null })]} />,
      { wrapper },
    );
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(screen.queryByText("V Coins earned")).toBeNull();
  });
});
