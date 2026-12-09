import { fireEvent, render, renderHook, waitFor } from "@testing-library/react-native";

import { homeAvailability } from "./use-home-availability";
import { PickupDropTile, usePickupDropOnHome } from "./pickup-drop-entry";
import { resetOpenRideCheck } from "./use-land-on-open-ride";

const mockPush = jest.fn();
const mockFindOpenRide = jest.fn();
let mockStatus = "signedIn";
const ALL = { rides: true, parcel: true, rental: true, outstation: true };
const NONE = { rides: false, parcel: false, rental: false, outstation: false };
let mockAvailability = ALL;
let mockRidesOpen: boolean | undefined = true;

jest.mock("./queries", () => ({
  findOpenRide: () => mockFindOpenRide(),
  useRidesAccess: () => ({ data: mockRidesOpen === undefined ? undefined : { open: mockRidesOpen } }),
}));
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
  mockRidesOpen = true;
  resetOpenRideCheck();
});

describe("the Pick up & Drop tile in Home's services", () => {
  test("opens the page that offers Ride, Parcel, Rental and Outstation", async () => {
    const view = await render(<PickupDropTile />);

    expect(view.getByText("Pick up & Drop")).toBeTruthy();
    await fireEvent.press(view.getByLabelText("Pick up & Drop"));
    expect(mockPush).toHaveBeenLastCalledWith("/rides/start");
  });

  test("a signed-out tap signs in first, then opens that page", async () => {
    mockStatus = "signedOut";

    const view = await render(<PickupDropTile />);

    await fireEvent.press(view.getByLabelText("Pick up & Drop"));
    expect(mockPush).toHaveBeenLastCalledWith("/login?next=%2Frides%2Fstart");
  });
});

describe("whether Home shows the tile (D21)", () => {
  test("shown while anything can be booked here", async () => {
    mockAvailability = { ...NONE, outstation: true };

    const { result } = await renderHook(() => usePickupDropOnHome());

    expect(result.current).toBe(true);
  });

  test("hidden while Rides is not open to this customer (RIDES_ACCESS), even where it can be booked", async () => {
    mockRidesOpen = false;

    const { result } = await renderHook(() => usePickupDropOnHome());

    expect(result.current).toBe(false);
  });

  test("hidden until the server says whether Rides is open", async () => {
    mockRidesOpen = undefined;

    const { result } = await renderHook(() => usePickupDropOnHome());

    expect(result.current).toBe(false);
  });

  test("hidden where nothing can be booked", async () => {
    mockAvailability = NONE;

    const { result } = await renderHook(() => usePickupDropOnHome());

    expect(result.current).toBe(false);
  });
});

describe("reopening the app (brief §5.11, item 9)", () => {
  test("lands on the ride still going, once per launch", async () => {
    mockFindOpenRide.mockResolvedValue("ride-7");

    await renderHook(() => usePickupDropOnHome());
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith("/rides/ride/ride-7"));

    await renderHook(() => usePickupDropOnHome()); // back on Home from the ride: no bounce
    expect(mockFindOpenRide).toHaveBeenCalledTimes(1);
  });

  test("a signed-out customer is not checked for an open ride", async () => {
    mockStatus = "signedOut";

    await renderHook(() => usePickupDropOnHome());

    expect(mockFindOpenRide).not.toHaveBeenCalled();
  });

  test("no open-ride check while Rides is not open to this customer", async () => {
    mockRidesOpen = false;
    mockFindOpenRide.mockResolvedValue("ride-8");

    await renderHook(() => usePickupDropOnHome());

    expect(mockFindOpenRide).not.toHaveBeenCalled();
  });

  test("a hidden tile still lands the customer on a ride that is going", async () => {
    mockAvailability = NONE;
    mockFindOpenRide.mockResolvedValue("ride-9");

    await renderHook(() => usePickupDropOnHome());

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith("/rides/ride/ride-9"));
  });
});

describe("what the server's answer means for Home (D21)", () => {
  const none = { vehicle_types: [], parcel: [], rental: [], outstation: [] };

  it("decides each option by its own list", () => {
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

  it("keeps every option while nothing is known: no location, loading, or an error", () => {
    expect(homeAvailability(undefined)).toEqual(ALL);
  });
});
