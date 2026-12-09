import { fireEvent, render } from "@testing-library/react-native";

import { RideOrParcelScreen } from "./RideOrParcelScreen";

const mockPush = jest.fn();
const ALL = { rides: true, parcel: true, rental: true, outstation: true };
const NONE = { rides: false, parcel: false, rental: false, outstation: false };
let mockAvailability = ALL;

jest.mock("../use-home-availability", () => ({ useHomeAvailability: () => mockAvailability }));
jest.mock("@vsolve/mobile-core", () => ({
  useAuthStore: (select: (state: { status: string }) => unknown) => select({ status: "signedIn" }),
}));
jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush }) }));

beforeEach(() => {
  mockPush.mockClear();
  mockAvailability = ALL;
});

test("offers Ride, Parcel, Rental and Outstation, each opening its own booking", async () => {
  const view = await render(<RideOrParcelScreen />);

  expect(view.getByText("Bike · Auto · Cab")).toBeTruthy();
  expect(view.getByText("Send or get a parcel · Bike or Auto")).toBeTruthy();

  await fireEvent.press(view.getByLabelText("Book a ride"));
  expect(mockPush).toHaveBeenLastCalledWith("/rides");
  await fireEvent.press(view.getByLabelText("Send a parcel"));
  expect(mockPush).toHaveBeenLastCalledWith("/rides/parcel");
  await fireEvent.press(view.getByLabelText("Book a rental"));
  expect(mockPush).toHaveBeenLastCalledWith("/rides?tab=RENTAL");
  await fireEvent.press(view.getByLabelText("Book an outstation trip"));
  expect(mockPush).toHaveBeenLastCalledWith("/rides?tab=OUTSTATION");
});

test("shows only what the server says can be booked here (D21)", async () => {
  mockAvailability = { rides: true, parcel: false, rental: false, outstation: true };

  const view = await render(<RideOrParcelScreen />);

  expect(view.getByLabelText("Book a ride")).toBeTruthy();
  expect(view.getByLabelText("Book an outstation trip")).toBeTruthy();
  expect(view.queryByLabelText("Send a parcel")).toBeNull();
  expect(view.queryByLabelText("Book a rental")).toBeNull();
});

test("says so honestly where nothing can be booked", async () => {
  mockAvailability = NONE;

  const view = await render(<RideOrParcelScreen />);

  expect(view.getByText("Pick up & Drop isn't available here yet")).toBeTruthy();
  expect(view.queryByLabelText("Book a ride")).toBeNull();
});
