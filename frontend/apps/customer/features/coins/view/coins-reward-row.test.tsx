import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { Visit } from "@/features/visit/queries";

import { CoinsRewardRow } from "./coins-reward-row";

function visit(coinsReward: Visit["coins_reward"] | undefined): Visit {
  return { id: "b-1", status: "COMPLETED", coins_reward: coinsReward } as Visit;
}

describe("CoinsRewardRow", () => {
  it("shows what the visit earned and leads to the coins page", () => {
    render(<CoinsRewardRow visit={visit({ coins: 50, status: "READY", usable_from: null, worth_paise: null })} />);

    expect(screen.getByText("+50 V Coins earned · Ready to use")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "My coins" })).toHaveAttribute("href", "/account/coins");
  });

  it("shows nothing, no coins wording at all, when the visit earned none", () => {
    const { container } = render(<CoinsRewardRow visit={visit(null)} />);

    expect(container).toBeEmptyDOMElement();
  });

  it("shows nothing when an older server sends no coins field", () => {
    const { container } = render(<CoinsRewardRow visit={visit(undefined)} />);

    expect(container).toBeEmptyDOMElement();
  });
});
