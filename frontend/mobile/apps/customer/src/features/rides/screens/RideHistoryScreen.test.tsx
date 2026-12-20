import { fireEvent, render } from "@testing-library/react-native";

import { RideHistoryScreen } from "./RideHistoryScreen";

const mockPush = jest.fn();
let mockHistory: Record<string, unknown>;
let mockBooked: Record<string, unknown> = { data: { results: [] } };

jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock("react-native-maps", () => {
  const { View } = jest.requireActual("react-native");
  return { __esModule: true, default: View, Marker: View, Polyline: View };
});
jest.mock("../queries", () => ({ useRideHistory: () => mockHistory, useBookedRides: () => mockBooked }));

const ROUTE = "_p~iF~ps|U_ulLnnqC_mqNvxq`@";
const CAPTAIN = {
  name: "Ravi",
  photo_url: null,
  vehicle: { vehicle_type: "BIKE", make_model: "Honda Shine", colour: "Black", plate_last4: "0001" },
};
const ROW = {
  id: "ride-1",
  kind: "RIDE",
  state: "COMPLETED",
  vehicle_type: "BIKE",
  pickup_address: "Alappuzha beach",
  drop_address: "Boat jetty",
  fare_paise: 4000,
  final_fare_paise: 4300,
  payment_status: "COLLECTED",
  created_at: "2026-11-11T10:00:00Z",
  completed_at: "2026-11-11T10:20:00Z",
  cancelled_by: "",
  captain: CAPTAIN,
  my_rating: 5,
  distance_m: 4200,
  duration_s: 900,
  route_polyline: ROUTE,
};

function past(rows: unknown[] = [ROW]) {
  mockHistory = { isPending: false, isError: false, isRefetching: false, refetch: jest.fn(), data: { results: rows } };
}

beforeEach(() => {
  mockPush.mockClear();
  mockBooked = { data: { results: [] } };
});

test("Past shows each ride's vehicle, captain, fare and status", async () => {
  past();
  const view = await render(<RideHistoryScreen />);

  expect(view.getByText("Bike")).toBeTruthy();
  expect(view.getByText("Completed")).toBeTruthy();
  expect(view.getByText(/· Ravi$/)).toBeTruthy();
  expect(view.getByText("₹43")).toBeTruthy();
});

test("a finished ride opens its trip detail", async () => {
  past();
  const view = await render(<RideHistoryScreen />);

  await fireEvent.press(view.getByText("Alappuzha beach → Boat jetty"));

  expect(mockPush).toHaveBeenCalledWith({ pathname: "/rides/trip/[rideId]", params: { rideId: "ride-1" } });
});

test("a ride still going opens the live ride screen", async () => {
  past([{ ...ROW, state: "IN_TRIP", final_fare_paise: null }]);
  const view = await render(<RideHistoryScreen />);

  await fireEvent.press(view.getByText("Alappuzha beach → Boat jetty"));

  expect(mockPush).toHaveBeenCalledWith({
    pathname: "/rides/ride/[rideId]",
    params: { rideId: "ride-1", from: "history" },
  });
});

test("cancelled and no-captain rides say so", async () => {
  past([
    { ...ROW, id: "r-2", state: "CANCELLED", captain: null },
    { ...ROW, id: "r-3", state: "NO_CAPTAIN_FOUND", captain: null },
  ]);
  const view = await render(<RideHistoryScreen />);

  expect(view.getByText("Cancelled")).toBeTruthy();
  expect(view.getByText("No captain")).toBeTruthy();
});

test("a parcel is Pick up & Drop, and Delivered where a ride is Completed", async () => {
  past([{ ...ROW, kind: "PARCEL" }]);
  const view = await render(<RideHistoryScreen />);

  expect(view.getByText("Pick up & Drop")).toBeTruthy();
  expect(view.getByText("Delivered")).toBeTruthy();
});

test("says so when there are no rides yet", async () => {
  past([]);
  expect((await render(<RideHistoryScreen />)).getByText("No rides yet")).toBeTruthy();
});

test("Upcoming lists trips booked for later with their pickup time, not under Past", async () => {
  const pickupAt = new Date(2026, 10, 29, 5, 45).toISOString();
  const bookedRow = { ...ROW, id: "b-1", state: "BOOKED", vehicle_type: "CAB", pickup_at: pickupAt, final_fare_paise: null, captain: null };
  past([ROW, bookedRow]);
  mockBooked = { data: { results: [bookedRow] } };
  const view = await render(<RideHistoryScreen />);

  expect(view.queryByText("Cab")).toBeNull();
  await fireEvent.press(view.getByText("Upcoming · 1"));

  expect(view.getByText("Cab")).toBeTruthy();
  expect(view.getByText("Booked")).toBeTruthy();
  expect(view.getByText("Sun 29 · 5:45 AM")).toBeTruthy();
});

test("Upcoming is empty without booked trips", async () => {
  past();
  const view = await render(<RideHistoryScreen />);

  await fireEvent.press(view.getByText("Upcoming"));

  expect(view.getByText("No upcoming trips")).toBeTruthy();
});
