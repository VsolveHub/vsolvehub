import { fireEvent, render, waitFor } from "@testing-library/react-native";

import { AccessibilityInfo } from "react-native";

import { canRiderCancel, etaText, rideStage, shareTripText } from "../ride-stage";
import { ConfirmProvider } from "@vsolve/mobile-ui";

import { RideScreen } from "./RideScreen";

const mockReplace = jest.fn();
const mockPush = jest.fn();
const mockBack = jest.fn();
const mockDismissTo = jest.fn();
let mockCanGoBack = true;
let mockFrom: { from?: string } = {};
const mockCancel = jest.fn();
const mockRate = jest.fn();
const mockSos = jest.fn();
let mockRide: Record<string, unknown>;

jest.mock("lottie-react-native", () => {
  const { View } = jest.requireActual("react-native");
  return { __esModule: true, default: () => <View testID="trip-tick" /> };
});
jest.mock("expo-router", () => ({
  useRouter: () => ({ replace: mockReplace, push: mockPush, back: mockBack, dismissTo: mockDismissTo, canGoBack: () => mockCanGoBack }),
  useLocalSearchParams: () => ({ rideId: "ride-1", ...mockFrom }),
  // Runs as an effect, as the page is in view throughout a test.
  useFocusEffect: (effect: () => void | (() => void)) => jest.requireActual("react").useEffect(effect, [effect]),
  Stack: { Screen: () => null },
}));
jest.mock("react-native-maps", () => {
  const { Component } = jest.requireActual("react");
  const { View } = jest.requireActual("react-native");
  class MockMap extends Component<{ children?: unknown }> {
    fitToCoordinates() {}
    render() {
      return this.props.children ?? null;
    }
  }
  return { __esModule: true, default: MockMap, Marker: View, Polyline: View, Circle: View };
});
jest.mock("react-native-safe-area-context", () => ({
  ...jest.requireActual("react-native-safe-area-context"),
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("expo-location", () => ({ getForegroundPermissionsAsync: async () => ({ granted: false }) }));
jest.mock("../queries", () => ({
  cancelRide: (...args: unknown[]) => mockCancel(...args),
  rateCaptain: (...args: unknown[]) => mockRate(...args),
  raiseRiderSos: (...args: unknown[]) => mockSos(...args),
  rideKey: (id: string) => ["rides", "ride", id],
  useAvailability: () => ({ data: undefined }),
  useRide: () => ({ isPending: false, isError: false, data: mockRide, refetch: jest.fn() }),
}));

const CAPTAIN = {
  name: "Ravi",
  photo_url: null,
  rating: 4.6,
  phone_number: "+919000077701",
  vehicle: { vehicle_type: "BIKE", registration_number: "TS09TC0001", make_model: "Honda Shine", colour: "White" },
  position: null,
  eta_s: null,
};

function ride(state: string, extra: Record<string, unknown> = {}) {
  return {
    id: "ride-1",
    state,
    vehicle_type: "BIKE",
    pickup: { latitude: "9.48", longitude: "76.34", address: "Alappuzha beach" },
    drop: { latitude: "9.50", longitude: "76.34", address: "Boat jetty" },
    route_polyline: "",
    emergency_number: "112",
    my_rating: null,
    fare_paise: 4000,
    final_fare_paise: null,
    captain: null,
    otp: null,
    searching_again: false,
    cancelled_by: "",
    ...extra,
  };
}

async function renderRide() {
  const { QueryClient, QueryClientProvider } = jest.requireActual("@tanstack/react-query");
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false, gcTime: Infinity }, queries: { gcTime: Infinity } },
  });
  return render(
    <QueryClientProvider client={client}>
      <ConfirmProvider>
        <RideScreen />
      </ConfirmProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  jest.spyOn(AccessibilityInfo, "isReduceMotionEnabled").mockResolvedValue(false);
  mockReplace.mockClear();
  mockPush.mockClear();
  mockBack.mockClear();
  mockDismissTo.mockClear();
  mockCanGoBack = true;
  mockFrom = {};
  mockCancel.mockReset();
  mockRate.mockReset();
  mockSos.mockReset();
  mockRide = ride("SEARCHING");
});

describe("ride stages", () => {
  it("follow the ride state, and the rider can cancel only before the trip", () => {
    expect(rideStage("SEARCHING")).toBe("searching");
    expect(rideStage("NO_CAPTAIN_FOUND")).toBe("no_captain");
    expect(rideStage("COMPLETED")).toBe("pay");
    expect(canRiderCancel("arrived")).toBe(true);
    expect(canRiderCancel("in_trip")).toBe(false);
  });

  it("say the ETA only when the server knows it", () => {
    expect(etaText(240)).toBe("Arriving in about 4 min");
    expect(etaText(null)).toBeNull();
  });

  it("share the captain's first name, the vehicle, pickup and drop", () => {
    const text = shareTripText({ ...ride("IN_TRIP"), captain: { ...CAPTAIN, name: "Ravi Kumar" } });
    expect(text).toContain("Captain: Ravi\n");
    expect(text).toContain("TS09TC0001 (Honda Shine, White)");
    expect(text).toContain("From: Alappuzha beach");
    expect(text).toContain("To: Boat jetty");
  });
});

test("searching, and searching again after a captain cancels", async () => {
  const searching = await renderRide();
  expect(searching.getByText("Finding your captain…")).toBeTruthy();
  expect(searching.getByText("We're still looking. You can cancel at any time.")).toBeTruthy();

  mockRide = ride("SEARCHING", { searching_again: true });
  expect((await renderRide()).getByText("Finding another captain…")).toBeTruthy();
});

test("a captain on the way shows the time to pickup, who is coming, the start code and the trip card", async () => {
  mockRide = ride("CAPTAIN_ASSIGNED", { captain: { ...CAPTAIN, eta_s: 300 }, otp: "9062" });
  const view = await renderRide();

  expect(view.getByText("Pickup in 5 min")).toBeTruthy();
  expect(view.getByText("Ravi is on the way · Honda Shine")).toBeTruthy();
  expect(view.getByText("★ 4.6")).toBeTruthy();
  expect(view.getByText("Call Ravi")).toBeTruthy();
  expect(view.getByText("TS09TC0001")).toBeTruthy();
  // The start code: one bar, read out digit by digit, and said aloud, not shared.
  expect(view.getByLabelText(/^Start code 9 0 6 2/)).toBeTruthy();
  expect(view.getByText("Give this code to your captain at pickup.")).toBeTruthy();
  expect(view.queryByLabelText("Share Start code")).toBeNull();
  // Safety on the map, and the trip card where Share and Cancel used to sit.
  expect(view.getByLabelText("Safety tools")).toBeTruthy();
  expect(view.getByText("To Boat jetty")).toBeTruthy();
  expect(view.getByText("₹40 · Cash or UPI")).toBeTruthy();
  expect(view.queryByText("Share trip")).toBeNull();
  expect(view.queryByText("Cancel ride")).toBeNull();
});

test("a captain whose time the server does not know is simply on the way, then at the pickup", async () => {
  mockRide = ride("CAPTAIN_ASSIGNED", { captain: CAPTAIN, otp: "9062" });
  expect((await renderRide()).getByText("Ravi is on the way")).toBeTruthy();

  mockRide = ride("CAPTAIN_ARRIVED", { captain: CAPTAIN, otp: "9062" });
  const arrived = await renderRide();
  expect(arrived.getByText("Ravi is at the pickup")).toBeTruthy();
  expect(arrived.getByText("Meet your captain and share your start code.")).toBeTruthy();
});

test("in the trip, no code and no cancel: Ride details offers Share trip status and Get help", async () => {
  // Even if a code were still sent, it is not shown once the trip has started.
  mockRide = ride("IN_TRIP", { captain: CAPTAIN, otp: "9062" });
  const view = await renderRide();

  expect(view.getByText("On your way")).toBeTruthy();
  expect(view.queryByText("Start code")).toBeNull();
  expect(view.getByLabelText("Safety tools")).toBeTruthy();

  await fireEvent.press(view.getByLabelText(/^Ride details/));
  expect(view.getAllByText("Ride details").length).toBeGreaterThan(0);
  expect(view.getByText("Share trip status")).toBeTruthy();
  expect(view.getByText("Get help")).toBeTruthy();
  expect(view.queryByText("Cancel ride")).toBeNull();
  expect(view.queryByText("Start code")).toBeNull();
});

test("Ride details shows each place as its name and one line, and the whole address on a tap", async () => {
  const pickup = "Alappuzha Beach Road, Near the Lighthouse, Alappuzha, Kerala 688001";
  const drop = "Boat Jetty, Finishing Point Road, Alappuzha, Kerala 688012";
  mockRide = ride("IN_TRIP", {
    captain: { ...CAPTAIN, photo_url: "https://example.test/ravi.jpg" },
    pickup: { latitude: "9.48", longitude: "76.34", address: pickup },
    drop: { latitude: "9.50", longitude: "76.34", address: drop },
  });
  const view = await renderRide();

  // The live card names only where the trip goes; the vehicle shows in full, with the photo.
  expect(view.getByText("To Boat Jetty")).toBeTruthy();
  expect(view.getByText(/Honda Shine, White/).props.numberOfLines).toBeUndefined();
  expect(view.getByLabelText("Photo of Ravi")).toBeTruthy();

  await fireEvent.press(view.getByLabelText(/^Ride details/));
  expect(view.getByText("Alappuzha Beach Road").props.numberOfLines).toBe(1);
  expect(view.getByText("Near the Lighthouse, Alappuzha, Kerala 688001").props.numberOfLines).toBe(1);
  // A screen reader hears the whole address.
  expect(view.getByLabelText(pickup)).toBeTruthy();

  await fireEvent.press(view.getByLabelText(pickup));
  expect(view.getByText("Near the Lighthouse, Alappuzha, Kerala 688001").props.numberOfLines).toBeUndefined();
});

test("the captain card shows the plate in full while the ride is live", async () => {
  mockRide = ride("CAPTAIN_ASSIGNED", { captain: CAPTAIN });
  const view = await renderRide();

  expect(view.getByLabelText("Number plate T S 0 9 T C 0 0 0 1")).toBeTruthy();
});

test("a captain without a photo shows their initial", async () => {
  mockRide = ride("CAPTAIN_ASSIGNED", { captain: { ...CAPTAIN, photo_url: null } });
  const view = await renderRide();

  expect(view.getByText("R")).toBeTruthy();
  expect(view.queryByLabelText("Photo of Ravi")).toBeNull();
});

test("after the trip the captain stays on the page, with only the end of the plate", async () => {
  const ended = { ...CAPTAIN, vehicle: { ...CAPTAIN.vehicle, registration_number: "0001" } };
  mockRide = ride("COMPLETED", { captain: ended, my_rating: 5 });
  const view = await renderRide();

  expect(view.getByText("Ravi")).toBeTruthy();
  expect(view.getByText("•••• 0001")).toBeTruthy();
  expect(view.queryByText("TS09TC0001")).toBeNull();
});

test("SOS, from Safety on the map, asks first in the app's own dialog, then alerts support and offers the emergency number", async () => {
  mockRide = ride("IN_TRIP", { captain: CAPTAIN });
  mockSos.mockResolvedValue({ sos_id: "sos-1", emergency_number: "112" });
  const view = await renderRide();

  await fireEvent.press(view.getByLabelText("Safety tools"));
  expect(view.getByText("Help is one tap away during your ride.")).toBeTruthy();
  await fireEvent.press(view.getByText("Send SOS"));
  // The Safety sheet closes first, then the app's own dialog asks.
  expect(await view.findByText("VSolve support will be alerted at once.")).toBeTruthy();
  expect(mockSos).not.toHaveBeenCalled();
  const sends = view.getAllByText("Send SOS");
  await fireEvent.press(sends[sends.length - 1]);

  await waitFor(() => expect(mockSos).toHaveBeenCalledWith("ride-1", null));
  expect(await view.findByText("SOS sent")).toBeTruthy();
  expect(view.getByText("VSolve support has been alerted.")).toBeTruthy();
  expect(view.getByText("Call 112")).toBeTruthy();
});

test("an SOS that does not go through says so and still offers the ride's emergency number", async () => {
  mockRide = ride("IN_TRIP", { captain: CAPTAIN, emergency_number: "100" });
  mockSos.mockRejectedValue(new Error("offline"));
  const view = await renderRide();

  await fireEvent.press(view.getByLabelText("Safety tools"));
  await fireEvent.press(view.getByText("Send SOS"));
  await view.findByText("VSolve support will be alerted at once.");
  const sends = view.getAllByText("Send SOS");
  await fireEvent.press(sends[sends.length - 1]);

  expect(await view.findByText("SOS not sent")).toBeTruthy();
  expect(view.getByText("Call 100")).toBeTruthy();
});

test("Safety and Ride details share the trip with who is driving and where", async () => {
  const { Share } = jest.requireActual<typeof import("react-native")>("react-native");
  const share = jest.spyOn(Share, "share").mockResolvedValue({ action: "sharedAction", activityType: undefined });
  mockRide = ride("CAPTAIN_ASSIGNED", { captain: CAPTAIN, otp: "9062" });
  const view = await renderRide();

  await fireEvent.press(view.getByLabelText(/^Ride details/));
  await fireEvent.press(view.getByLabelText("Share trip status"));

  await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
  expect(share.mock.calls[0][0]).toMatchObject({ message: expect.stringContaining("TS09TC0001") });
  share.mockRestore();
});

test("while searching, the booked vehicle and its fare show, with Cancel ride only", async () => {
  const view = await renderRide();

  expect(view.getByText("Bike")).toBeTruthy();
  expect(view.getAllByText("₹40").length).toBeGreaterThan(0);
  expect(view.getByText("Cancel ride")).toBeTruthy();
  expect(view.queryByText("SOS")).toBeNull();
  expect(view.queryByText("Share trip")).toBeNull();
});

test("Cancel ride sits in Ride details, and Keep booking closes the cancel sheet without cancelling", async () => {
  mockRide = ride("CAPTAIN_ASSIGNED", { captain: CAPTAIN, otp: "9062" });
  const view = await renderRide();

  await fireEvent.press(view.getByLabelText(/^Ride details/));
  // The code and the fare are in the sheet too.
  expect(view.getByLabelText("Start code 9 0 6 2")).toBeTruthy();
  expect(view.getByText("Cash or UPI to your captain")).toBeTruthy();
  await fireEvent.press(view.getByText("Cancel ride"));
  expect(await view.findByText("Select a reason to cancel this ride.")).toBeTruthy();
  await fireEvent.press(view.getByText("Keep booking"));

  await waitFor(() => expect(view.queryByText("Select a reason to cancel this ride.")).toBeNull());
  expect(mockCancel).not.toHaveBeenCalled();
});

test("no captain nearby offers to try again for the same trip", async () => {
  mockRide = ride("NO_CAPTAIN_FOUND");
  const view = await renderRide();

  await fireEvent.press(view.getByText("Try again"));

  expect(mockReplace).toHaveBeenCalledWith(
    expect.objectContaining({
      pathname: "/rides/choose-ride",
      params: expect.objectContaining({ pickupLabel: "Alappuzha beach", dropLabel: "Boat jetty" }),
    }),
  );
});

test("after the trip, one sheet says what to pay, over the ride summary", async () => {
  mockRide = ride("COMPLETED", { captain: CAPTAIN, final_fare_paise: 4300 });
  const view = await renderRide();

  // The page's headline and the sheet's title.
  expect(view.getAllByText("Trip complete")).toHaveLength(2);
  expect(view.getByText("Pay Ravi by cash or UPI")).toBeTruthy();
  expect(view.getAllByText("₹43").length).toBeGreaterThan(0); // the amount, large, in the sheet
  expect(view.getByText("How was your ride with Ravi?")).toBeTruthy();
  expect(view.getByText("Tap a star to rate")).toBeTruthy();
  expect(view.getByText("Submit rating").parent?.parent?.props.accessibilityState).toMatchObject({ disabled: true });
});

test("the fare breakdown opens under the amount to pay", async () => {
  mockRide = ride("COMPLETED", {
    captain: CAPTAIN,
    final_fare_paise: 4800,
    fare_lines: [
      { code: "FARE", text: "Ride fare", amount_paise: 4300 },
      { code: "WAITING", text: "Waiting fee", amount_paise: 500 },
    ],
  });
  const view = await renderRide();

  await fireEvent.press(view.getByText("Fare breakdown"));

  expect(view.getAllByText("Waiting fee").length).toBeGreaterThan(1); // in the sheet and on the page
  expect(view.getAllByText("Total fare").length).toBeGreaterThan(1);
});

test("the tick plays on Trip complete, and gives way to a still icon when animations are removed", async () => {
  mockRide = ride("COMPLETED", { captain: CAPTAIN, final_fare_paise: 4300 });
  const view = await renderRide();
  expect(view.getByTestId("trip-tick")).toBeTruthy();
  await view.unmount();

  jest.spyOn(AccessibilityInfo, "isReduceMotionEnabled").mockResolvedValue(true);
  const still = await renderRide();
  await waitFor(() => expect(still.queryByTestId("trip-tick")).toBeNull());
  expect(still.getAllByText("Trip complete").length).toBeGreaterThan(0);
});

test("after the trip, the rider rates the captain once", async () => {
  mockRide = ride("COMPLETED", { captain: CAPTAIN, final_fare_paise: 4300 });
  mockRate.mockResolvedValue(undefined);
  const view = await renderRide();

  await fireEvent.press(view.getByLabelText("4 stars, Good"));
  expect(view.getByText("Good")).toBeTruthy();
  await fireEvent.press(view.getByText("Submit rating"));

  await waitFor(() => expect(mockRate).toHaveBeenCalledWith("ride-1", 4));
  // The thank-you is the same sheet, not another page.
  expect(await view.findByText("Thanks for your feedback")).toBeTruthy();
  expect(view.getByText("Rating saved")).toBeTruthy();
  expect(view.getByText("Your rating for Ravi is saved.")).toBeTruthy();
  expect(view.queryByText("Submit rating")).toBeNull();
  // The sheet's Done (it renders after the page's own) closes the sheet and leaves the rider on the summary.
  const dones = view.getAllByText("Done");
  expect(dones).toHaveLength(2);
  await fireEvent.press(dones[dones.length - 1]);
  expect(mockReplace).not.toHaveBeenCalled();
  expect(view.queryByText("Thanks for your feedback")).toBeNull();
  expect(view.getAllByText("Done")).toHaveLength(1);
});

test("the rider can skip the rating, and rate later from the summary", async () => {
  mockRide = ride("COMPLETED", { captain: CAPTAIN, final_fare_paise: 4300 });
  const view = await renderRide();

  await fireEvent.press(view.getByText("Skip for now"));

  expect(mockRate).not.toHaveBeenCalled();
  expect(mockReplace).not.toHaveBeenCalled();
  expect(view.queryByText("Submit rating")).toBeNull();

  await fireEvent.press(view.getByText("Rate captain"));
  expect(view.getByText("Submit rating")).toBeTruthy();
});

test("an already rated ride says thanks instead of asking again", async () => {
  mockRide = ride("COMPLETED", { captain: CAPTAIN, my_rating: 5 });
  const view = await renderRide();
  expect(view.getByText("Thanks for rating your ride.")).toBeTruthy();
  expect(view.getByText("Your rating")).toBeTruthy();
  expect(view.getByLabelText("5 out of 5 stars")).toBeTruthy();
  expect(view.queryByText("Submit rating")).toBeNull();
  expect(view.queryByText("Pay Ravi by cash or UPI")).toBeNull(); // no sheet for a ride already rated
  expect(view.queryByText("Rate captain")).toBeNull();
  expect(view.getByText("Done")).toBeTruthy();
});

test("the summary opens the trip's details, and Done stays in Rides: the Pick up & Drop home", async () => {
  mockRide = ride("COMPLETED", { captain: CAPTAIN, my_rating: 4 });
  const view = await renderRide();

  await fireEvent.press(view.getByText("View trip details"));
  expect(mockPush).toHaveBeenCalledWith({ pathname: "/rides/trip/[rideId]", params: { rideId: "ride-1" } });

  await fireEvent.press(view.getByText("Done"));
  expect(mockDismissTo).toHaveBeenCalledWith({ pathname: "/rides/start", params: { tab: "RIDE" } });
  expect(mockReplace).not.toHaveBeenCalledWith("/");
});

test("no captain, cancelled and booked trips also end on the Pick up & Drop home", async () => {
  for (const state of ["NO_CAPTAIN_FOUND", "CANCELLED", "BOOKED"]) {
    mockDismissTo.mockClear();
    mockRide = ride(state, { cancelled_by: "RIDER" });
    const view = await renderRide();
    await fireEvent.press(view.getByText("Done"));
    expect(mockDismissTo).toHaveBeenCalledWith({ pathname: "/rides/start", params: { tab: "RIDE" } });
    await view.unmount();
  }
});

test("Android's back button does what Done does once the trip is over, and nothing while it is live", async () => {
  const { BackHandler } = jest.requireActual<typeof import("react-native")>("react-native");
  const listen = jest.spyOn(BackHandler, "addEventListener");
  mockRide = ride("IN_TRIP", { captain: CAPTAIN });
  const live = await renderRide();
  expect(listen).not.toHaveBeenCalled();
  await live.unmount();

  mockRide = ride("COMPLETED", { captain: CAPTAIN, my_rating: 4 });
  await renderRide();
  const onBack = listen.mock.calls.at(-1)?.[1] as () => boolean;
  expect(onBack()).toBe(true);
  expect(mockDismissTo).toHaveBeenCalledWith({ pathname: "/rides/start", params: { tab: "RIDE" } });
  listen.mockRestore();
});

test("in a browser the back button is left alone, as there is none to listen for", async () => {
  const { BackHandler, Platform } = jest.requireActual<typeof import("react-native")>("react-native");
  const listen = jest.spyOn(BackHandler, "addEventListener");
  const platform = jest.replaceProperty(Platform, "OS", "web");
  mockRide = ride("COMPLETED", { captain: CAPTAIN, my_rating: 4 });
  const view = await renderRide();
  expect(listen).not.toHaveBeenCalled();
  await view.unmount();
  platform.restore();
  listen.mockRestore();
});

test("a finished ride offers the return trip: the ends swapped, the same vehicle", async () => {
  mockRide = ride("COMPLETED", {
    captain: CAPTAIN,
    my_rating: 5,
    pickup: { latitude: "9.48", longitude: "76.34", address: "Alappuzha beach, Beach Road" },
    drop: { latitude: "9.50", longitude: "76.35", address: "Boat jetty, Jetty Road" },
  });
  const view = await renderRide();

  expect(view.getByText("Boat jetty → Alappuzha beach")).toBeTruthy();
  await fireEvent.press(view.getByText("Book return trip"));

  expect(mockReplace).toHaveBeenCalledWith({
    pathname: "/rides/choose-ride",
    params: {
      pickupLat: "9.50",
      pickupLng: "76.35",
      pickupLabel: "Boat jetty, Jetty Road",
      dropLat: "9.48",
      dropLng: "76.34",
      dropLabel: "Alappuzha beach, Beach Road",
      vehicle: "BIKE",
    },
  });
});

test("no return trip for a trip that did not happen", async () => {
  mockRide = ride("CANCELLED", { cancelled_by: "RIDER" });
  expect((await renderRide()).queryByText("Book return trip")).toBeNull();
});

test("opened from Your bookings, Done goes back to the list", async () => {
  mockRide = ride("COMPLETED", { captain: CAPTAIN, my_rating: 4 });
  mockFrom = { from: "history" };
  const view = await renderRide();

  await fireEvent.press(view.getByText("Done"));
  expect(mockBack).toHaveBeenCalledTimes(1);
  expect(mockReplace).not.toHaveBeenCalled();
});

test("opened from Your bookings by its address, with no list before it, Done opens the list", async () => {
  mockRide = ride("COMPLETED", { captain: CAPTAIN, my_rating: 4 });
  mockFrom = { from: "history" };
  mockCanGoBack = false;
  const view = await renderRide();

  await fireEvent.press(view.getByText("Done"));
  expect(mockBack).not.toHaveBeenCalled();
  expect(mockReplace).toHaveBeenCalledWith("/rides/history");
});

test("during the trip, when cancelling is over, Get help reaches support with the ride reference", async () => {
  const { Linking } = jest.requireActual("react-native");
  const open = jest.spyOn(Linking, "openURL").mockResolvedValue(true);
  mockRide = ride("IN_TRIP", { captain: CAPTAIN });
  const view = await renderRide();

  await fireEvent.press(view.getByLabelText(/^Ride details/));
  expect(view.queryByText("Cancel ride")).toBeNull();
  await fireEvent.press(view.getByText("Get help"));

  await waitFor(() => expect(open).toHaveBeenCalledTimes(1));
  const url = decodeURIComponent(String(open.mock.calls[0][0]));
  expect(url).toContain("ref ride-1");
  expect(url).not.toContain("Alappuzha"); // never the address
});

test("cancelling asks for a reason", async () => {
  mockCancel.mockResolvedValue(ride("CANCELLED", { cancelled_by: "RIDER" }));
  const view = await renderRide();

  await fireEvent.press(view.getByText("Cancel ride"));
  await fireEvent.press(view.getByText("Changed my mind"));

  await waitFor(() => expect(mockCancel).toHaveBeenCalledWith("ride-1", "CHANGED_MIND"));
});

describe("a trip booked for later", () => {
  it("says when it is and when the search starts, and can be cancelled for free", async () => {
    expect(rideStage("BOOKED")).toBe("booked");
    expect(canRiderCancel("booked")).toBe(true);
    mockRide = ride("BOOKED", {
      pickup_at: new Date(2026, 10, 29, 5, 45).toISOString(),
      search_starts_at: new Date(2026, 10, 29, 4, 45).toISOString(),
    });

    const view = await renderRide();

    expect(view.getByText("Booked · Sun 29 · 5:45 AM")).toBeTruthy();
    expect(view.getByText("We'll find your captain at 4:45 AM.")).toBeTruthy();
    expect(view.getByText("View upcoming rides")).toBeTruthy();
    await fireEvent.press(view.getByText("Cancel scheduled ride"));
    await fireEvent.press(view.getByText("Changed my mind"));
    await waitFor(() => expect(mockCancel).toHaveBeenCalledWith("ride-1", "CHANGED_MIND"));
  });
});

describe("a rental", () => {
  const RENTAL = {
    kind: "RENTAL",
    rental_hours: 4,
    drop: { latitude: null, longitude: null, address: "" },
    captain: CAPTAIN,
  };

  it("shows the time and km used against the package while in trip", async () => {
    const rental = { hours: 4, included_km: 40, used_minutes: 90, used_km: 12, extra_km_paise: 1200, extra_minute_paise: 200 };
    mockRide = ride("IN_TRIP", { ...RENTAL, rental });

    const view = await renderRide();

    expect(view.getByText("1 h 30 m of 4 h")).toBeTruthy();
    expect(view.getByText("12 of 40 km")).toBeTruthy();
    expect(view.getByText(/^After the package:/)).toBeTruthy();
    expect(view.getByText("4 h package · Pickup only")).toBeTruthy();
  });

  it("lists the bill line by line at the end", async () => {
    mockRide = ride("COMPLETED", {
      ...RENTAL,
      final_fare_paise: 93100,
      fare_lines: [
        { code: "PACKAGE", text: "4 h package", amount_paise: 84900 },
        { code: "EXTRA_KM", text: "5 extra km", amount_paise: 6000 },
        { code: "EXTRA_TIME", text: "11 extra min", amount_paise: 2200 },
      ],
    });

    const view = await renderRide();

    expect(view.getAllByText("5 extra km").length).toBeGreaterThan(0);
    expect(view.getAllByText("11 extra min").length).toBeGreaterThan(0);
    expect(view.getAllByText("₹931").length).toBeGreaterThan(0);
  });
});
