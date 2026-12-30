import { fireEvent, render } from "@testing-library/react-native";
import * as WebBrowser from "expo-web-browser";

import { AccountHome } from "./account-home";

const mockPush = jest.fn();
let mockPerson: Record<string, unknown>;

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush, replace: jest.fn(), back: jest.fn(), canGoBack: () => true }),
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("@/features/account/queries", () => ({
  useCustomerProfile: () => ({ data: mockPerson, isPending: false, isError: false, refetch: jest.fn() }),
}));
jest.mock("@/features/notifications/queries", () => ({
  useUnreadNotificationCount: () => ({ data: { unread: 0 } }),
}));
let mockDesktop = false;
jest.mock("@/lib/responsive", () => ({ useIsDesktop: () => mockDesktop }));
jest.mock("expo-web-browser", () => ({ openBrowserAsync: jest.fn() }));
jest.mock("expo-clipboard", () => ({ setStringAsync: jest.fn() }));
jest.mock("@vsolve/mobile-core", () => ({ webBaseUrl: () => "https://vsolvehub.com" }));
jest.mock("@/features/session/view/desktop-site-footer", () => ({ DesktopSiteFooter: () => null }));
jest.mock("./logout-button", () => ({ LogoutButton: () => null }));

beforeEach(() => {
  mockDesktop = false;
  jest.mocked(WebBrowser.openBrowserAsync).mockClear();
  mockPush.mockClear();
  mockPerson = {
    display_name: "Lakeview PG",
    full_name: "",
    phone_number: "+919900000044",
    email: "",
    date_joined: "2026-10-08T00:00:00Z",
  };
});

test("the card shows the name and mobile number, and a pencil that opens editing", async () => {
  const view = await render(<AccountHome />);

  expect(view.getByText("Lakeview PG")).toBeTruthy();
  expect(view.getByText("+91 99000 00044")).toBeTruthy();
  expect(view.getByText("LP")).toBeTruthy();
  expect(view.queryByText(/member since/i)).toBeNull();
  expect(view.queryByText("PERSONAL PROFILE")).toBeNull();
  expect(view.queryByText(/Manage your details/)).toBeNull();
  expect(view.queryByText("Edit")).toBeNull();

  await fireEvent.press(view.getByLabelText("Edit profile"));
  expect(mockPush).toHaveBeenCalledWith("/account/edit");
});

test.each([false, true])("opens each help and legal page in the browser (desktop=%s)", async (desktop) => {
  mockDesktop = desktop;
  const view = await render(<AccountHome />);
  const links = [
    ["Contact us", "/contact"],
    ["Terms & Conditions", "/terms"],
    ["Privacy Policy", "/privacy"],
    ["Cancellation & Refund Policy", "/refund-policy"],
    ["Legal & Policies", "/legal"],
  ];
  for (const [title, path] of links) {
    await fireEvent.press(view.getByText(title));
    expect(WebBrowser.openBrowserAsync).toHaveBeenLastCalledWith(`https://vsolvehub.com${path}`);
  }
  expect(WebBrowser.openBrowserAsync).toHaveBeenCalledTimes(links.length);
});

test("the menu leads to privacy, where the account can be deleted", async () => {
  const view = await render(<AccountHome />);

  expect(view.getByText("Your data, or delete your account")).toBeTruthy();
  await fireEvent.press(view.getByText("Privacy"));

  expect(mockPush).toHaveBeenCalledWith("/account/privacy");
});

test("without a name the number is the heading, shown once on the card", async () => {
  mockPerson = { ...mockPerson, display_name: "" };
  const view = await render(<AccountHome />);

  expect(view.getByText("+91 99000 00044")).toBeTruthy();
  expect(view.queryByText("LP")).toBeNull();
});

test("navigates to the full-screen notifications page when the bell is pressed", async () => {
  const view = await render(<AccountHome />);

  await fireEvent.press(view.getByLabelText("Notifications"));
  expect(mockPush).toHaveBeenCalledWith("/notifications");
});
