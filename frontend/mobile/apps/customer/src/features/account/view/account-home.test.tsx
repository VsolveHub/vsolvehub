import { fireEvent, render } from "@testing-library/react-native";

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
jest.mock("@/lib/responsive", () => ({ useIsDesktop: () => false }));
jest.mock("./logout-button", () => ({ LogoutButton: () => null }));

beforeEach(() => {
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
