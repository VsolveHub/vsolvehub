import { ToastProvider } from "@vsolve/mobile-ui";
import { fireEvent, render } from "@testing-library/react-native";

import { PrivateFormScreen } from "./private-form";
import { resetOutstation, useOutstation } from "./store";

const mockPush = jest.fn();
let mockOutstation: string[] = [];

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush, back: jest.fn(), replace: jest.fn(), canGoBack: () => true }),
  useLocalSearchParams: () => ({}),
}));
jest.mock("expo-image", () => ({ Image: () => null }));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: ({ children }: { children: unknown }) => children }));
jest.mock("@vsolve/mobile-core", () => ({
  PlaceSearch: () => null,
  getCurrentPosition: jest.fn(),
  useAuthStore: (select: (state: { status: string }) => unknown) => select({ status: "signedIn" }),
}));
jest.mock("@/features/addresses/queries", () => ({
  useAddresses: () => ({ data: [] }),
  useReverseGeocode: () => ({ mutateAsync: jest.fn() }),
}));
jest.mock("@/features/addresses/view/location-picker", () => ({ LocationPicker: () => null }));
jest.mock("@/features/rides/queries", () => ({
  isOpenRide: () => false,
  useAvailability: () => ({ data: { outstation: mockOutstation, book_ahead: { min_minutes: 60, max_days: 7, step_minutes: 15 } } }),
  useBookedRides: () => ({ data: undefined }),
  useRideHistory: () => ({ data: undefined }),
}));
const mockEnd = (town: string, latitude: number, longitude: number) => ({ town, meeting_point: "Bus stand", latitude, longitude });
jest.mock("./api", () => ({
  useSignedIn: () => true,
  useSharedBookings: () => ({ data: undefined }),
  useSharedHome: () => ({
    data: { open: true, popular_routes: [{ start: mockEnd("Warangal", 17.97, 79.59), end: mockEnd("Vijayawada", 16.51, 80.63) }] },
  }),
}));

beforeEach(() => {
  mockPush.mockClear();
  mockOutstation = [];
  resetOutstation();
  useOutstation.setState({
    mode: "private",
    from: { name: "Hyderabad", address: "Hyderabad", latitude: 17.385044, longitude: 78.486671 },
    to: { name: "Kodad", address: "Kodad", latitude: 16.998, longitude: 79.965 },
  });
});

test("only a pickup outstation doesn't serve asks for another one", async () => {
  const view = await render(<PrivateFormScreen />, { wrapper: ToastProvider });

  expect(view.getByText(/Outstation isn’t available from this pickup yet/)).toBeTruthy();
  expect(view.queryByText("Choose your car")).toBeNull();

  await fireEvent.press(view.getByText("Change pickup"));
  expect(view.getByText("Where are you leaving from?")).toBeTruthy();
});

test("a served pickup goes on to the cars", async () => {
  mockOutstation = ["CAB"];
  const view = await render(<PrivateFormScreen />, { wrapper: ToastProvider });

  expect(view.queryByText("Change pickup")).toBeNull();
  await fireEvent.press(view.getByText("Choose your car"));
  expect(mockPush).toHaveBeenCalledTimes(1);
});
