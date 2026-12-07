import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Visit } from "@/features/visit/queries";

const client = { GET: vi.fn(), POST: vi.fn(), PATCH: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() };

vi.mock("@/lib/api/browser", () => ({ getApiClient: () => client }));

const { CoinsCelebration } = await import("./coins-earned");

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
  // The coin value has not loaded: the "Worth up to" line is simply left out.
  client.GET.mockReturnValue(new Promise(() => {}));
});

describe("CoinsCelebration", () => {
  it("shows once per visit, with when the coins can be used", async () => {
    const visit = finished("b-once", { coins: 50, status: "WAITING", usable_from: "2026-12-12T09:00:00Z" });

    const first = render(<CoinsCelebration visits={[visit]} />, { wrapper });
    expect(await screen.findByRole("heading", { name: "V Coins earned" })).toBeInTheDocument();
    expect(screen.getByText("Usable from Sat, 12 Dec")).toBeInTheDocument();
    expect(screen.queryByText(/Worth up to/)).not.toBeInTheDocument();
    first.unmount();

    render(<CoinsCelebration visits={[visit]} />, { wrapper });
    expect(screen.queryByRole("heading", { name: "V Coins earned" })).not.toBeInTheDocument();
  });

  it("never for cancelled coins", () => {
    render(
      <CoinsCelebration visits={[finished("b-cancelled", { coins: 50, status: "CANCELLED", usable_from: null })]} />,
      { wrapper },
    );

    expect(screen.queryByRole("heading", { name: "V Coins earned" })).not.toBeInTheDocument();
  });
});
