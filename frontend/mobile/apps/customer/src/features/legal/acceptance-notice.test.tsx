import { fireEvent, render, screen } from "@testing-library/react-native";
import * as WebBrowser from "expo-web-browser";

import { AcceptanceNotice, SIGN_IN_NOTICE_DOCUMENTS } from "./acceptance-notice";
import { legalDocumentHref } from "./routes";

jest.mock("@vsolve/mobile-core", () => ({
  webBaseUrl: () => "https://www.vsolvehub.com",
}));
jest.mock("expo-web-browser", () => ({ openBrowserAsync: jest.fn() }));

describe("AcceptanceNotice", () => {
  it("names the Terms & Conditions and the Privacy Policy, each opening on the website", async () => {
    await render(<AcceptanceNotice documents={SIGN_IN_NOTICE_DOCUMENTS} />);

    expect(
      screen.getByText(/By continuing, you agree to the V Solve Hub/),
    ).toBeTruthy();
    await fireEvent.press(screen.getByText("Terms & Conditions"));
    expect(WebBrowser.openBrowserAsync).toHaveBeenCalledWith("https://www.vsolvehub.com/terms");
    await fireEvent.press(screen.getByText("Privacy Policy"));
    expect(WebBrowser.openBrowserAsync).toHaveBeenCalledWith("https://www.vsolvehub.com/privacy");
  });

  it("draws nothing until there is a document to name", async () => {
    const view = await render(<AcceptanceNotice documents={[]} />);
    expect(view.toJSON()).toBeNull();
  });
});

describe("legalDocumentHref", () => {
  it("keeps the three short addresses and puts the rest under /legal", () => {
    expect(legalDocumentHref("cancellation-refund-policy")).toBe("/refund-policy");
    expect(legalDocumentHref("technician-terms")).toBe("/legal/technician-terms");
  });
});
