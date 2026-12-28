import { fireEvent, render, waitFor } from "@testing-library/react-native";

import { AccessibilityInfo } from "react-native";

import { canRiderCancel, etaText, rideStage, shareTripText } from "../ride-stage";
import { ConfirmProvider } from "@vsolve/mobile-ui";

import { RideScreen } from "./RideScreen";

const mockReplace = jest.fn();
const mockPush = jest.fn();
const mockBack = jest.fn();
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
  useRouter: () => ({ replace: mockReplace, push: mockPush, back: mockBack, canGoBack: () => mockCanGoBack }),
  useLocalSearchParams: () => ({ rideId: "ride-1", ...mockFrom }),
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

test("a captain on the way shows who is coming and the start code", async () => {
  mockRide = ride("CAPTAIN_ASSIGNED", { captain: { ...CAPTAIN, eta_s: 300 }, otp: "9062" });
  const view = await renderRide();

  expect(view.getByText("Ravi is on the way")).toBeTruthy();
  expect(view.getByText("Arriving in about 5 min")).toBeTruthy();
  expect(view.getByText(/★ 4\.6/)).toBeTruthy();
  expect(view.getByText("Call Ravi")).toBeTruthy();
  expect(view.getByText("TS09TC0001")).toBeTruthy();
  // The start code: each digit in its own box, read out as one code, and said aloud, not shared.
  expect(view.getByLabelText("Start code 9 0 6 2")).toBeTruthy();
  expect(view.getByText("Give this code to your captain at pickup.")).toBeTruthy();
  expect(view.queryByLabelText("Share Start code")).toBeNull();
});

test("in the trip, no code and no cancel", async () => {
  // Even if a code were still sent, it is not shown once the trip has started.
  mockRide = ride("IN_TRIP", { captain: CAPTAIN, otp: "9062" });
  const view = await renderRide();

  expect(view.getByText("On your way")).toBeTruthy();
  expect(view.queryByText("Cancel ride")).toBeNull();
  expect(view.queryByText("Start code")).toBeNull();
  expect(view.getByText("SOS")).toBeTruthy();
  expect(view.getByText("Share trip")).toBeTruthy();
});

test("on the trip, each address takes one line, the vehicle is shown in full, with the captain's photo", async () => {
  const pickup = "Alappuzha Beach Road, Near the Lighthouse, Alappuzha, Kerala 688001";
  const drop = "Boat Jetty, Finishing Point Road, Alappuzha, Kerala 688012";
  mockRide = ride("IN_TRIP", {
    captain: { ...CAPTAIN, photo_url: "https://example.test/ravi.jpg" },
    pickup: { latitude: "9.48", longitude: "76.34", address: pickup },
    drop: { latitude: "9.50", longitude: "76.34", address: drop },
  });
  const view = await renderRide();

  // The whole address is there, for a screen reader too, set on one line with "…" (V25).
  for (const text of [pickup, drop]) {
    expect(view.getByText(text).props.numberOfLines).toBe(1);
  }
  expect(view.getByText(/Honda Shine, White/).props.numberOfLines).toBeUndefined();
  expect(view.getByLabelText("Photo of Ravi")).toBeTruthy();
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

test("SOS asks first in the app's own dialog, then alerts support and offers the emergency number", async () => {
  mockRide = ride("IN_TRIP", { captain: CAPTAIN });
  mockSos.mockResolvedValue({ sos_id: "sos-1", emergency_number: "112" });
  const view = await renderRide();

  await fireEvent.press(view.getByText("SOS"));
  expect(view.getByText("VSolve support will be alerted at once.")).toBeTruthy();
  expect(mockSos).not.toHaveBeenCalled();
  await fireEvent.press(view.getByText("Send SOS"));

  await waitFor(() => expect(mockSos).toHaveBeenCalledWith("ride-1", null));
  expect(await view.findByText("SOS sent")).toBeTruthy();
  expect(view.getByText("VSolve support has been alerted.")).toBeTruthy();
  expect(view.getByText("Call 112")).toBeTruthy();
});

test("an SOS that does not go through says so and still offers the ride's emergency number", async () => {
  mockRide = ride("IN_TRIP", { captain: CAPTAIN, emergency_number: "100" });
  mockSos.mockRejectedValue(new Error("offline"));
  const view = await renderRide();

  await fireEvent.press(view.getByText("SOS"));
  await fireEvent.press(view.getByText("Send SOS"));

  expect(await view.findByText("SOS not sent")).toBeTruthy();
  expect(view.getByText("Call 100")).toBeTruthy();
});

test("while searching, the booked vehicle and its fare show, with Cancel ride only", async () => {
  const view = await renderRide();

  expect(view.getByText("Bike")).toBeTruthy();
  expect(view.getAllByText("₹40").length).toBeGreaterThan(0);
  expect(view.getByText("Cancel ride")).toBeTruthy();
  expect(view.queryByText("SOS")).toBeNull();
  expect(view.queryByText("Share trip")).toBeNull();
});

test("Keep booking closes the cancel sheet without cancelling", async () => {
  mockRide = ride("CAPTAIN_ASSIGNED", { captain: CAPTAIN, otp: "9062" });
  const view = await renderRide();

  await fireEvent.press(view.getByText("Cancel ride"));
  expect(view.getByText("Select a reason to cancel this ride.")).toBeTruthy();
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

test("the summary opens the trip's details, and Done goes home", async () => {
  mockRide = ride("COMPLETED", { captain: CAPTAIN, my_rating: 4 });
  const view = await renderRide();

  await fireEvent.press(view.getByText("View trip details"));
  expect(mockPush).toHaveBeenCalledWith({ pathname: "/rides/trip/[rideId]", params: { rideId: "ride-1" } });

  await fireEvent.press(view.getByText("Done"));
  expect(mockReplace).toHaveBeenCalledWith("/");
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

  expect(view.queryByText("Cancel ride")).toBeNull();
  await fireEvent.press(view.getByText("Get help"));

  expect(open).toHaveBeenCalledTimes(1);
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
    mockRide = ride("IN_TRIP", { ...RENTAL, rental: { hours: 4, included_km: 40, used_minutes: 90, used_km: 12 } });

    const view = await renderRide();

    expect(view.getByText("1 h 30 m of 4 h · 12 of 40 km")).toBeTruthy();
    expect(view.getByText("Pickup only · 4 h package")).toBeTruthy();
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
