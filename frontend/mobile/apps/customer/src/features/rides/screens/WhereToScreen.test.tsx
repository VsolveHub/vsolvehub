import { fireEvent, render, waitFor } from "@testing-library/react-native";

import { WhereToScreen } from "./WhereToScreen";

let mockAvailability: Record<string, unknown> | undefined;

jest.mock("expo-router", () => ({ useRouter: () => ({ back: jest.fn(), push: jest.fn() }) }));
jest.mock("expo-location", () => ({
  Accuracy: { Balanced: 3 },
  requestForegroundPermissionsAsync: async () => ({ status: "granted" }),
  getCurrentPositionAsync: async () => ({ coords: { latitude: 17.44, longitude: 78.35 } }),
}));
jest.mock("react-native-maps", () => ({ __esModule: true, default: () => null, Marker: () => null }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("@vsolve/mobile-core", () => ({
  usePlaceSearch: () => ({ data: undefined, isFetching: false, isError: false }),
  useReverseGeocode: () => ({ mutate: jest.fn() }),
}));
jest.mock("@vsolve/query/native", () => ({ describeError: () => ({ message: "error" }) }));
jest.mock("../LaterSheet", () => ({ LaterSheet: () => null }));
jest.mock("../queries", () => ({ useAvailability: () => ({ data: mockAvailability }) }));

const BOOK_AHEAD = { min_minutes: 60, max_days: 7, step_minutes: 15 };

beforeEach(() => {
  mockAvailability = { vehicle_types: ["CAB"], book_ahead: BOOK_AHEAD };
});

describe("the Now / Later pill", () => {
  it("shows on the ride screen once the server says what can be booked here", async () => {
    const view = await render(<WhereToScreen />);

    await waitFor(() => expect(view.getByLabelText("Choose when")).toBeTruthy());
    expect(view.getByText("Now")).toBeTruthy();
    await fireEvent.press(view.getByLabelText("Choose when"));
  });

  it("is not on Pick up & Drop", async () => {
    const view = await render(<WhereToScreen kind="PARCEL" />);

    expect(view.queryByLabelText("Choose when")).toBeNull();
  });

  it("is not shown where no ride runs", async () => {
    mockAvailability = { vehicle_types: [], book_ahead: BOOK_AHEAD };

    const view = await render(<WhereToScreen />);

    expect(view.queryByLabelText("Choose when")).toBeNull();
  });
});
