import { fireEvent, render } from "@testing-library/react-native";
import { Share } from "react-native";

import { CodeCard, type CodeItem } from "./CodeCard";

const PICKUP: CodeItem = {
  key: "pickup",
  title: "Pickup PIN",
  hint: "The sender gives this PIN to the captain at pickup.",
  code: "4821",
  shareText: "V Solve Hub Pick up & Drop\nPickup PIN 4821",
};
const PIN: CodeItem = { key: "pin", title: "Delivery PIN", hint: "Share only with the receiver.", code: "7305", shareText: "PIN 7305" };
const START: CodeItem = { key: "start", title: "Start code", hint: "Give this code to your captain at pickup.", code: "9062" };

afterEach(() => jest.restoreAllMocks());

describe("the code bar", () => {
  it("shows the digits large, read out one by one with what to do with the code", async () => {
    const view = await render(<CodeCard code={PICKUP} />);

    expect(view.getByText("Pickup PIN")).toBeTruthy();
    expect(view.getByText("4821")).toBeTruthy();
    expect(view.getByLabelText("Pickup PIN 4 8 2 1. The sender gives this PIN to the captain at pickup.")).toBeTruthy();
    expect(view.getByText("The sender gives this PIN to the captain at pickup.")).toBeTruthy();
  });

  it("shares the code with its own message", async () => {
    const share = jest.spyOn(Share, "share").mockResolvedValue({ action: "sharedAction", activityType: undefined });
    const view = await render(<CodeCard code={PIN} />);

    await fireEvent.press(view.getByLabelText("Share Delivery PIN"));

    expect(share).toHaveBeenCalledWith({ message: "PIN 7305" });
  });

  it("keeps the card when sharing is cancelled or fails", async () => {
    jest.spyOn(Share, "share").mockRejectedValue(new Error("no share sheet"));
    const view = await render(<CodeCard code={PIN} />);

    await fireEvent.press(view.getByLabelText("Share Delivery PIN"));

    expect(view.getByLabelText(/^Delivery PIN 7 3 0 5/)).toBeTruthy();
  });

  it("has no Share for a code that is said aloud", async () => {
    const view = await render(<CodeCard code={START} />);

    expect(view.getByLabelText(/^Start code 9 0 6 2/)).toBeTruthy();
    expect(view.getByText("Give this code to your captain at pickup.")).toBeTruthy();
    expect(view.queryByLabelText("Share Start code")).toBeNull();
  });

  it("shows nothing when there is no code to hand on", async () => {
    const view = await render(<CodeCard code={null} />);

    expect(view.toJSON()).toBeNull();
  });
});
