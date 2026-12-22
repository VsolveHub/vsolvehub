import { fireEvent, render } from "@testing-library/react-native";
import { Share } from "react-native";

import { CodesCard, codesSideBySide, type CodeItem } from "./CodesCard";

const PICKUP: CodeItem = {
  key: "pickup",
  title: "Pickup code",
  forWhom: "For the sender",
  code: "4821",
  shareText: "V Solve Hub Pick up & Drop. Pickup code 4821",
};
const PIN: CodeItem = { key: "pin", title: "Delivery PIN", forWhom: "For the receiver", code: "7305", shareText: "PIN 7305" };
const START: CodeItem = { key: "start", title: "Start code", forWhom: "Tell your captain at pickup", code: "9062" };

afterEach(() => jest.restoreAllMocks());

describe("two codes side by side, as in the preview", () => {
  it("only when there are two and the phone is at least 350 points wide", () => {
    expect(codesSideBySide(1, 400, 1, 1.3)).toBe(false);
    expect(codesSideBySide(2, 360, 1, 1.3)).toBe(true);
    expect(codesSideBySide(2, 340, 1, 1.3)).toBe(false);
  });

  it("counts large text as a narrower phone, up to the app's cap", () => {
    expect(codesSideBySide(2, 400, 1.3, 1.3)).toBe(false); // about 308 points of normal text
    expect(codesSideBySide(2, 480, 2, 1.3)).toBe(true); // the text stops growing at the cap
    expect(codesSideBySide(2, 400, 2, 1)).toBe(true); // a screen that keeps the normal text size
  });
});

describe("the code card", () => {
  it("shows each digit in its own box, read out as one code, with who it is for", async () => {
    const view = await render(<CodesCard codes={[PICKUP]} />);

    expect(view.getByText("Pickup code")).toBeTruthy();
    expect(view.getByLabelText("Pickup code 4 8 2 1")).toBeTruthy();
    for (const digit of ["4", "8", "2", "1"]) expect(view.getByText(digit)).toBeTruthy();
    expect(view.getByText("For the sender")).toBeTruthy();
  });

  it("shares each code with its own message", async () => {
    const share = jest.spyOn(Share, "share").mockResolvedValue({ action: "sharedAction", activityType: undefined });
    const view = await render(<CodesCard codes={[PICKUP, PIN]} />);

    await fireEvent.press(view.getByLabelText("Share Delivery PIN"));

    expect(share).toHaveBeenCalledWith({ message: "PIN 7305" });
  });

  it("has no Share for a code that is said aloud", async () => {
    const view = await render(<CodesCard codes={[START]} />);

    expect(view.getByLabelText("Start code 9 0 6 2")).toBeTruthy();
    expect(view.queryByText("Share")).toBeNull();
  });

  it("shows nothing when the server sent no code", async () => {
    const view = await render(<CodesCard codes={[]} />);

    expect(view.toJSON()).toBeNull();
  });
});
