import { fireEvent, render, waitFor } from "@testing-library/react-native";
import { ConfirmProvider } from "@vsolve/mobile-ui";
import { Linking } from "react-native";

import { OutstationTripScreen } from "./outstation-trip-screen";

const mockReplace = jest.fn();
const mockApi = {
  markArrived: jest.fn(),
  startTrip: jest.fn(),
  completeTrip: jest.fn(),
  markPaymentReceived: jest.fn(),
  cancelAsCaptain: jest.fn(),
  rateRider: jest.fn(),
  raiseCaptainSos: jest.fn(),
  setRoundTripStage: jest.fn(),
};
let mockRide: Record<string, unknown> | null;
let mockWaitLeft = 0;

jest.mock("expo-router", () => ({ useRouter: () => ({ replace: mockReplace, push: jest.fn(), canGoBack: () => false }) }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock("@/features/work/route", () => ({ isInAppMapAvailable: () => false }));
jest.mock("@/features/support/contact", () => ({ openSupportCall: jest.fn(), openSupportWhatsApp: jest.fn() }));
jest.mock("@vsolve/query/native", () => ({
  ...jest.requireActual("@vsolve/query/native"),
  useServerCountdown: () => ({ remainingMs: mockWaitLeft }),
}));
jest.mock("../queries", () => ({
  markArrived: (...args: unknown[]) => mockApi.markArrived(...args),
  startTrip: (...args: unknown[]) => mockApi.startTrip(...args),
  completeTrip: (...args: unknown[]) => mockApi.completeTrip(...args),
  markPaymentReceived: (...args: unknown[]) => mockApi.markPaymentReceived(...args),
  cancelAsCaptain: (...args: unknown[]) => mockApi.cancelAsCaptain(...args),
  rateRider: (...args: unknown[]) => mockApi.rateRider(...args),
  raiseCaptainSos: (...args: unknown[]) => mockApi.raiseCaptainSos(...args),
  setRoundTripStage: (...args: unknown[]) => mockApi.setRoundTripStage(...args),
  captainStatusKey: ["rides", "me"],
  currentRideKey: ["rides", "ride", "current"],
  useCaptainStatus: () => ({ data: { vehicle: { make_model: "Honda City", registration_number: "TS09EF3401" } } }),
  useCurrentRide: () => ({ isPending: false, data: { ride: mockRide } }),
}));

function ride(state: string, extra: Record<string, unknown> = {}) {
  return {
    id: "0e1f2a3b-1111",
    kind: "OUTSTATION",
    state,
    vehicle_type: "PREMIUM",
    pickup: { latitude: "17.35", longitude: "78.55", address: "LB Nagar Metro, Hyderabad" },
    drop: { latitude: "16.50", longitude: "80.64", address: "Benz Circle, Vijayawada" },
    stops: [{ latitude: "17.1", longitude: "79.6", address: "Suryapet" }],
    route_polyline: "",
    pickup_at: null,
    return_at: null,
    round_trip: false,
    round_trip_stage: null,
    trip_distance_m: 275_000,
    trip_duration_s: 16_200,
    billed_km: 275,
    fare_paise: 467_500,
    waiting_paise: 0,
    final_fare_paise: null,
    fare_lines: [{ code: "FARE", text: "275 km", amount_paise: 467_500 }],
    payment_status: "DUE",
    emergency_number: "112",
    my_rating: null,
    free_waiting_ends_at: null,
    waiting_per_minute_paise: null,
    started_at: null,
    rider: { name: "Nisha Reddy", phone_number: "+919999900000" },
    ...extra,
  };
}

async function renderTrip() {
  const { QueryClient, QueryClientProvider } = jest.requireActual("@tanstack/react-query");
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false, gcTime: Infinity }, queries: { gcTime: Infinity } },
  });
  return render(
    <QueryClientProvider client={client}>
      <ConfirmProvider>
        <OutstationTripScreen />
      </ConfirmProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mockReplace.mockClear();
  mockWaitLeft = 0;
  for (const fn of Object.values(mockApi)) fn.mockReset();
});

afterEach(() => jest.restoreAllMocks());

test("a booked pickup shows the whole trip, then goes to the pickup", async () => {
  // The year shows only when it is not this one, so the test says what today is.
  jest.spyOn(Date, "now").mockReturnValue(Date.parse("2026-11-11T10:00:00Z"));
  mockRide = ride("CAPTAIN_ASSIGNED", { pickup_at: "2027-01-13T01:00:00Z" });
  mockApi.markArrived.mockResolvedValue(mockRide);
  const view = await renderTrip();

  for (const text of ["Booked pickup", "Confirmed", "Nisha Reddy", "Suryapet", "Stop 1", "6:30 AM", "11:00 AM", "275 km · One way", "₹4,675"]) {
    expect(view.getByText(text)).toBeTruthy();
  }
  expect(view.getAllByText("Wed, 13 Jan 2027 · 6:30 AM").length).toBe(2);
  await fireEvent.press(view.getByText("Go to pickup"));
  await fireEvent.press(view.getByText("I’ve arrived"));

  await waitFor(() => expect(mockApi.markArrived).toHaveBeenCalledWith("0e1f2a3b-1111"));
});

test("at the pickup: the free wait, what comes after it, and the start code", async () => {
  mockWaitLeft = 180_000;
  mockRide = ride("CAPTAIN_ARRIVED", { free_waiting_ends_at: "2027-01-13T01:03:00Z", waiting_per_minute_paise: 200 });
  mockApi.startTrip.mockResolvedValue(ride("IN_TRIP"));
  const view = await renderTrip();

  expect(view.getByText("03:00")).toBeTruthy();
  expect(view.getByText("Then ₹2 a minute is added to the fare.")).toBeTruthy();
  await fireEvent.press(view.getByText("Verify & start trip"));
  expect(mockApi.startTrip).not.toHaveBeenCalled();
  await fireEvent.changeText(view.getByLabelText("Start code"), "12a34");
  await fireEvent.press(view.getByText("Verify & start trip"));

  await waitFor(() => expect(mockApi.startTrip).toHaveBeenCalledWith("0e1f2a3b-1111", "1234"));
});

test("finishing a one-way trip asks first", async () => {
  mockRide = ride("IN_TRIP", { started_at: "2027-01-13T01:00:00Z" });
  mockApi.completeTrip.mockResolvedValue(ride("COMPLETED"));
  const view = await renderTrip();

  expect(view.getByText("Via Suryapet · 11:00 AM arrival")).toBeTruthy();
  await fireEvent.press(view.getByText("Finish trip"));
  expect(view.getByText("Is the rider at the drop-off?")).toBeTruthy();
  expect(mockApi.completeTrip).not.toHaveBeenCalled();
  await fireEvent.press(view.getByText("End trip"));

  await waitFor(() => expect(mockApi.completeTrip).toHaveBeenCalledWith("0e1f2a3b-1111"));
});

test("a round trip shows its stops and walks destination, waiting, return", async () => {
  const steps: [string | null, string, string][] = [
    [null, "Reached destination", "REACHED"],
    ["REACHED", "Begin waiting", "WAITING"],
    ["WAITING", "Start return", "RETURNING"],
  ];
  for (const [at, label, next] of steps) {
    mockRide = ride("IN_TRIP", { round_trip: true, round_trip_stage: at });
    mockApi.setRoundTripStage.mockResolvedValue(mockRide);
    const view = await renderTrip();

    expect(view.getByText("Suryapet")).toBeTruthy();
    expect(view.queryByText(/^Finish/)).toBeNull();
    await fireEvent.press(view.getByText(label));
    await waitFor(() => expect(mockApi.setRoundTripStage).toHaveBeenLastCalledWith("0e1f2a3b-1111", next));
    await view.unmount();
  }

  mockRide = ride("IN_TRIP", { round_trip: true, round_trip_stage: "RETURNING" });
  const view = await renderTrip();
  expect(view.getByText("Returning to LB Nagar Metro")).toBeTruthy();
  expect(view.getByText("Finish return trip")).toBeTruthy();
});

test("the payment is confirmed with the stars already picked, then Finish goes home", async () => {
  mockRide = ride("COMPLETED", { final_fare_paise: 468_300 });
  mockApi.markPaymentReceived.mockResolvedValue(ride("COMPLETED", { final_fare_paise: 468_300, payment_status: "COLLECTED" }));
  mockApi.rateRider.mockResolvedValue(undefined);
  const view = await renderTrip();

  expect(view.getByText("₹4,683")).toBeTruthy();
  expect(view.getByText("Collect directly from Nisha")).toBeTruthy();
  await fireEvent.press(view.getByLabelText("4 of 5 stars"));
  await fireEvent.press(view.getByText("Confirm payment"));

  await waitFor(() => expect(mockApi.rateRider).toHaveBeenCalledWith("0e1f2a3b-1111", 4));
  expect(view.getByText("Payment collected")).toBeTruthy();
  await fireEvent.press(view.getByText("Finish"));
  expect(mockReplace).toHaveBeenCalledWith("/rides");
});

test("a rider can still be rated after the payment, or not at all", async () => {
  mockRide = ride("COMPLETED");
  mockApi.markPaymentReceived.mockResolvedValue(ride("COMPLETED", { payment_status: "COLLECTED" }));
  mockApi.rateRider.mockResolvedValue(undefined);
  const view = await renderTrip();

  await fireEvent.press(view.getByText("Confirm payment"));
  await waitFor(() => expect(view.getByText("Finish")).toBeTruthy());
  expect(mockApi.rateRider).not.toHaveBeenCalled();
  await fireEvent.press(view.getByLabelText("5 of 5 stars"));
  expect(view.getByText("Skip")).toBeTruthy();
  await fireEvent.press(view.getByText("Submit"));

  await waitFor(() => expect(mockApi.rateRider).toHaveBeenCalledWith("0e1f2a3b-1111", 5));
});

test("cancelling from Help asks for a reason, and says what happens next", async () => {
  mockRide = ride("CAPTAIN_ASSIGNED", { pickup_at: "2027-01-13T01:00:00Z" });
  mockApi.cancelAsCaptain.mockResolvedValue(undefined);
  const view = await renderTrip();

  await fireEvent.press(view.getByText("Help"));
  await fireEvent.press(view.getByText("Cancel this trip"));
  await fireEvent.press(view.getByText("Confirm cancellation"));
  expect(mockApi.cancelAsCaptain).not.toHaveBeenCalled();
  await fireEvent.press(view.getByText("Vehicle problem"));
  await fireEvent.press(view.getByText("Confirm cancellation"));

  await waitFor(() => expect(view.getByText("Trip cancelled")).toBeTruthy());
  expect(mockApi.cancelAsCaptain).toHaveBeenCalledWith("0e1f2a3b-1111", "VEHICLE_ISSUE");
  await fireEvent.press(view.getByText("Back to duty"));
  expect(mockReplace).toHaveBeenCalledWith("/rides");
});

test("on the road the safety page has SOS and 112, and no cancelling", async () => {
  mockRide = ride("IN_TRIP");
  mockApi.raiseCaptainSos.mockResolvedValue({ sos_id: "s1", emergency_number: "112" });
  const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
  const view = await renderTrip();

  await fireEvent.press(view.getByText("Safety"));
  expect(view.queryByText("Cancel this trip")).toBeNull();
  await fireEvent.press(view.getByText("Call 112"));
  expect(open).toHaveBeenCalledWith("tel:112");
  await fireEvent.press(view.getByText("Emergency SOS"));
  expect(mockApi.raiseCaptainSos).not.toHaveBeenCalled();
  await fireEvent.press(await view.findByText("Send SOS"));

  await waitFor(() => expect(mockApi.raiseCaptainSos).toHaveBeenCalledWith("0e1f2a3b-1111"));
  open.mockRestore();
});

test("with no trip, says so", async () => {
  mockRide = null;

  expect((await renderTrip()).getByText("You don't have a ride right now.")).toBeTruthy();
});
