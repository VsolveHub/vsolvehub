import { fireEvent, render, waitFor } from "@testing-library/react-native";

import { WhereToScreen } from "./WhereToScreen";

let mockAvailability: Record<string, unknown> | undefined;
const mockPush = jest.fn();

jest.mock("expo-router", () => ({ useRouter: () => ({ back: jest.fn(), push: mockPush }) }));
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
const pack = (hours: number) => ({ hours, km: hours * 10, price_paise: hours * 20000 });

beforeEach(() => {
  mockPush.mockClear();
  mockAvailability = { vehicle_types: ["CAB"], rental: [], outstation: [], book_ahead: BOOK_AHEAD };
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
    mockAvailability = { vehicle_types: [], rental: [], outstation: [], book_ahead: BOOK_AHEAD };

    const view = await render(<WhereToScreen />);

    expect(view.queryByLabelText("Choose when")).toBeNull();
  });
});

describe("the Rental tab", () => {
  beforeEach(() => {
    mockAvailability = {
      vehicle_types: ["CAB"],
      rental: [{ vehicle_type: "CAB", packages: [pack(2), pack(4), pack(8)] }],
      outstation: [],
      book_ahead: BOOK_AHEAD,
    };
  });

  it("is not there where no rental runs", async () => {
    mockAvailability = { vehicle_types: ["CAB"], rental: [], outstation: [], book_ahead: BOOK_AHEAD };

    const view = await render(<WhereToScreen />);

    expect(view.queryByText("Rental")).toBeNull();
  });

  it("asks for a package instead of a destination, starting on 4 h", async () => {
    const view = await render(<WhereToScreen />);

    await fireEvent.press(view.getByText("Rental"));

    expect(view.queryByLabelText("Where to?")).toBeNull();
    expect(view.getByLabelText("2 hours, 20 km")).toBeTruthy();
    expect(view.getByLabelText("4 hours, 40 km").props.accessibilityState).toEqual({ checked: true });
  });

  it("goes on with the pickup and the chosen package only", async () => {
    const view = await render(<WhereToScreen />);
    await fireEvent.press(view.getByText("Rental"));
    await fireEvent.press(view.getByLabelText("8 hours, 80 km"));

    await waitFor(() => expect(view.getByLabelText("Continue")).toBeTruthy());
    await fireEvent.press(view.getByLabelText("Continue"));

    const [target] = mockPush.mock.calls[0] ?? [];
    expect(target.pathname).toBe("/rides/choose-ride");
    expect(target.params.rentalHours).toBe("8");
    expect(target.params.dropLat).toBeUndefined();
  });
});
