import { fireEvent, render } from "@testing-library/react-native";

import { RideHistoryScreen } from "./RideHistoryScreen";

const mockPush = jest.fn();
let mockHistory: Record<string, unknown>;
let mockBooked: Record<string, unknown> = { data: { results: [] } };

jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock("../queries", () => ({ useRideHistory: () => mockHistory, useBookedRides: () => mockBooked }));

const ROW = {
  id: "ride-1",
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
};

test("lists past rides with the final fare, and a tap opens the ride", async () => {
  mockHistory = { isPending: false, isError: false, isRefetching: false, data: { results: [ROW] } };
  const view = await render(<RideHistoryScreen />);

  expect(view.getByText("Bike · Completed")).toBeTruthy();
  expect(view.getByText("₹43")).toBeTruthy();
  await fireEvent.press(view.getByText("Alappuzha beach → Boat jetty"));

  expect(mockPush).toHaveBeenCalledWith({
    pathname: "/rides/ride/[rideId]",
    params: { rideId: "ride-1", from: "history" },
  });
});

test("says so when there are no rides yet", async () => {
  mockHistory = { isPending: false, isError: false, isRefetching: false, data: { results: [] } };
  expect((await render(<RideHistoryScreen />)).getByText("No rides yet")).toBeTruthy();
});

test("shows trips booked for later on top, with their pickup time", async () => {
  mockHistory = { isPending: false, isError: false, isRefetching: false, data: { results: [ROW] } };
  const pickupAt = new Date(2026, 10, 29, 5, 45).toISOString();
  mockBooked = {
    data: { results: [{ ...ROW, id: "b-1", state: "BOOKED", vehicle_type: "CAB", pickup_at: pickupAt, final_fare_paise: null }] },
  };

  const view = await render(<RideHistoryScreen />);

  expect(view.getByText("Booked")).toBeTruthy();
  expect(view.getByText("Cab · Booked · Sun 29 · 5:45 AM")).toBeTruthy();
  expect(view.getByText("Bike · Completed")).toBeTruthy();
});

test("has no Booked section without booked trips", async () => {
  mockHistory = { isPending: false, isError: false, isRefetching: false, data: { results: [ROW] } };
  mockBooked = { data: { results: [] } };

  const view = await render(<RideHistoryScreen />);

  expect(view.queryByText("Booked")).toBeNull();
});
