import { fireEvent, render, waitFor } from "@testing-library/react-native";

import { homeAvailability } from "./use-home-availability";
import { PickupDropEntry } from "./pickup-drop-entry";
import { resetOpenRideCheck } from "./use-land-on-open-ride";

const mockPush = jest.fn();
const mockFindOpenRide = jest.fn();
let mockStatus = "signedIn";
const ALL = { rides: true, parcel: true, rental: true, outstation: true };
let mockAvailability = ALL;

jest.mock("./queries", () => ({ findOpenRide: () => mockFindOpenRide() }));
jest.mock("./use-home-availability", () => ({
  ...jest.requireActual("./use-home-availability"),
  useHomeAvailability: () => mockAvailability,
}));
jest.mock("@vsolve/mobile-core", () => ({
  useAuthStore: (select: (state: { status: string }) => unknown) => select({ status: mockStatus }),
}));
jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush }) }));

beforeEach(() => {
  mockPush.mockClear();
  mockFindOpenRide.mockReset().mockResolvedValue(null);
  mockStatus = "signedIn";
  mockAvailability = ALL;
  resetOpenRideCheck();
});

describe("the ride tiles on Home", () => {
  test("shows Ride, Parcel, Rental and Outstation, each opening its own booking", async () => {
    const view = await render(<PickupDropEntry />);

    await fireEvent.press(view.getByLabelText("Ride"));
    expect(mockPush).toHaveBeenLastCalledWith("/rides");
    await fireEvent.press(view.getByLabelText("Parcel"));
    expect(mockPush).toHaveBeenLastCalledWith("/rides/parcel");
    await fireEvent.press(view.getByLabelText("Rental"));
    expect(mockPush).toHaveBeenLastCalledWith("/rides?tab=RENTAL");
    await fireEvent.press(view.getByLabelText("Outstation"));
    expect(mockPush).toHaveBeenLastCalledWith("/rides?tab=OUTSTATION");
  });

  test("shows only the tiles the server says run here (D21)", async () => {
    mockAvailability = { rides: true, parcel: false, rental: false, outstation: true };

    const view = await render(<PickupDropEntry />);

    expect(view.getByLabelText("Ride")).toBeTruthy();
    expect(view.getByLabelText("Outstation")).toBeTruthy();
    expect(view.queryByLabelText("Parcel")).toBeNull();
    expect(view.queryByLabelText("Rental")).toBeNull();
  });

  test("is hidden where nothing can be booked (D21)", async () => {
    mockAvailability = { rides: false, parcel: false, rental: false, outstation: false };

    expect((await render(<PickupDropEntry />)).queryByLabelText("Ride")).toBeNull();
  });

  test("is shown to a signed-out customer, and a tap signs in first, then opens that booking", async () => {
    mockStatus = "signedOut";

    const view = await render(<PickupDropEntry />);

    await fireEvent.press(view.getByLabelText("Ride"));
    expect(mockPush).toHaveBeenLastCalledWith("/login?next=%2Frides");
    await fireEvent.press(view.getByLabelText("Rental"));
    expect(mockPush).toHaveBeenLastCalledWith("/login?next=%2Frides%3Ftab%3DRENTAL");
  });
});

describe("reopening the app (brief §5.11, item 9)", () => {
  test("lands on the ride still going, once per launch", async () => {
    mockFindOpenRide.mockResolvedValue("ride-7");

    await render(<PickupDropEntry />);
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith("/rides/ride/ride-7"));

    await render(<PickupDropEntry />); // back on Home from the ride: no bounce
    expect(mockFindOpenRide).toHaveBeenCalledTimes(1);
  });

  test("a signed-out customer is not checked for an open ride", async () => {
    mockStatus = "signedOut";

    await render(<PickupDropEntry />);

    expect(mockFindOpenRide).not.toHaveBeenCalled();
  });

  test("hidden tiles still land the customer on a ride that is going", async () => {
    mockAvailability = { rides: false, parcel: false, rental: false, outstation: false };
    mockFindOpenRide.mockResolvedValue("ride-9");

    await render(<PickupDropEntry />);

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith("/rides/ride/ride-9"));
  });
});

describe("what the server's answer means for Home (D21)", () => {
  const none = { vehicle_types: [], parcel: [], rental: [], outstation: [] };

  it("decides each tile by its own list", () => {
    expect(homeAvailability({ ...none, vehicle_types: ["BIKE"] })).toEqual({
      rides: true,
      parcel: false,
      rental: false,
      outstation: false,
    });
    expect(homeAvailability({ ...none, parcel: [{}], rental: [{}] })).toEqual({
      rides: false,
      parcel: true,
      rental: true,
      outstation: false,
    });
    expect(homeAvailability({ ...none, outstation: ["CAB"] })).toEqual({
      rides: false,
      parcel: false,
      rental: false,
      outstation: true,
    });
  });

  it("keeps every tile while nothing is known: no location, loading, or an error", () => {
    expect(homeAvailability(undefined)).toEqual(ALL);
  });
});
