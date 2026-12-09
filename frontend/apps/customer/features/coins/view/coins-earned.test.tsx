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
});

describe("CoinsCelebration", () => {
  it("shows once per visit, with when the coins can be used", async () => {
    const visit = finished("b-once", { coins: 50, status: "WAITING", usable_from: "2026-12-12T09:00:00Z", worth_paise: null });

    const first = render(<CoinsCelebration visits={[visit]} />, { wrapper });
    expect(await screen.findByRole("heading", { name: "V Coins earned" })).toBeInTheDocument();
    expect(screen.getByText("Usable from Sat, 12 Dec")).toBeInTheDocument();
    // No coin value from the server: the "Worth up to" line is left out, never guessed.
    expect(screen.queryByText(/Worth up to/)).not.toBeInTheDocument();
    first.unmount();

    render(<CoinsCelebration visits={[visit]} />, { wrapper });
    expect(screen.queryByRole("heading", { name: "V Coins earned" })).not.toBeInTheDocument();
  });

  it("tells the page to hold its rating while checking, then lets it go when there is nothing to show", () => {
    const onShowingChange = vi.fn();
    const visit = finished("b-no-coins", null);

    const view = render(<CoinsCelebration visits={[undefined]} checking onShowingChange={onShowingChange} />, { wrapper });
    expect(onShowingChange).toHaveBeenLastCalledWith(true);

    view.rerender(<CoinsCelebration visits={[visit]} onShowingChange={onShowingChange} />);
    expect(onShowingChange).toHaveBeenLastCalledWith(false);
  });

  it("says it is showing in the same update that opens it, so the rating never comes first", async () => {
    const onShowingChange = vi.fn();
    const visit = finished("b-coins-first", { coins: 40, status: "READY", usable_from: null, worth_paise: 400 });

    render(<CoinsCelebration visits={[visit]} onShowingChange={onShowingChange} />, { wrapper });

    expect(await screen.findByRole("heading", { name: "V Coins earned" })).toBeInTheDocument();
    expect(onShowingChange).toHaveBeenCalledWith(true);
    expect(onShowingChange).not.toHaveBeenCalledWith(false);
  });

  it("never for cancelled coins", () => {
    render(
      <CoinsCelebration visits={[finished("b-cancelled", { coins: 50, status: "CANCELLED", usable_from: null, worth_paise: null })]} />,
      { wrapper },
    );

    expect(screen.queryByRole("heading", { name: "V Coins earned" })).not.toBeInTheDocument();
  });
});
