import { fireEvent, render } from "@testing-library/react-native";
import { Share } from "react-native";

import { canRiderCancel, rideStage } from "../ride-stage";
import { ConfirmProvider } from "@vsolve/mobile-ui";

import { RideScreen } from "./RideScreen";

const mockReplace = jest.fn();
const mockDismissTo = jest.fn();
const mockCancel = jest.fn();
let mockRide: Record<string, unknown>;
const spies: jest.SpyInstance[] = [];

jest.mock("expo-router", () => ({
  useRouter: () => ({ replace: mockReplace, dismissTo: mockDismissTo }),
  useLocalSearchParams: () => ({ rideId: "ride-1" }),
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
  rateCaptain: jest.fn(),
  raiseRiderSos: jest.fn(),
  rideKey: (id: string) => ["rides", "ride", id],
  useAvailability: () => ({ data: undefined }),
  useRide: () => ({ isPending: false, isError: false, data: mockRide, refetch: jest.fn() }),
}));

const CAPTAIN = {
  name: "Ravi Kumar",
  photo_url: null,
  rating: 4.6,
  phone_number: "+919000077701",
  vehicle: { vehicle_type: "BIKE", registration_number: "TS09AB1234", make_model: "Honda Shine", colour: "White" },
  position: null,
  eta_s: null,
};

function parcelRide(state: string, extra: Record<string, unknown> = {}, parcel: Record<string, unknown> = {}) {
  return {
    id: "ride-1",
    kind: "PARCEL",
    state,
    vehicle_type: "BIKE",
    pickup: { latitude: "17.44", longitude: "78.35", address: "Gachibowli Stadium" },
    drop: { latitude: "17.45", longitude: "78.38", address: "Hitec City" },
    route_polyline: "",
    emergency_number: "112",
    my_rating: null,
    payment_status: "DUE",
    fare_paise: 5100,
    final_fare_paise: null,
    captain: null,
    otp: null,
    searching_again: false,
    cancelled_by: "",
    cancel_reason: "",
    parcel: {
      mode: "SEND",
      payer: "SENDER",
      pin_required: true,
      payment_point: "PICKUP",
      arrived_at_drop_at: null,
      return_fare_paise: null,
      return_payment_status: null,
      delivery_pin: null,
      ...parcel,
    },
    ...extra,
  };
}

async function renderRide() {
  const { QueryClient, QueryClientProvider } = jest.requireActual("@tanstack/react-query");
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false, gcTime: Infinity } } });
  return render(
    <QueryClientProvider client={client}>
      <ConfirmProvider>
        <RideScreen />
      </ConfirmProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mockReplace.mockClear();
  mockDismissTo.mockClear();
  mockCancel.mockReset();
  mockRide = parcelRide("SEARCHING");
});

afterEach(() => {
  while (spies.length) spies.pop()?.mockRestore();
});

describe("the stages of a parcel", () => {
  it("keeps the booker's polling and cancel rules for the new states", () => {
    expect(rideStage("RETURNING")).toBe("returning");
    expect(rideStage("RETURNED")).toBe("returned");
    expect(canRiderCancel("returning")).toBe(false); // no cancel once it is picked up (D15)
    expect(canRiderCancel("returned")).toBe(false);
  });

  it("says it is looking for a captain", async () => {
    const view = await renderRide();

    expect(view.getByText("Finding your captain…")).toBeTruthy();
    expect(view.getByLabelText("Parcel stage: Finding a captain")).toBeTruthy();
    expect(view.queryByText("Pickup PIN")).toBeNull();
  });

  it("shows only the pickup PIN while a captain is coming, though the server sent the delivery PIN too", async () => {
    mockRide = parcelRide("CAPTAIN_ASSIGNED", { captain: CAPTAIN, otp: "4821" }, { delivery_pin: "7305" });
    const view = await renderRide();

    expect(view.getByText("Ravi is on the way")).toBeTruthy();
    expect(view.getByText("Give the pickup PIN to your captain when you meet.")).toBeTruthy();
    expect(view.getByLabelText("Parcel stage: Captain on the way")).toBeTruthy();
    expect(view.getByText("Pickup PIN")).toBeTruthy();
    // The digits large in one bar, read out one by one.
    expect(view.getByLabelText(/^Pickup PIN 4 8 2 1/)).toBeTruthy();
    expect(view.getByText("The sender gives this PIN to the captain at pickup.")).toBeTruthy();
    // One code at a time, so the delivery PIN is never handed over at the pickup.
    expect(view.queryByText("Delivery PIN")).toBeNull();
    expect(view.queryByText("Start code")).toBeNull(); // a ride's wording is not used
  });

  it("shows no code once picked up when PIN confirmation is off", async () => {
    mockRide = parcelRide("IN_TRIP", { captain: CAPTAIN }, { pin_required: false, delivery_pin: null });
    const view = await renderRide();

    expect(view.queryByText("Pickup PIN")).toBeNull();
    expect(view.queryByText("Delivery PIN")).toBeNull();
  });

  it("shares the pickup PIN, then the delivery PIN, with a ready-made message", async () => {
    const share = jest.spyOn(Share, "share").mockResolvedValue({ action: "sharedAction", activityType: undefined });
    spies.push(share);
    mockRide = parcelRide("CAPTAIN_ASSIGNED", { captain: CAPTAIN, otp: "4821" }, { delivery_pin: "7305" });
    const coming = await renderRide();
    await fireEvent.press(coming.getByLabelText("Share Pickup PIN"));

    mockRide = parcelRide("IN_TRIP", { captain: CAPTAIN }, { delivery_pin: "7305" });
    const picked = await renderRide();
    await fireEvent.press(picked.getByLabelText("Share Delivery PIN"));

    expect(share).toHaveBeenNthCalledWith(1, {
      message: "V Solve Hub Pick up & Drop · Ravi Kumar · Honda Shine · TS09AB1234\nPickup PIN 4821",
    });
    expect(share).toHaveBeenNthCalledWith(2, {
      message: "V Solve Hub Pick up & Drop · Ravi Kumar · Honda Shine · TS09AB1234\nDelivery PIN 7305",
    });
  });

  it("tells the drop to pay first when the receiver pays", async () => {
    const share = jest.spyOn(Share, "share").mockResolvedValue({ action: "sharedAction", activityType: undefined });
    spies.push(share);
    mockRide = parcelRide("IN_TRIP", { captain: CAPTAIN }, { payer: "RECEIVER", payment_point: "DROP", delivery_pin: "7305" });
    const view = await renderRide();

    await fireEvent.press(view.getByLabelText("Share Delivery PIN"));

    expect(share).toHaveBeenCalledWith({
      message:
        "V Solve Hub Pick up & Drop · Ravi Kumar · Honda Shine · TS09AB1234\n" +
        "Delivery PIN 7305. Pay ₹51 by cash or UPI before handover.",
    });
  });

  it("says who pays and where, instead of 'cash to your captain'", async () => {
    mockRide = parcelRide("CAPTAIN_ASSIGNED", { captain: CAPTAIN, otp: "4821" }, { payer: "RECEIVER", payment_point: "DROP" });
    const view = await renderRide();

    expect(view.getByText("₹51 · Receiver pays")).toBeTruthy();
    await fireEvent.press(view.getByLabelText(/^Parcel details/));
    expect(view.getByText("Receiver pays the captain at the drop")).toBeTruthy();
    expect(view.queryByText("Cash or UPI to your captain")).toBeNull();
  });

  it("with the captain's time known, puts the time to pickup first", async () => {
    mockRide = parcelRide("CAPTAIN_ASSIGNED", { captain: { ...CAPTAIN, eta_s: 240 }, otp: "4821" });
    const view = await renderRide();

    expect(view.getByText("Pickup in 4 min")).toBeTruthy();
    expect(view.getByText(/^Ravi is coming for your parcel · /)).toBeTruthy();
  });


  it("has no Share trip button: each code has its own Share", async () => {
    mockRide = parcelRide("CAPTAIN_ASSIGNED", { captain: CAPTAIN, otp: "4821" });
    const view = await renderRide();

    // One Share for the one code shown (the pickup PIN), and none for the trip, also in the sheets.
    expect(view.getByLabelText("Share Pickup PIN")).toBeTruthy();
    await fireEvent.press(view.getByLabelText(/^Parcel details/));
    expect(view.queryByText("Share trip status")).toBeNull();
    expect(view.getByLabelText("Safety tools")).toBeTruthy();
  });


  it("names picked up and at the drop", async () => {
    mockRide = parcelRide("IN_TRIP", { captain: CAPTAIN }, { delivery_pin: "7305" });
    const picked = await renderRide();
    expect(picked.getByLabelText("Parcel stage: Picked up")).toBeTruthy();
    expect(picked.getByText("Your parcel is on its way")).toBeTruthy();
    expect(picked.queryByText("Pickup PIN")).toBeNull();
    expect(picked.getByLabelText(/^Delivery PIN 7 3 0 5/)).toBeTruthy();
    expect(picked.getByText("Share only with the receiver.")).toBeTruthy();

    mockRide = parcelRide("IN_TRIP", { captain: CAPTAIN }, { arrived_at_drop_at: "2026-11-23T10:00:00Z", delivery_pin: "7305" });
    const atDrop = await renderRide();
    expect(atDrop.getByLabelText("Parcel stage: At drop")).toBeTruthy();
    expect(atDrop.getByText("Your parcel is at the drop")).toBeTruthy();
    expect(atDrop.getByLabelText(/^Delivery PIN 7 3 0 5/)).toBeTruthy();
  });

  it("cannot be cancelled once picked up", async () => {
    mockRide = parcelRide("IN_TRIP", { captain: CAPTAIN });
    const view = await renderRide();

    await fireEvent.press(view.getByLabelText(/^Parcel details/));
    expect(view.queryByText("Cancel parcel")).toBeNull();
    expect(view.getByText("Get help")).toBeTruthy();
  });

  it("can be cancelled while a captain is coming", async () => {
    mockRide = parcelRide("CAPTAIN_ASSIGNED", { captain: CAPTAIN, otp: "4821" });
    const view = await renderRide();

    await fireEvent.press(view.getByLabelText(/^Parcel details/));
    expect(view.getByText("Cancel parcel")).toBeTruthy();
  });
});

describe("the way back", () => {
  it("shows the pickup PIN again, the return fare, and keeps the map", async () => {
    mockRide = parcelRide(
      "RETURNING",
      { captain: CAPTAIN, otp: "4821", final_fare_paise: 8100 },
      { return_fare_paise: 3000, return_payment_status: "DUE" },
    );
    const view = await renderRide();

    expect(view.getByText("Your parcel is coming back")).toBeTruthy();
    expect(view.getByLabelText("Parcel stage: Returning")).toBeTruthy();
    expect(view.getByLabelText(/^Pickup PIN 4 8 2 1/)).toBeTruthy();
    expect(view.getByText("Use this PIN to take the parcel back.")).toBeTruthy();
    await fireEvent.press(view.getByLabelText(/^Parcel details/));
    expect(view.getByText("Delivery fare")).toBeTruthy();
    expect(view.getByText("₹51")).toBeTruthy();
    expect(view.getByText("Return trip")).toBeTruthy();
    expect(view.getByText("₹30")).toBeTruthy();
    expect(view.getByText("Still to pay · Sender pays the captain at the pickup")).toBeTruthy();
    expect(view.getByText("₹81")).toBeTruthy();
    expect(view.queryByText("Cancel parcel")).toBeNull();
  });

  it("asks only for the return when the delivery fare is already paid", async () => {
    mockRide = parcelRide(
      "RETURNING",
      { captain: CAPTAIN, otp: "4821", final_fare_paise: 8100, payment_status: "COLLECTED" },
      { return_fare_paise: 3000, return_payment_status: "DUE" },
    );
    const view = await renderRide();

    expect(view.getByText("₹30 · Sender pays")).toBeTruthy();
    await fireEvent.press(view.getByLabelText(/^Parcel details/));
    expect(view.getByText("Delivery fare, paid")).toBeTruthy();
    expect(view.getAllByText("₹30")).toHaveLength(2);
    expect(view.getByText("Still to pay · Sender pays the captain at the pickup")).toBeTruthy();
    expect(view.queryByText("₹81")).toBeNull();
  });

  it("ends with Parcel returned", async () => {
    mockRide = parcelRide("RETURNED", { captain: CAPTAIN }, { return_fare_paise: 3000 });
    const view = await renderRide();

    expect(view.getByText("Parcel returned")).toBeTruthy();
    expect(view.getByText("Your parcel is back at the pickup.")).toBeTruthy();
    expect(view.getByText("Ravi Kumar")).toBeTruthy();
    await fireEvent.press(view.getByText("Done"));
    // Back to the Pick up & Drop home, on its Parcel tab (V28).
    expect(mockDismissTo).toHaveBeenCalledWith({ pathname: "/rides/start", params: { tab: "PARCEL" } });
    expect(mockReplace).not.toHaveBeenCalledWith("/");
  });
});

describe("how it ends", () => {
  it("is Parcel delivered, with a rating sheet that is about the delivery and not payment", async () => {
    mockRide = parcelRide("COMPLETED", { captain: CAPTAIN, final_fare_paise: 5300 });
    const view = await renderRide();

    // The page's headline and the sheet's title.
    expect(view.getAllByText("Parcel delivered")).toHaveLength(2);
    expect(view.getByText("How was your delivery with Ravi?")).toBeTruthy();
    expect(view.queryByText("Pay Ravi by cash or UPI")).toBeNull();
    expect(view.queryByText("Fare breakdown")).toBeNull();
  });

  it("explains when the captain could not take the item, and that nobody was charged", async () => {
    mockRide = parcelRide("CANCELLED", { captain: CAPTAIN, cancelled_by: "CAPTAIN", cancel_reason: "ITEM_NOT_ALLOWED" });
    const view = await renderRide();

    expect(view.getByText("Parcel not taken")).toBeTruthy();
    expect(view.getByText("Ravi Kumar")).toBeTruthy(); // the captain who came, as in the preview
    expect(
      view.getByText(
        "Your captain couldn't take this item because it doesn't follow the package guidelines. You were not charged.",
      ),
    ).toBeTruthy();

    await fireEvent.press(view.getByText("Review package guidelines"));
    expect(view.getByText("Package guidelines")).toBeTruthy();
  });

  it("offers the guidelines only when the item was refused", async () => {
    mockRide = parcelRide("CANCELLED", { cancelled_by: "RIDER", cancel_reason: "CHANGED_MIND" });

    expect((await renderRide()).queryByText("Review package guidelines")).toBeNull();
  });

  it("says who cancelled", async () => {
    mockRide = parcelRide("CANCELLED", { cancelled_by: "RIDER", cancel_reason: "CHANGED_MIND" });
    const you = await renderRide();
    expect(you.getByText("You cancelled this parcel.")).toBeTruthy();
    expect(you.queryByLabelText(/^Parcel stage/)).toBeNull(); // the finished page has no stage line
    expect(you.queryByText("Ravi Kumar")).toBeNull(); // no captain had been assigned

    mockRide = parcelRide("CANCELLED", { cancelled_by: "OPERATIONS", cancel_reason: "x" });
    const support = await renderRide();
    expect(support.getByText("VSolve support cancelled this parcel.")).toBeTruthy();
  });

  it("goes back to choosing a parcel vehicle after No captain nearby", async () => {
    mockRide = parcelRide("NO_CAPTAIN_FOUND");
    const view = await renderRide();

    await fireEvent.press(view.getByText("Try again"));

    expect(mockReplace).toHaveBeenCalledWith(expect.objectContaining({ pathname: "/rides/parcel/choose" }));
  });
});

describe("a ride is unchanged", () => {
  it("still uses its own words and the start code", async () => {
    mockRide = {
      ...parcelRide("CAPTAIN_ASSIGNED", { captain: CAPTAIN, otp: "4821" }),
      kind: "RIDE",
      parcel: null,
    };
    const view = await renderRide();

    expect(view.getByText("Start code")).toBeTruthy();
    expect(view.queryByText("Pickup PIN")).toBeNull();
    await fireEvent.press(view.getByLabelText(/^Ride details/));
    expect(view.getByText("Share trip status")).toBeTruthy();
    expect(view.getByText("Cash or UPI to your captain")).toBeTruthy();
  });
});
