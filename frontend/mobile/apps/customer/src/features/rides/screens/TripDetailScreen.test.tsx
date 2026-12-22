import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render } from "@testing-library/react-native";
import { Linking } from "react-native";

import { TripDetailScreen } from "./TripDetailScreen";

const mockPush = jest.fn();
let mockRide: Record<string, unknown>;

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush }),
  useLocalSearchParams: () => ({ rideId: "ride-1" }),
}));
jest.mock("expo-image", () => ({ Image: () => null }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("./RideMap", () => ({ RideMap: () => null }));
jest.mock("./ride-parts", () => {
  const { Text } = jest.requireActual("react-native");
  const React = jest.requireActual("react");
  return {
    ...jest.requireActual("./ride-parts"),
    ReviewSheet: () => React.createElement(Text, null, "review sheet"),
  };
});
jest.mock("../queries", () => ({
  rideKey: (id: string) => ["rides", "ride", id],
  useRide: () => ({ isPending: false, isError: false, data: mockRide, refetch: jest.fn() }),
}));

function ride(extra: Record<string, unknown> = {}) {
  return {
    id: "1234abcd-ride",
    kind: "RIDE",
    state: "COMPLETED",
    vehicle_type: "BIKE",
    pickup: { latitude: "9.48", longitude: "76.34", address: "Alappuzha beach" },
    drop: { latitude: "9.50", longitude: "76.34", address: "Boat jetty" },
    route_polyline: "",
    created_at: "2026-11-11T09:50:00Z",
    started_at: "2026-11-11T10:00:00Z",
    completed_at: "2026-11-11T10:20:00Z",
    fare_paise: 4000,
    final_fare_paise: 4300,
    my_rating: null,
    cancelled_by: "",
    fare_lines: [
      { code: "FARE", text: "Trip fare", amount_paise: 4000 },
      { code: "WAIT", text: "Waiting", amount_paise: 300 },
    ],
    captain: {
      name: "Ravi Kumar",
      photo_url: null,
      rating: 4.6,
      vehicle: { vehicle_type: "BIKE", registration_number: "0001", make_model: "Honda Shine", colour: "Black" },
    },
    ...extra,
  };
}

function renderDetail() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <TripDetailScreen />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mockPush.mockClear();
  mockRide = ride();
});

test("shows the route, captain, plate ending and the fare line by line", async () => {
  const view = await renderDetail();

  expect(view.getByText("Alappuzha beach")).toBeTruthy();
  expect(view.getByText("Boat jetty")).toBeTruthy();
  expect(view.getByText("Ravi Kumar")).toBeTruthy();
  expect(view.getByText("Plate ending 0001")).toBeTruthy();
  expect(view.getByText("Trip fare")).toBeTruthy();
  expect(view.getByText("Waiting")).toBeTruthy();
  expect(view.getByText("₹43")).toBeTruthy();
  expect(view.getByText("Cash or UPI to your captain")).toBeTruthy();
});

test("a ride not yet rated offers Rate now, which opens the review sheet", async () => {
  const view = await renderDetail();

  expect(view.queryByText("review sheet")).toBeNull();
  await fireEvent.press(view.getByText("Rate Ravi now"));

  expect(view.getByText("review sheet")).toBeTruthy();
});

test("a rated ride shows the stars instead", async () => {
  mockRide = ride({ my_rating: 4 });
  const view = await renderDetail();

  expect(view.getByLabelText("You rated 4 stars")).toBeTruthy();
  expect(view.queryByText("Rate Ravi now")).toBeNull();
});

test("Book again starts the same trip with the same vehicle", async () => {
  const view = await renderDetail();

  await fireEvent.press(view.getByText("Book again"));

  expect(mockPush).toHaveBeenCalledWith({
    pathname: "/rides/choose-ride",
    params: {
      pickupLat: "9.48",
      pickupLng: "76.34",
      pickupLabel: "Alappuzha beach",
      dropLat: "9.50",
      dropLng: "76.34",
      dropLabel: "Boat jetty",
      vehicle: "BIKE",
    },
  });
});

test("a parcel books again as a parcel", async () => {
  mockRide = ride({ kind: "PARCEL", parcel: { payer: "SENDER" } });
  const view = await renderDetail();

  await fireEvent.press(view.getByText("Book again"));

  expect(mockPush.mock.calls[0][0].pathname).toBe("/rides/parcel/choose");
  expect(mockPush.mock.calls[0][0].params.vehicle).toBeUndefined();
});

test("Get help opens the support chat with the ride's date and number, not its addresses", async () => {
  const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
  const view = await renderDetail();

  await fireEvent.press(view.getByText("Get help"));

  const url = decodeURIComponent(String(open.mock.calls[0][0]));
  expect(url).toContain("ref 1234abcd");
  expect(url).not.toContain("Alappuzha");
});

test("a cancelled ride has no rating and says who cancelled", async () => {
  mockRide = ride({ state: "CANCELLED", cancelled_by: "RIDER", captain: null });
  const view = await renderDetail();

  expect(view.getByText("Booking cancelled")).toBeTruthy();
  expect(view.queryByText(/Rate .* now/)).toBeNull();
});
