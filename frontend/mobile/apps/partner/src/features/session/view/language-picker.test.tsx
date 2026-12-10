import { fireEvent, render, screen } from "@testing-library/react-native";

import { LanguagePicker } from "./language-picker";

const mockPush = jest.fn();
const mockSetLocale = jest.fn();
jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock("@vsolve/mobile-core", () => ({ kvGet: jest.fn(), kvSet: jest.fn() }));
jest.mock("@/i18n/locale-store", () => ({
  useLocaleStore: (select: (s: unknown) => unknown) => select({ locale: "en-IN", setLocale: mockSetLocale }),
}));

it("only selects on tap, and applies the language on Confirm", async () => {
  await render(<LanguagePicker />);
  expect(screen.getByText("Back to Account")).toBeTruthy();
  expect(screen.getByText("Active")).toBeTruthy();
  await fireEvent.press(screen.getByText("తెలుగు"));
  expect(mockSetLocale).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText("Confirm language"));
  expect(mockSetLocale).toHaveBeenCalledWith("te-IN");
  expect(mockPush).toHaveBeenCalledWith("/me");
});
