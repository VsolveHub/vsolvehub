import { fireEvent, render } from "@testing-library/react-native";

import { CancelSection } from "./cancel-section";

const mockMutate = jest.fn();
let mockLive: { data: unknown; isPending: boolean };

jest.mock("../cancellation-queries", () => ({
  useLiveCancellation: () => mockLive,
  useCancelRequirement: () => ({
    mutate: mockMutate,
    reset: jest.fn(),
    isPending: false,
    isError: false,
    error: null,
  }),
}));
jest.mock("react-native-safe-area-context", () => ({
  ...jest.requireActual("react-native-safe-area-context"),
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaProvider: ({ children }: { children: unknown }) => children,
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockLive = { data: null, isPending: false };
});

describe("CancelSection", () => {
  it("cancels only after the confirmation", async () => {
    const screen = await render(<CancelSection requirementId="r1" subject="request" />);

    await fireEvent.press(screen.getByText("Cancel request"));
    expect(mockMutate).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByText("Yes, cancel request"));
    expect(mockMutate).toHaveBeenCalledTimes(1);
  });

  it("shows where a sent cancellation stands, with no second button", async () => {
    mockLive = { data: { status: "DISPUTED", actor_role: "CUSTOMER" }, isPending: false };
    const screen = await render(<CancelSection requirementId="r1" subject="project" />);

    expect(screen.getByText(/Our team is reviewing the cancellation/)).toBeTruthy();
    expect(screen.queryByText("Cancel project")).toBeNull();
  });
});
