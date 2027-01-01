import { fireEvent, render, waitFor } from "@testing-library/react-native";

import { RideOfferScreen } from "./ride-offer-screen";

const mockReplace = jest.fn();
const mockAccept = jest.fn();
const mockDecline = jest.fn();
const mockRing = jest.fn();
let mockOffer: Record<string, unknown> | null;
let mockRemainingMs = 12_000;
let mockQuery: Record<string, unknown> = {};

const OFFER = {
  id: "offer-1",
  ride_id: "ride-1",
  vehicle_type: "BIKE",
  pickup: { latitude: "17.44", longitude: "78.35", address: "Gachibowli Stadium" },
  drop: { latitude: "17.45", longitude: "78.38", address: "Hitec City" },
  pickup_distance_m: 640,
  fare_paise: 5100,
  trip_distance_m: 4200,
  trip_duration_s: 900,
  offered_at: "2026-11-11T10:00:00Z",
  expires_at: "2026-11-11T10:00:15Z",
};

const mockCancelAlert = jest.fn();
jest.mock("@/features/job-alerts/native", () => ({ cancelJobAlert: (key: string) => mockCancelAlert(key) }));
jest.mock("expo-router", () => ({ useRouter: () => ({ replace: mockReplace, push: jest.fn() }) }));
jest.mock("react-native-maps", () => {
  const { View } = jest.requireActual("react-native");
  return { __esModule: true, default: View, Marker: View, Polyline: View };
});
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("@vsolve/query/native", () => ({
  ...jest.requireActual("@vsolve/query/native"),
  useServerCountdown: (deadline: string | null) => (deadline ? { remainingMs: mockRemainingMs } : null),
}));
jest.mock("@/features/notifications/use-offer-ringtone", () => ({
  shouldRing: (status: string, seconds: number) => status === "PENDING" && seconds > 0,
  useOfferRingtone: (active: boolean) => {
    mockRing(active);
    return { silenced: false, silence: jest.fn() };
  },
}));
jest.mock("../queries", () => ({
  acceptOffer: (id: string) => mockAccept(id),
  declineOffer: (id: string) => mockDecline(id),
  captainStatusKey: ["rides", "me"],
  currentOfferKey: ["rides", "offer", "current"],
  currentRideKey: ["rides", "ride", "current"],
  useCurrentOffer: () => ({ isPending: false, data: { offer: mockOffer, server_now: "x" }, ...mockQuery }),
}));

async function renderOffer(action?: string) {
  const { QueryClient, QueryClientProvider } = jest.requireActual("@tanstack/react-query");
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false, gcTime: Infinity }, queries: { gcTime: Infinity } },
  });
  return render(
    <QueryClientProvider client={client}>
      <RideOfferScreen offerId="offer-1" action={action} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mockReplace.mockClear();
  mockAccept.mockReset();
  mockDecline.mockReset().mockResolvedValue(undefined);
  mockRing.mockClear();
  mockCancelAlert.mockClear();
  mockOffer = OFFER;
  mockRemainingMs = 12_000;
  mockQuery = {};
});

test("shows the countdown, fare and places, and rings", async () => {
  const view = await renderOffer();

  expect(view.getByText("12 s")).toBeTruthy();
  expect(view.getByText("Bike")).toBeTruthy();
  expect(view.getByText("₹51")).toBeTruthy();
  expect(view.getByText("Gachibowli Stadium")).toBeTruthy();
  expect(view.getByText("Hitec City")).toBeTruthy();
  expect(view.getByText("0.6 km away")).toBeTruthy();
  expect(view.getByText("4.2 km · 15 min")).toBeTruthy();
  expect(mockRing).toHaveBeenLastCalledWith(true);
});

test("accepting takes the ride and opens the trip", async () => {
  mockAccept.mockResolvedValue({ id: "ride-1" });
  const view = await renderOffer();

  await fireEvent.press(view.getByText("Accept"));

  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/rides/trip"));
  expect(mockAccept).toHaveBeenCalledWith("offer-1");
});

test("says so when another captain took it first", async () => {
  mockAccept.mockRejectedValue(new Error("This ride is no longer available."));
  const view = await renderOffer();

  await fireEvent.press(view.getByText("Accept"));

  await waitFor(() => expect(view.getByRole("alert")).toBeTruthy());
  expect(mockReplace).not.toHaveBeenCalled();
});

test("declining returns to Home", async () => {
  const view = await renderOffer();

  await fireEvent.press(view.getByText("Decline"));

  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/rides"));
  expect(mockDecline).toHaveBeenCalledWith("offer-1");
});

test("an ended request stops ringing and says it has ended", async () => {
  mockRemainingMs = 0;
  const view = await renderOffer();

  expect(view.getByText("This ride request has ended.")).toBeTruthy();
  expect(mockRing).toHaveBeenLastCalledWith(false);

  mockOffer = null;
  mockRemainingMs = 12_000;
  expect((await renderOffer()).getByText("This ride request has ended.")).toBeTruthy();
});

describe("answered from the notification's buttons", () => {
  test("Accept sends the same accept once, stops the ring and opens the trip", async () => {
    mockAccept.mockResolvedValue({ id: "ride-1" });

    await renderOffer("accept");

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/rides/trip"));
    expect(mockAccept.mock.calls).toEqual([["offer-1"]]);
    expect(mockCancelAlert).toHaveBeenCalledWith("offer-1");
  });

  test("Not for me sends the decline", async () => {
    await renderOffer("decline");

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/rides"));
    expect(mockDecline.mock.calls).toEqual([["offer-1"]]);
    expect(mockAccept).not.toHaveBeenCalled();
  });

  test("an offer that has gone is not answered, and says so", async () => {
    mockOffer = null;

    const view = await renderOffer("accept");

    expect(view.getByText("This ride request has ended.")).toBeTruthy();
    expect(mockAccept).not.toHaveBeenCalled();
  });
});

describe("a Pick up & Drop request", () => {
  const PARCEL_OFFER = {
    ...OFFER,
    kind: "PARCEL",
    parcel: { pickup_meet_at: "CURB", drop_meet_at: "DOOR", payment_point: "DROP" },
  };

  test("says it is a parcel, how to meet at each end and where to collect", async () => {
    mockOffer = PARCEL_OFFER;
    const view = await renderOffer();

    expect(view.getByText("New parcel request")).toBeTruthy();
    expect(view.getByText("Pick up & Drop")).toBeTruthy();
    expect(view.getByText("Collect at drop")).toBeTruthy();
    expect(view.getByText("Meet at curb")).toBeTruthy();
    expect(view.getByText("Meet at door")).toBeTruthy();
    expect(view.queryByText("Cash or UPI from the rider")).toBeNull();
    // The pickup, drop and fare are shown as for a ride, and there is still no name or phone.
    expect(view.getByText("Gachibowli Stadium")).toBeTruthy();
    expect(view.getByText("₹51")).toBeTruthy();
  });

  test("collects at the pickup when the sender pays", async () => {
    mockOffer = { ...PARCEL_OFFER, parcel: { ...PARCEL_OFFER.parcel, payment_point: "PICKUP" } };

    expect((await renderOffer()).getByText("Collect at pickup")).toBeTruthy();
  });

  test("a ride request has no parcel wording", async () => {
    mockOffer = { ...OFFER, kind: "RIDE", parcel: null };
    const view = await renderOffer();

    expect(view.getByText("New ride request")).toBeTruthy();
    expect(view.queryByText("Pick up & Drop")).toBeNull();
    expect(view.getByText("Cash or UPI from the rider")).toBeTruthy();
  });

  test("accepting works the same", async () => {
    mockOffer = PARCEL_OFFER;
    mockAccept.mockResolvedValue({ id: "ride-1" });
    const view = await renderOffer();

    await fireEvent.press(view.getByText("Accept"));

    await waitFor(() => expect(mockAccept).toHaveBeenCalledWith("offer-1"));
  });
});

test("a rental offer says what it is, and that there is no drop", async () => {
  mockOffer = { ...OFFER, vehicle_type: "CAB", kind: "RENTAL", rental_hours: 4, trip_distance_m: 40_000, pickup_at: null };

  const view = await renderOffer();

  expect(view.getByText("Rental")).toBeTruthy();
  expect(view.getByText("Pickup only · 4 h / 40 km")).toBeTruthy();
  expect(view.getByText("4 h · 40 km")).toBeTruthy();
});

afterEach(() => jest.restoreAllMocks());

test("an outstation round trip booked for later says when", async () => {
  // The year shows only when it is not this one, so the test says what today is.
  jest.spyOn(Date, "now").mockReturnValue(Date.parse("2026-11-11T10:00:00Z"));
  mockOffer = {
    ...OFFER,
    vehicle_type: "CAB",
    kind: "OUTSTATION",
    round_trip: true,
    pickup_at: "2026-11-28T00:30:00Z",
    return_at: "2026-11-29T10:30:00Z",
    stops: [{ latitude: "17.1", longitude: "79.6", address: "Suryapet, Telangana" }],
    fare_paise: 770_000,
    billed_km: 550,
  };

  const view = await renderOffer();

  expect(view.getByText("Round trip")).toBeTruthy();
  expect(view.getByText("Sat, 28 Nov · 6:00 AM")).toBeTruthy();
  expect(view.getByText("Hitec City")).toBeTruthy();
  expect(view.getByText("Suryapet")).toBeTruthy();
  expect(view.getByText("550 km · Return")).toBeTruthy();
  expect(view.getByText("₹14 / km")).toBeTruthy();
  expect(view.getByText("00:12")).toBeTruthy();

  mockAccept.mockResolvedValue({ id: "ride-1" });
  await fireEvent.press(view.getByText("Accept trip"));
  await waitFor(() => expect(mockAccept).toHaveBeenCalledWith("offer-1"));
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/rides/trip"));
});

test("an outstation request can be declined", async () => {
  mockOffer = { ...OFFER, vehicle_type: "CAB", kind: "OUTSTATION", stops: [], billed_km: 60 };
  const view = await renderOffer();

  await fireEvent.press(view.getByText("Decline"));

  await waitFor(() => expect(mockDecline).toHaveBeenCalledWith("offer-1"));
});

test("stops the phone's own alert once this screen is ringing", async () => {
  await renderOffer();

  expect(mockCancelAlert).toHaveBeenCalledWith("offer-1");
});

test("stops the phone's own alert when the request has ended", async () => {
  mockOffer = null;
  await renderOffer();

  expect(mockCancelAlert).toHaveBeenCalledWith("offer-1");
});

test("a failed check offers a retry instead of saying the request ended", async () => {
  const refetch = jest.fn();
  mockOffer = null;
  mockQuery = { isError: true, error: new Error("offline"), refetch };
  const view = await renderOffer();

  expect(view.queryByText("This ride request has ended.")).toBeNull();
  await fireEvent.press(view.getByText("Try again"));

  expect(refetch).toHaveBeenCalled();
  expect(mockCancelAlert).not.toHaveBeenCalled();
});
