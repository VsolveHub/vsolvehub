import { fireEvent, render, waitFor } from "@testing-library/react-native";

import { canEditVehicle, vehicleProblems, EMPTY_VEHICLE } from "../model/vehicle";
import { CaptainHome } from "./captain-home";
import { RideHistory } from "./ride-history";
import { TripDetailsScreen } from "./trip-details-screen";
import { VehicleScreen } from "./vehicle-screen";

const mockPush = jest.fn();
const mockSave = jest.fn();
const mockOffDuty = jest.fn();
let mockStatus: Record<string, unknown>;
let mockHistory: Record<string, unknown>;
let mockRide: Record<string, unknown> | null = null;

jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush, back: jest.fn() }) }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("@tanstack/react-query", () => ({
  ...jest.requireActual("@tanstack/react-query"),
  useQuery: () => ({ data: { rides: 2, earned_paise: 10200, cash_collected_paise: 9000 }, isError: false }),
  useQueryClient: () => ({ invalidateQueries: jest.fn() }),
  useMutation: () => ({ mutate: mockOffDuty, isPending: false, isError: false }),
}));
const mockTurnOn = jest.fn();
const mockGoOnDuty = jest.fn();
let mockSwitchOn = true;
jest.mock("../duty", () => ({
  START_FAILED_MESSAGE: "Couldn't start location. Try again.",
  goOffDuty: jest.fn(),
  goOnDuty: () => mockGoOnDuty(),
  locationSwitchOn: async () => mockSwitchOn,
  turnOnLocation: () => mockTurnOn(),
}));
// What this phone has done for duty: the one-time setup is done, or not yet.
const SETUP_DONE = {
  disclosureSeen: true,
  location: "precise",
  notifications: "granted",
  notificationsAsked: true,
  batterySeen: true,
};
let mockSetup: Record<string, unknown> = { ...SETUP_DONE, disclosureSeen: false };
jest.mock("../setup-state", () => ({ readSetup: async () => mockSetup }));
jest.mock("react-native-maps", () => {
  const { View } = jest.requireActual("react-native");
  return { __esModule: true, default: View, Marker: View, Polyline: View };
});
jest.mock("@/features/job-alerts/view/job-alerts-banner", () => {
  const { Text } = jest.requireActual("react-native");
  return { JobAlertsBanner: () => <Text>Job alerts check</Text> };
});
jest.mock("expo-device", () => ({ manufacturer: "realme" }));
jest.mock("expo-intent-launcher", () => ({ startActivityAsync: jest.fn(), ActivityAction: {} }));
jest.mock("../queries", () => ({
  useCaptainStatus: () => mockStatus,
  useSaveVehicle: () => ({ mutate: mockSave, isPending: false, isError: false }),
  useCaptainHistory: () => mockHistory,
  useEarnings: (period: string) => ({
    data: period === "today" ? { rides: 2, earned_paise: 10200 } : { rides: 9, earned_paise: 45600 },
    isError: false,
  }),
  useCurrentRide: () => ({ data: { ride: mockRide } }),
}));

const APPROVED = {
  approval: "APPROVED",
  is_approved: true,
  vehicle: { vehicle_type: "BIKE", registration_number: "TS09AB1234", make_model: "Honda Shine", colour: "Black" },
  active_pass: null,
  queued_pass: null,
  on_duty: false,
  duty_started_at: null,
  fee_due: {
    total_paise: 900,
    days: [{ id: "f1", day: "2026-11-10", earned_paise: 8000, fee_paise: 900, paid_at: null }],
  },
  blocked_reasons: ["fee_due"],
  server_now: "2026-11-11T10:00:00+05:30",
  last_duty_end: null,
};

beforeEach(() => {
  mockSwitchOn = true;
  mockSetup = { ...SETUP_DONE, disclosureSeen: false }; // first duty on this phone
  mockGoOnDuty.mockReset().mockResolvedValue(undefined);
  mockTurnOn.mockReset();
  mockRide = null;
  mockOffDuty.mockClear();
  mockPush.mockClear();
  mockSave.mockClear();
  mockStatus = { isPending: false, isError: false, data: APPROVED, refetch: jest.fn() };
  mockHistory = { isPending: false, isError: false, data: { results: [] }, refetch: jest.fn() };
});

describe("vehicle rules", () => {
  it("can change only while the application is a draft or sent back", () => {
    expect(canEditVehicle("DRAFT")).toBe(true);
    expect(canEditVehicle("CHANGES_REQUIRED")).toBe(true);
    expect(canEditVehicle("SUBMITTED")).toBe(false);
    expect(canEditVehicle("APPROVED")).toBe(false);
  });

  it("asks for every field", () => {
    expect(Object.keys(vehicleProblems(EMPTY_VEHICLE)).sort()).toEqual(
      ["colour", "make_model", "registration_number", "vehicle_type"].sort(),
    );
    expect(
      vehicleProblems({ vehicle_type: "AUTO", registration_number: "ts 09 ab 1", make_model: "Bajaj RE", colour: "Green" }),
    ).toEqual({});
  });
});

describe("VehicleScreen", () => {
  it("shows a loading state, then an error with a retry", async () => {
    mockStatus = { isPending: true };
    expect((await render(<VehicleScreen />)).queryByText("Vehicle type")).toBeNull();

    mockStatus = { isPending: false, isError: true, error: new Error("down"), refetch: jest.fn() };
    expect((await render(<VehicleScreen />)).getByText("We couldn't load your details")).toBeTruthy();
  });

  it("saves a complete vehicle from a draft and refuses an incomplete one", async () => {
    mockStatus = { isPending: false, isError: false, data: { ...APPROVED, approval: "DRAFT", vehicle: null } };
    const view = await render(<VehicleScreen />);

    await fireEvent.press(view.getByText("Save and continue"));
    expect(mockSave).not.toHaveBeenCalled();
    expect(view.getByText("Choose your vehicle type.")).toBeTruthy();

    await fireEvent.press(view.getByText("Auto"));
    await fireEvent.changeText(view.getByPlaceholderText("TS 09 AB 1234"), "TS 09 ZZ 7");
    await fireEvent.changeText(view.getByPlaceholderText("Honda Shine"), "Bajaj RE");
    await fireEvent.changeText(view.getByPlaceholderText("Black"), "Green");
    await fireEvent.press(view.getByText("Save and continue"));

    expect(mockSave).toHaveBeenCalledWith(
      { vehicle_type: "AUTO", registration_number: "TS 09 ZZ 7", make_model: "Bajaj RE", colour: "Green" },
      expect.anything(),
    );
  });

  it("is read-only once the application is sent", async () => {
    mockStatus = { isPending: false, isError: false, data: { ...APPROVED, approval: "SUBMITTED" } };
    const view = await render(<VehicleScreen />);

    expect(view.getByText(/can't be changed while your application is being reviewed/)).toBeTruthy();
    expect(view.queryByText("Save and continue")).toBeNull();
  });
});

describe("CaptainHome", () => {
  it("says why duty is blocked and shows the vehicle and today's money", async () => {
    const view = await render(<CaptainHome />);

    expect(view.getByText("You're off duty")).toBeTruthy();
    expect(view.getByText("You earned ₹80 yesterday. Pay ₹9 to go on duty.")).toBeTruthy();
    expect(view.getByText(/TS09AB1234/)).toBeTruthy();
    // Today's card: earned, rides and cash collected.
    expect(view.getByText("₹102")).toBeTruthy();
    expect(view.getByText("2")).toBeTruthy();
    expect(view.getByText("₹90")).toBeTruthy();
  });

  it("opens Wallet to pay the fee", async () => {
    const view = await render(<CaptainHome />);

    await fireEvent.press(view.getByText("Open Wallet"));

    expect(mockPush).toHaveBeenCalledWith("/rides/wallet");
  });

  it("names the date for an older day, and gives the total for several", async () => {
    const [day] = APPROVED.fee_due.days;
    const older = { ...day, id: "f0", day: "2026-11-08" };
    const withDue = (fee_due: unknown) => ({ isPending: false, isError: false, data: { ...APPROVED, fee_due } });
    mockStatus = withDue({ total_paise: 900, days: [older] });
    const view = await render(<CaptainHome />);
    expect(view.getByText(/^You earned ₹80 on .*8.*\. Pay ₹9 to go on duty\.$/)).toBeTruthy();

    mockStatus = withDue({ total_paise: 1800, days: [older, day] });
    await view.rerender(<CaptainHome />);
    expect(view.getByText("You have fees for 2 days. Pay ₹18 to go on duty.")).toBeTruthy();
  });

  it("says duty ended for the fee only until it is paid", async () => {
    const last_duty_end = { reason: "FEE_DUE", ended_at: "2026-11-11T00:01:00+05:30" };
    mockStatus = { isPending: false, isError: false, data: { ...APPROVED, last_duty_end } };
    const view = await render(<CaptainHome />);
    expect(view.getByText("You went off duty: you have a daily fee to pay.")).toBeTruthy();

    mockStatus = {
      isPending: false,
      isError: false,
      data: { ...APPROVED, last_duty_end, fee_due: null, blocked_reasons: [] },
    };
    await view.rerender(<CaptainHome />);
    expect(view.queryByText("You went off duty: you have a daily fee to pay.")).toBeNull();
    expect(view.getByText("Nothing to pay")).toBeTruthy();
  });

  it("shows an error with a retry", async () => {
    mockStatus = { isPending: false, isError: true, error: new Error("down"), refetch: jest.fn() };
    expect((await render(<CaptainHome />)).getByText("We couldn't load your captain details")).toBeTruthy();
  });

  it("carries Home's job alert check, so a ride-only captain is asked to set up the ring", async () => {
    const view = await render(<CaptainHome />);

    expect(view.getByText("Job alerts check")).toBeTruthy();
    expect(view.getByText("You're off duty")).toBeTruthy();
  });

  it("opens the duty steps when the one-time setup is not done yet", async () => {
    mockStatus = { isPending: false, isError: false, data: { ...APPROVED, blocked_reasons: [] } };
    const view = await render(<CaptainHome />);

    await fireEvent.press(view.getByText("Go on duty"));

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith("/rides/duty-setup"));
    expect(mockTurnOn).not.toHaveBeenCalled(); // location is on: no pop-up
  });

  it("with the phone's location off, shows Android's pop-up on the tap, then goes on to the setup", async () => {
    mockStatus = { isPending: false, isError: false, data: { ...APPROVED, blocked_reasons: [] } };
    mockSwitchOn = false;
    mockTurnOn.mockImplementation(async () => {
      mockSwitchOn = true; // the captain taps OK on the pop-up
    });
    const view = await render(<CaptainHome />);

    await fireEvent.press(view.getByText("Go on duty"));

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith("/rides/duty-setup"));
    expect(mockTurnOn).toHaveBeenCalledTimes(1);
  });

  it("stays on Home with one line when the captain declines the pop-up", async () => {
    mockStatus = { isPending: false, isError: false, data: { ...APPROVED, blocked_reasons: [] } };
    mockSwitchOn = false; // and it stays off: the captain declined
    const view = await render(<CaptainHome />);

    await fireEvent.press(view.getByText("Go on duty"));

    expect(await view.findByText("Turn on your phone's location to go on duty.")).toBeTruthy();
    expect(mockTurnOn).toHaveBeenCalledTimes(1);
    expect(mockPush).not.toHaveBeenCalledWith("/rides/duty-setup");
  });

  it("with the setup done, goes on duty right from Home, with no page in between", async () => {
    mockStatus = { isPending: false, isError: false, data: { ...APPROVED, blocked_reasons: [] } };
    mockSetup = SETUP_DONE;
    const view = await render(<CaptainHome />);

    await fireEvent.press(view.getByText("Go on duty"));

    await waitFor(() => expect(mockGoOnDuty).toHaveBeenCalledTimes(1));
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("says on Home why duty could not start", async () => {
    mockStatus = { isPending: false, isError: false, data: { ...APPROVED, blocked_reasons: [] } };
    mockSetup = SETUP_DONE;
    mockGoOnDuty.mockRejectedValue(new Error("Couldn't start location. Try again."));
    const view = await render(<CaptainHome />);

    await fireEvent.press(view.getByText("Go on duty"));

    expect(await view.findByText("Couldn't start location. Try again.")).toBeTruthy();
  });

  it("opens battery help as a sheet over Home, not a page", async () => {
    const view = await render(<CaptainHome />);

    await fireEvent.press(view.getByText("Battery help"));

    expect(await view.findByText("Keep VSolve running")).toBeTruthy();
    expect(mockPush).not.toHaveBeenCalled();
    await fireEvent.press(view.getByText("Done"));
    await waitFor(() => expect(view.queryByText("Keep VSolve running")).toBeNull());
  });

  it("offers Go off duty while on duty", async () => {
    mockStatus = { isPending: false, isError: false, data: { ...APPROVED, on_duty: true, blocked_reasons: [] } };
    const view = await render(<CaptainHome />);

    await fireEvent.press(view.getByText("Go off duty"));

    expect(view.getByText("You're on duty")).toBeTruthy();
    expect(mockOffDuty).toHaveBeenCalled();
  });

  it("keeps the captain on duty until the ride ends, so the GPS keeps going", async () => {
    mockStatus = { isPending: false, isError: false, data: { ...APPROVED, on_duty: true, blocked_reasons: [] } };
    mockRide = {
      id: "ride-in-trip",
      state: "IN_TRIP",
      pickup: { address: "Gachibowli Stadium" },
      drop: { address: "Hitec City" },
      fare_paise: 5100,
      rider: { name: "Priya", phone_number: null },
    };
    const view = await render(<CaptainHome />);

    expect(view.queryByText("Go off duty")).toBeNull();
    expect(view.getByText("Finish your ride before going off duty.")).toBeTruthy();
  });

  it("shows the accepted ride with the rider to call", async () => {
    mockRide = {
      state: "CAPTAIN_ASSIGNED",
      pickup: { address: "Gachibowli Stadium" },
      drop: { address: "Hitec City" },
      fare_paise: 5100,
      rider: { name: "Priya", phone_number: "+919999900000" },
    };
    const view = await render(<CaptainHome />);

    expect(view.getByText("Go to the pickup")).toBeTruthy();
    expect(view.getByLabelText("Pickup: Gachibowli Stadium")).toBeTruthy();
    expect(view.getByText("Call rider")).toBeTruthy();
    expect(mockPush).toHaveBeenCalledWith("/rides/trip"); // reopening mid-ride lands on the ride
  });

  it("says why the server ended duty", async () => {
    mockStatus = {
      isPending: false,
      isError: false,
      data: { ...APPROVED, last_duty_end: { reason: "LOCATION_STALE", ended_at: "2026-11-11T09:00:00Z" } },
    };
    const view = await render(<CaptainHome />);

    expect(view.getByText("You went off duty: we lost your location for 2 minutes.")).toBeTruthy();
  });
});

describe("RideHistory", () => {
  it("shows an empty state, then rides", async () => {
    expect((await render(<RideHistory />)).getByText("No trips yet")).toBeTruthy();

    mockHistory = {
      isPending: false,
      isError: false,
      refetch: jest.fn(),
      data: {
        results: [
          {
            id: "r1",
            state: "COMPLETED",
            vehicle_type: "BIKE",
            pickup_address: "Gachibowli",
            drop_address: "Hitec City",
            fare_paise: 5100,
            final_fare_paise: 5400,
            payment_status: "COLLECTED",
            created_at: "2026-11-11T09:00:00+05:30",
            completed_at: "2026-11-11T09:30:00+05:30",
            cancelled_by: "",
            earned_paise: 5400,
            rider_first_name: "Priya",
            rating_received: 5,
            route_polyline: "_p~iF~ps|U_ulLnnqC_mqNvxq`@",
          },
        ],
      },
    };
    const view = await render(<RideHistory />);
    expect(view.getByText("Completed")).toBeTruthy();
    expect(view.getByText("Gachibowli")).toBeTruthy(); // pickup and drop, one line each
    expect(view.getByText("Hitec City")).toBeTruthy();
    expect(view.getByText("₹54")).toBeTruthy(); // what this trip earned
    expect(view.getByText("Priya")).toBeTruthy(); // rider's first name and the rating received
    expect(view.getByLabelText("Rider gave 5 stars")).toBeTruthy();
  });

  it("opens a finished trip's details, and a trip still on in the trip screen", async () => {
    const trip = (id: string, state: string) => ({
      id,
      kind: "RIDE",
      state,
      vehicle_type: "BIKE",
      pickup_address: `From ${id}`,
      drop_address: "Hitec City",
      created_at: "2026-11-11T09:00:00+05:30",
      earned_paise: 0,
      rider_first_name: "",
      rating_received: null,
      route_polyline: "",
    });
    mockHistory = {
      isPending: false,
      isError: false,
      refetch: jest.fn(),
      data: { results: [trip("done", "COMPLETED"), trip("live", "IN_TRIP")] },
    };
    const view = await render(<RideHistory />);

    await fireEvent.press(view.getByText("From done"));
    expect(mockPush).toHaveBeenCalledWith({ pathname: "/rides/trip-details", params: { id: "done" } });
    await fireEvent.press(view.getByText("From live"));
    expect(mockPush).toHaveBeenCalledWith("/rides/trip");
  });

  it("shows today's and this week's totals above the trips", async () => {
    const view = await render(<RideHistory />);
    expect(view.getByText("Today")).toBeTruthy();
    expect(view.getByText("₹102")).toBeTruthy();
    expect(view.getByText("2 trips")).toBeTruthy();
    expect(view.getByText("This week")).toBeTruthy();
    expect(view.getByText("₹456")).toBeTruthy();
  });

  it("shows no earnings for a cancelled trip", async () => {
    mockHistory = {
      isPending: false,
      isError: false,
      refetch: jest.fn(),
      data: {
        results: [
          {
            id: "r2",
            kind: "RIDE",
            state: "CANCELLED",
            vehicle_type: "BIKE",
            pickup_address: "Gachibowli",
            drop_address: "Hitec City",
            fare_paise: 5100,
            final_fare_paise: null,
            payment_status: "PENDING",
            created_at: "2026-11-11T09:00:00+05:30",
            completed_at: null,
            cancelled_by: "RIDER",
            earned_paise: 0,
            rider_first_name: "Priya",
            rating_received: null,
            route_polyline: "",
          },
        ],
      },
    };
    const view = await render(<RideHistory />);
    expect(view.getByText("Cancelled")).toBeTruthy();
    expect(view.queryByText("₹0")).toBeNull();
  });
});

describe("RideHistory: parcels", () => {
  const row = (id: string, kind: string, state: string) => ({
    id,
    kind,
    state,
    vehicle_type: "BIKE",
    pickup_address: "Gachibowli",
    drop_address: "Hitec City",
    fare_paise: 5100,
    final_fare_paise: 5100,
    payment_status: "COLLECTED",
    created_at: "2026-11-23T09:00:00+05:30",
    completed_at: null,
    cancelled_by: "",
    earned_paise: 5100,
    rider_first_name: "",
    rating_received: null,
    route_polyline: "",
  });

  it("calls a parcel Delivered or Returned, with its kind, and a ride still Completed", async () => {
    mockHistory = {
      isPending: false,
      isError: false,
      refetch: jest.fn(),
      data: {
        results: [
          row("p1", "PARCEL", "COMPLETED"),
          row("p2", "PARCEL", "RETURNED"),
          row("p3", "PARCEL", "CANCELLED"),
          row("r1", "RIDE", "COMPLETED"),
        ],
      },
    };

    const view = await render(<RideHistory />);

    expect(view.getByText("Delivered")).toBeTruthy();
    expect(view.getByText("Returned")).toBeTruthy();
    expect(view.getByText("Cancelled")).toBeTruthy();
    expect(view.getByText("Completed")).toBeTruthy(); // the ride
    expect(view.getAllByText("Pick up & Drop")).toHaveLength(3);
  });

  it("shows no way to call anyone: the row carries no contact", async () => {
    mockHistory = {
      isPending: false,
      isError: false,
      refetch: jest.fn(),
      data: { results: [row("p1", "PARCEL", "COMPLETED")] },
    };

    const view = await render(<RideHistory />);

    expect(view.getByText("Gachibowli")).toBeTruthy();
    expect(view.queryByLabelText(/^Call /)).toBeNull();
  });
});

describe("TripDetailsScreen", () => {
  const trip = {
    id: "r1",
    kind: "RIDE",
    state: "COMPLETED",
    vehicle_type: "BIKE",
    pickup_address: "Gachibowli",
    drop_address: "Hitec City",
    created_at: "2026-11-11T09:00:00+05:30",
    earned_paise: 5400,
    rider_first_name: "Priya",
    rating_received: 4,
    route_polyline: "",
  };

  it("shows what the trip earned, the rider and the stars they gave", async () => {
    mockHistory = { isPending: false, isError: false, refetch: jest.fn(), data: { results: [trip] } };
    const view = await render(<TripDetailsScreen id="r1" />);

    expect(view.getByText("Trip details")).toBeTruthy();
    expect(view.getByText("₹54")).toBeTruthy();
    expect(view.getByText("Priya")).toBeTruthy();
    expect(view.getByLabelText("Rider gave 4 stars")).toBeTruthy();
  });

  it("says a cancelled trip earned nothing", async () => {
    mockHistory = {
      isPending: false,
      isError: false,
      refetch: jest.fn(),
      data: { results: [{ ...trip, state: "CANCELLED", earned_paise: 0, rating_received: null }] },
    };
    const view = await render(<TripDetailsScreen id="r1" />);

    expect(view.getByText("No earnings for this trip")).toBeTruthy();
    expect(view.queryByText("₹0")).toBeNull();
  });

  it("says so when the trip is no longer in the list", async () => {
    const view = await render(<TripDetailsScreen id="gone" />);

    expect(view.getByText("This trip is no longer in your list")).toBeTruthy();
  });
});
