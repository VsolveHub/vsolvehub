// Ported from frontend/apps/customer/features/coins/view/coins-reward-row.test.tsx
import { render, screen } from "@testing-library/react-native";
import type { ReactNode } from "react";

import type { Visit } from "@/features/visit/queries";

import { CoinsRewardRow } from "./coins-reward-row";

jest.mock("expo-router", () => ({
  Link: ({ children }: { children: ReactNode }) => children,
}));

function visit(coinsReward: Visit["coins_reward"] | undefined): Visit {
  return { id: "b-1", status: "COMPLETED", coins_reward: coinsReward } as Visit;
}

describe("CoinsRewardRow", () => {
  it("shows what the visit earned and leads to the coins screen", async () => {
    await render(<CoinsRewardRow visit={visit({ coins: 50, status: "READY", usable_from: null, worth_paise: null })} />);

    expect(screen.getByText("+50 V Coins earned · Ready to use")).toBeTruthy();
    expect(screen.getByRole("link", { name: "My coins" })).toBeTruthy();
  });

  it("shows nothing, no coins wording at all, when the visit earned none", async () => {
    await render(<CoinsRewardRow visit={visit(null)} />);

    expect(screen.queryByText(/coins/i)).toBeNull();
  });

  it("shows nothing when an older server sends no coins field", async () => {
    await render(<CoinsRewardRow visit={visit(undefined)} />);

    expect(screen.queryByText(/coins/i)).toBeNull();
  });
});
