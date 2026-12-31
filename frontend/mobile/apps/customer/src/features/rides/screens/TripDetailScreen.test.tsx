import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render } from "@testing-library/react-native";
import { Linking } from "react-native";

import { timeLabel, tripTime } from "../later";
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

/** A time as this page writes it, in the test machine's own time zone. */
/** A time on the route, as the page shows it under each place. */
function clock(iso: string): string {
  return timeLabel(new Date(iso));
}

function shown(iso: string): string {
  return tripTime(new Date(iso), new Date());
}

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
    cancel_reason: "",
    searching_again: false,
    parcel: null,
    fare_lines: [
      { code: "FARE", text: "Trip fare", amount_paise: 4000 },
      { code: "WAIT", text: "Waiting", amount_paise: 300 },
    ],
    captain: {
      name: "Ravi Kumar",
      photo_url: null,
      rating: 4.6,
      phone_number: null,
      vehicle: { vehicle_type: "BIKE", registration_number: "0001", make_model: "Honda Shine", colour: "Black" },
    },
    ...extra,
  };
}

function parcel(extra: Record<string, unknown> = {}) {
  return {
    payer: "SENDER",
    pickup: { name: "Asha Menon" },
    drop: { name: "Meera Nair" },
    arrived_at_drop_at: null,
    returned_at: null,
    return_fare_paise: null,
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

test("shows the route, captain, masked plate and the fare line by line", async () => {
  const view = await renderDetail();

  expect(view.getByText("Alappuzha beach")).toBeTruthy();
  expect(view.getByText("Boat jetty")).toBeTruthy();
  expect(view.getByText("Ravi Kumar")).toBeTruthy();
  expect(view.getByText("•••• 0001")).toBeTruthy();
  expect(view.getByText("Trip fare")).toBeTruthy();
  expect(view.getByText("Waiting")).toBeTruthy();
  expect(view.getByText("Total fare")).toBeTruthy();
  expect(view.getByText("₹43")).toBeTruthy();
  expect(view.getByText("Cash or UPI to your captain")).toBeTruthy();
});

test("shows each place as its name and one line, and the whole address on a tap (V27)", async () => {
  const pickup = "Alappuzha Beach Road, Near the Lighthouse, Alappuzha, Kerala 688001";
  mockRide = ride({ pickup: { latitude: "9.48", longitude: "76.34", address: pickup } });
  const view = await renderDetail();

  expect(view.getByText("Alappuzha Beach Road").props.numberOfLines).toBe(1);
  expect(view.getByText("Near the Lighthouse, Alappuzha, Kerala 688001").props.numberOfLines).toBe(1);
  // A screen reader hears the whole address, and when it was picked up.
  expect(view.getByLabelText(`${pickup}. Picked up ${clock("2026-11-11T10:00:00Z")}`)).toBeTruthy();

  await fireEvent.press(view.getByLabelText(`${pickup}. Picked up ${clock("2026-11-11T10:00:00Z")}`));
  expect(view.getByText("Near the Lighthouse, Alappuzha, Kerala 688001").props.numberOfLines).toBeUndefined();
});

test("names the trip with its status, when it was booked and the reference support gets", async () => {
  const view = await renderDetail();

  expect(view.getByText("Bike")).toBeTruthy();
  expect(view.getByText("Trip complete")).toBeTruthy();
  expect(view.getByText(`Booked ${shown("2026-11-11T09:50:00Z")} · #1234abcd`)).toBeTruthy();
});

test("shows when the trip began and when it ended, under each place", async () => {
  const view = await renderDetail();

  expect(view.getByText(`Picked up ${clock("2026-11-11T10:00:00Z")}`)).toBeTruthy();
  expect(view.getByText(`Dropped ${clock("2026-11-11T10:20:00Z")}`)).toBeTruthy();
});

test("a trip that never started shows no times", async () => {
  mockRide = ride({ state: "CANCELLED", cancelled_by: "OPERATIONS", started_at: null, completed_at: null });
  const view = await renderDetail();

  expect(view.queryByText(/^Picked up/)).toBeNull();
  expect(view.getByText("VSolve support cancelled this ride.")).toBeTruthy();
});

test("a trip stopped on the way shows when it began and makes up no end", async () => {
  mockRide = ride({ state: "CANCELLED", cancelled_by: "OPERATIONS", completed_at: null });
  const view = await renderDetail();

  expect(view.getByText(`Picked up ${clock("2026-11-11T10:00:00Z")}`)).toBeTruthy();
  expect(view.queryByText(/^Dropped/)).toBeNull();
});

test("a ride not yet rated offers Rate your captain, which opens the review sheet", async () => {
  const view = await renderDetail();

  expect(view.queryByText("review sheet")).toBeNull();
  await fireEvent.press(view.getByText("Rate your captain"));

  expect(view.getByText("review sheet")).toBeTruthy();
});

test("a rated ride shows the stars instead", async () => {
  mockRide = ride({ my_rating: 4 });
  const view = await renderDetail();

  expect(view.getByText("Your rating")).toBeTruthy();
  expect(view.getByLabelText("4 out of 5 stars")).toBeTruthy();
  expect(view.queryByText("Rate your captain")).toBeNull();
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

test("a parcel names itself, who sent it and who received it, and books again as a parcel", async () => {
  mockRide = ride({ kind: "PARCEL", parcel: parcel() });
  const view = await renderDetail();

  expect(view.getByText("Parcel · Bike")).toBeTruthy();
  expect(view.getByText("Parcel delivered")).toBeTruthy();
  expect(view.getByText("Sender")).toBeTruthy();
  expect(view.getByText("Asha Menon")).toBeTruthy();
  expect(view.getByText("Receiver")).toBeTruthy();
  expect(view.getByText("Meera Nair")).toBeTruthy();

  await fireEvent.press(view.getByText("Book again"));
  expect(mockPush.mock.calls[0][0].pathname).toBe("/rides/parcel/choose");
  expect(mockPush.mock.calls[0][0].params.vehicle).toBeUndefined();
});

test("a returned parcel says when it came back and asks for no rating", async () => {
  mockRide = ride({
    kind: "PARCEL",
    state: "RETURNED",
    completed_at: null,
    parcel: parcel({ returned_at: "2026-11-11T11:05:00Z" }),
  });
  const view = await renderDetail();

  expect(view.getByText("Parcel returned")).toBeTruthy();
  expect(view.getByText(`Returned ${clock("2026-11-11T11:05:00Z")}`)).toBeTruthy();
  expect(view.queryByText(/^Delivered/)).toBeNull();
  expect(view.queryByText("Rate your captain")).toBeNull();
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
  mockRide = ride({ state: "CANCELLED", cancelled_by: "RIDER", captain: null, started_at: null, completed_at: null });
  const view = await renderDetail();

  expect(view.getByText("Booking cancelled")).toBeTruthy();
  expect(view.getByText("You cancelled this ride.")).toBeTruthy();
  expect(view.queryByText("Rate your captain")).toBeNull();
});

test("a ride that found no captain says so", async () => {
  mockRide = ride({ state: "NO_CAPTAIN_FOUND", captain: null, started_at: null, completed_at: null });
  const view = await renderDetail();

  expect(view.getByText("No captain nearby")).toBeTruthy();
  expect(view.getByText("Every captain near you is busy right now.")).toBeTruthy();
});

test("a parcel the captain could not take says why", async () => {
  mockRide = ride({
    kind: "PARCEL",
    state: "CANCELLED",
    cancelled_by: "CAPTAIN",
    cancel_reason: "ITEM_NOT_ALLOWED",
    started_at: null,
    completed_at: null,
    parcel: parcel(),
  });
  const view = await renderDetail();

  expect(view.getByText("Parcel not taken")).toBeTruthy();
  expect(view.getByText(/doesn't follow the package guidelines/)).toBeTruthy();
  expect(view.queryByText("Rate your captain")).toBeNull();
});
