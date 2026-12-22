import { fireEvent, render } from "@testing-library/react-native";
import type { ReactNode } from "react";

import { tripTime } from "../later";
import { RideHistoryScreen } from "./RideHistoryScreen";

const mockPush = jest.fn();
const mockDismissTo = jest.fn();
let mockHeaderRight: (() => ReactNode) | undefined;
let mockHistory: Record<string, unknown>;
let mockBooked: Record<string, unknown> = { data: { results: [] } };

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush, dismissTo: mockDismissTo }),
  Stack: {
    Screen: ({ options }: { options: { headerRight?: () => ReactNode } }) => {
      mockHeaderRight = options.headerRight;
      return null;
    },
  },
}));
jest.mock("react-native-maps", () => {
  const { View } = jest.requireActual("react-native");
  return { __esModule: true, default: View, Marker: View, Polyline: View };
});
jest.mock("../queries", () => ({
  ...jest.requireActual("../queries"),
  useRideHistory: () => mockHistory,
  useBookedRides: () => mockBooked,
}));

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
  pickup_at: null,
  rental_hours: null,
  captain: CAPTAIN,
  my_rating: 5,
  distance_m: 4200,
  duration_s: 900,
  route_polyline: ROUTE,
};

const historyRefetch = jest.fn();
const bookedRefetch = jest.fn();

function past(rows: unknown[] = [ROW]) {
  mockHistory = { isPending: false, isError: false, isRefetching: false, refetch: historyRefetch, data: { results: rows } };
}

beforeEach(() => {
  for (const fn of [mockPush, mockDismissTo, historyRefetch, bookedRefetch]) fn.mockClear();
  mockHeaderRight = undefined;
  mockBooked = { data: { results: [] }, refetch: bookedRefetch };
});

describe("Past", () => {
  it("is the tab that opens, with each trip's vehicle, time and captain, fare, route and state", async () => {
    past();
    const view = await render(<RideHistoryScreen />);

    expect(view.getByLabelText("Past").props.accessibilityState.selected).toBe(true);
    expect(view.getByText("Bike")).toBeTruthy();
    expect(view.getByText(/· Ravi$/)).toBeTruthy();
    // When it ended, as the trip page writes it.
    expect(view.getByText(`${tripTime(new Date("2026-11-11T10:20:00Z"), new Date())} · Ravi`)).toBeTruthy();
    expect(view.getByText("₹43")).toBeTruthy();
    expect(view.getByText("Alappuzha beach")).toBeTruthy();
    expect(view.getByText("Boat jetty")).toBeTruthy();
    expect(view.getByText("Trip complete")).toBeTruthy();
  });

  it("opens a finished trip's detail", async () => {
    past();
    const view = await render(<RideHistoryScreen />);

    await fireEvent.press(view.getByText("Alappuzha beach"));

    expect(mockPush).toHaveBeenCalledWith({ pathname: "/rides/trip/[rideId]", params: { rideId: "ride-1" } });
  });

  it("says how each trip ended, in the preview's words", async () => {
    past([
      { ...ROW, id: "r-2", state: "CANCELLED", captain: null },
      { ...ROW, id: "r-3", state: "NO_CAPTAIN_FOUND", captain: null },
      { ...ROW, id: "r-4", kind: "PARCEL", state: "RETURNED" },
    ]);
    const view = await render(<RideHistoryScreen />);

    expect(view.getByText("Booking cancelled")).toBeTruthy();
    expect(view.getByText("No captain nearby")).toBeTruthy();
    expect(view.getByText("Parcel returned")).toBeTruthy();
  });

  it("names a parcel by its vehicle, and says it was delivered", async () => {
    past([{ ...ROW, kind: "PARCEL" }]);
    const view = await render(<RideHistoryScreen />);

    expect(view.getByText("Parcel · Bike")).toBeTruthy();
    expect(view.getByText("Parcel delivered")).toBeTruthy();
  });

  it("shows a rental's package where the drop would be", async () => {
    past([{ ...ROW, kind: "RENTAL", vehicle_type: "CAB", drop_address: "", rental_hours: 4 }]);
    const view = await render(<RideHistoryScreen />);

    expect(view.getByText("Pickup only · 4 h package")).toBeTruthy();
  });

  it("draws the Tempo Traveller with its icon, as it has no picture yet", async () => {
    past([{ ...ROW, kind: "OUTSTATION", vehicle_type: "TEMPO" }]);
    const view = await render(<RideHistoryScreen />);

    expect(view.getByText("Tempo Traveller")).toBeTruthy();
  });

  it("says so when there are no finished trips, and offers to plan a ride", async () => {
    past([]);
    const view = await render(<RideHistoryScreen />);

    expect(view.getByText("No past trips")).toBeTruthy();
    expect(view.getByText("Your finished trips will appear here.")).toBeTruthy();
    await fireEvent.press(view.getByText("Plan a ride"));

    // The Pick up & Drop home, not the search screen at /rides.
    expect(mockDismissTo).toHaveBeenCalledWith({ pathname: "/rides/start", params: { tab: "RIDE" } });
  });
});

describe("the trip going now (V8)", () => {
  it("is pinned on top as Active, not listed under Past, and opens the live screen", async () => {
    past([ROW, { ...ROW, id: "ride-2", state: "CAPTAIN_ASSIGNED", final_fare_paise: null }]);
    const view = await render(<RideHistoryScreen />);

    expect(view.getByText("Active · Bike")).toBeTruthy();
    expect(view.getByText("Captain on the way")).toBeTruthy();
    expect(view.getAllByText("Alappuzha beach")).toHaveLength(1); // only the finished trip's card

    await fireEvent.press(view.getByText("Captain on the way"));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: "/rides/ride/[rideId]",
      params: { rideId: "ride-2", from: "history" },
    });
  });

  it("says a parcel is picked up while it is on its way", async () => {
    past([{ ...ROW, kind: "PARCEL", state: "IN_TRIP", final_fare_paise: null }]);
    const view = await render(<RideHistoryScreen />);

    expect(view.getByText("Active · Parcel")).toBeTruthy();
    expect(view.getByText("Parcel picked up")).toBeTruthy();
  });

  it("is not there when nothing is going", async () => {
    past();
    const view = await render(<RideHistoryScreen />);

    expect(view.queryByText(/^Active ·/)).toBeNull();
  });
});

describe("Upcoming", () => {
  it("lists trips booked for later with their pickup time and count, not under Past", async () => {
    const pickupAt = new Date(2026, 10, 29, 5, 45).toISOString();
    const bookedRow = { ...ROW, id: "b-1", state: "BOOKED", vehicle_type: "CAB", pickup_at: pickupAt, final_fare_paise: null, captain: null };
    past([ROW, bookedRow]);
    mockBooked = { data: { results: [bookedRow] }, refetch: bookedRefetch };
    const view = await render(<RideHistoryScreen />);

    expect(view.queryByText("Cab")).toBeNull();
    expect(view.queryByText("Active · Cab")).toBeNull(); // booked is not going yet
    await fireEvent.press(view.getByLabelText("Upcoming, 1"));

    expect(view.getByText("Cab")).toBeTruthy();
    expect(view.getByText("Ride scheduled")).toBeTruthy();
    expect(view.getByText("Sun 29 · 5:45 AM")).toBeTruthy();
  });

  it("is empty without booked trips, and says how to get one", async () => {
    past();
    const view = await render(<RideHistoryScreen />);

    await fireEvent.press(view.getByLabelText("Upcoming, 0"));

    expect(view.getByText("No upcoming trips")).toBeTruthy();
    expect(view.getByText("Schedule a ride to see it here.")).toBeTruthy();
  });

  it("shows no count until the booked trips are loaded", async () => {
    past();
    mockBooked = { data: undefined, refetch: bookedRefetch };
    const view = await render(<RideHistoryScreen />);

    expect(view.getByLabelText("Upcoming")).toBeTruthy();
  });
});

describe("loading and refreshing", () => {
  it("refreshes both lists from the header", async () => {
    past();
    await render(<RideHistoryScreen />);
    const header = await render(<>{mockHeaderRight?.()}</>);

    await fireEvent.press(header.getByLabelText("Refresh bookings"));

    expect(historyRefetch).toHaveBeenCalled();
    expect(bookedRefetch).toHaveBeenCalled();
  });

  it("says so, with a retry, when the trips cannot be loaded", async () => {
    mockHistory = { isPending: false, isError: true, error: new Error("offline"), refetch: historyRefetch, data: undefined };
    const view = await render(<RideHistoryScreen />);

    expect(view.getByText("We couldn't load your rides")).toBeTruthy();
    await fireEvent.press(view.getByText("Try again"));
    expect(historyRefetch).toHaveBeenCalled();
  });
});
