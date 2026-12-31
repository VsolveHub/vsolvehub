import { ApiRequestError } from "@vsolve/api-client";
import { fireEvent, render } from "@testing-library/react-native";

import { PrivacyScreen } from "./privacy-screen";

const mockPush = jest.fn();
let mockRequests: Record<string, unknown>[];
let mockError: unknown;

jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock("react-native-safe-area-context", () => ({
  ...jest.requireActual("react-native-safe-area-context"),
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("@vsolve/mobile-core", () => ({
  ...jest.requireActual("@vsolve/mobile-core"),
  useMobileLogout: () => jest.fn(),
}));
jest.mock("@/features/account/queries", () => ({
  isRequestOpen: (item: { status: string }) => ["RECEIVED", "IN_REVIEW"].includes(item.status),
  usePrivacyRequests: () => ({ data: mockRequests, isPending: false, isError: false, refetch: jest.fn() }),
  useCreatePrivacyRequest: () => ({
    mutateAsync: jest.fn(),
    reset: jest.fn(),
    isPending: false,
    isError: mockError !== null,
    error: mockError,
  }),
}));

beforeEach(() => {
  mockPush.mockClear();
  mockRequests = [];
  mockError = null;
});

test("a pending deletion shows when the account will go", async () => {
  mockRequests = [
    {
      id: "pr-1",
      kind: "ERASURE",
      status: "RECEIVED",
      requested_at: "2026-11-18T06:30:00Z",
      scheduled_for: "2026-12-18T06:30:00Z",
      completed_at: null,
    },
  ];
  // Embedded: the sections without the page chrome.
  const view = await render(<PrivacyScreen embedded />);

  expect(view.getByText("Your account will be deleted on or after 18 Dec 2026.")).toBeTruthy();
});

test("open work refuses the deletion and offers the bookings", async () => {
  mockError = new ApiRequestError(409, {
    code: "account_deletion_open_work",
    message: "Open work",
    retryable: false,
    details: null,
    request_id: null,
  });
  const view = await render(<PrivacyScreen embedded />);

  // The first "Delete my account" is the card's title, the second its button.
  await fireEvent.press(view.getAllByText("Delete my account")[1]!);
  expect(view.getByText(/bookings or projects that are still open/i)).toBeTruthy();
  await fireEvent.press(view.getByText("View my bookings"));

  expect(mockPush).toHaveBeenCalledWith("/activity");
});
