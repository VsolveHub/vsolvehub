// Ported from frontend/apps/customer/features/coins/view/coins-earned.test.tsx
import AsyncStorage from "@react-native-async-storage/async-storage";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { AccessibilityInfo } from "react-native";

import type { Visit } from "@/features/visit/queries";

import { CoinsCelebration } from "./coins-earned";

jest.mock("lottie-react-native", () => () => null);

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
    const visit = finished("b-once", { coins: 50, status: "WAITING", usable_from: "2026-12-12T09:00:00Z", worth_paise: null });

    const first = await render(<CoinsCelebration visits={[visit]} />, { wrapper });
    expect(await screen.findByText("V Coins earned")).toBeTruthy();
    expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith("V Coins earned");
    expect(screen.getByText("Usable from Sat, 12 Dec")).toBeTruthy();
    // No coin value from the server: the "Worth up to" line is left out, never guessed.
    expect(screen.queryByText(/Worth up to/)).toBeNull();
    await first.unmount();

    await render(<CoinsCelebration visits={[visit]} />, { wrapper });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByText("V Coins earned")).toBeNull();
  });

  it("tells the screen to hold its rating while checking, then lets it go when there is nothing to show", async () => {
    const onShowingChange = jest.fn();

    const view = await render(<CoinsCelebration visits={[undefined]} checking onShowingChange={onShowingChange} />, {
      wrapper,
    });
    expect(onShowingChange).toHaveBeenLastCalledWith(true);

    await view.rerender(<CoinsCelebration visits={[finished("b-no-coins", null)]} onShowingChange={onShowingChange} />);
    await waitFor(() => expect(onShowingChange).toHaveBeenLastCalledWith(false));
  });

  it("says it is showing as it opens, and never lets the rating go first", async () => {
    const onShowingChange = jest.fn();
    const visit = finished("b-coins-first", { coins: 40, status: "READY", usable_from: null, worth_paise: 400 });

    await render(<CoinsCelebration visits={[visit]} onShowingChange={onShowingChange} />, { wrapper });

    expect(await screen.findByText("V Coins earned")).toBeTruthy();
    expect(onShowingChange).toHaveBeenCalledWith(true);
    expect(onShowingChange).not.toHaveBeenCalledWith(false);
  });

  it("never for cancelled coins", async () => {
    await render(
      <CoinsCelebration visits={[finished("b-cancelled", { coins: 50, status: "CANCELLED", usable_from: null, worth_paise: null })]} />,
      { wrapper },
    );
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(screen.queryByText("V Coins earned")).toBeNull();
  });
});
