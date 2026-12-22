import { act, fireEvent, render } from "@testing-library/react-native";

import { ChooseRideScreen } from "./ChooseRideScreen";
import { SHEET_COLLAPSED } from "./DragSheet";

const mockFit = jest.fn();
const mockRefetch = jest.fn();
let mockQuotes: Record<string, unknown>;
let mockPickupAt: string | undefined;
let mockRentalHours: string | undefined;
let mockOutstation: Record<string, string> = {};
const mockAskedFor = jest.fn();
const mockBack = jest.fn();
const mockReplace = jest.fn();
let mockCanGoBack = true;

jest.mock("expo-router", () => ({
  useRouter: () => ({ back: mockBack, canGoBack: () => mockCanGoBack, replace: mockReplace }),
  // A new object on every call, like the real router on a re-render.
  useLocalSearchParams: () => ({
    pickupLat: "9.480000",
    pickupLng: "76.340000",
    pickupLabel: "Alappuzha beach",
    dropLat: "9.500000",
    dropLng: "76.340000",
    dropLabel: "Boat jetty",
    pickupAt: mockPickupAt,
    rentalHours: mockRentalHours,
    ...mockOutstation,
  }),
}));
jest.mock("react-native-maps", () => {
  const { Component } = jest.requireActual("react");
  const { View } = jest.requireActual("react-native");
  class MockMap extends Component<{ children?: unknown; onMapReady?: () => void }> {
    componentDidMount() {
      this.props.onMapReady?.();
    }
    fitToCoordinates(...args: unknown[]) {
      mockFit(...args);
    }
    render() {
      return this.props.children ?? null;
    }
  }
  return { __esModule: true, default: MockMap, Marker: View, Polyline: View, Circle: View };
});
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("@tanstack/react-query", () => ({
  useMutation: () => ({ mutate: jest.fn(), isPending: false, isError: false }),
  useQueryClient: () => ({ removeQueries: jest.fn() }),
}));
jest.mock("@vsolve/api-client", () => ({
  isApiRequestError: (error: unknown) => (error as { api?: boolean } | null)?.api === true,
}));
jest.mock("@vsolve/mobile-core", () => ({
  useAuthStore: (select: (state: { status: string }) => unknown) => select({ status: "signedIn" }),
}));
jest.mock("@/features/session/customer-login-sheet", () => ({ CustomerLoginSheet: () => null }));
jest.mock("../queries", () => ({
  bookRide: jest.fn(),
  findOpenRide: jest.fn(),
  useAvailability: () => ({ data: undefined }),
  useFareQuotes: (...args: unknown[]) => {
    mockAskedFor(...args);
    return mockQuotes;
  },
}));

// Two points, as the server sends them: an encoded polyline.
const ROUTE = "_p~iF~ps|U_ulLnnqC_mqNvxq`@";

/** One answer from the server: a bike and an auto quote. `expiresAt` is on the SERVER's clock. */
function quotes(routePolyline: string, idPrefix = "q", expiresAt = Date.now() + 5 * 60 * 1000) {
  const quote = (type: string, fare: number) => ({
    id: `${idPrefix}-${type}`,
    vehicle_type: type,
    fare_paise: fare,
    distance_m: 2200,
    duration_s: 600,
    route_polyline: routePolyline,
    expires_at: new Date(expiresAt).toISOString(),
  });
  return {
    isPending: false,
    isError: false,
    isFetching: false,
    refetch: mockRefetch,
    dataUpdatedAt: Date.now(),
    data: { quotes: [quote("BIKE", 4300), quote("AUTO", 6800)] },
  };
}

beforeEach(() => {
  mockFit.mockClear();
  mockRefetch.mockClear();
  mockAskedFor.mockClear();
  mockBack.mockClear();
  mockReplace.mockClear();
  mockCanGoBack = true;
  mockPickupAt = undefined;
  mockRentalHours = undefined;
  mockOutstation = {};
  mockQuotes = quotes("");
});

describe("the map", () => {
  it("frames the trip once, then the route once it arrives, and never on a re-render", async () => {
    const view = await render(<ChooseRideScreen />);
    expect(mockFit).toHaveBeenCalledTimes(1); // pickup and drop, as soon as the map is ready

    await view.rerender(<ChooseRideScreen />);
    await view.rerender(<ChooseRideScreen />);
    expect(mockFit).toHaveBeenCalledTimes(1); // the rider's own zoom is left alone

    mockQuotes = quotes(ROUTE);
    await view.rerender(<ChooseRideScreen />);
    expect(mockFit).toHaveBeenCalledTimes(2); // the road route arrived

    await view.rerender(<ChooseRideScreen />);
    expect(mockFit).toHaveBeenCalledTimes(2);
  });

  it("keeps the trip clear of the collapsed sheet at the bottom", async () => {
    await render(<ChooseRideScreen />);
    const options = mockFit.mock.calls[0]?.[1] as { edgePadding: Record<string, number> };
    expect(options.edgePadding).toEqual({ top: 60, right: 40, bottom: SHEET_COLLAPSED + 40, left: 40 });
  });
});

describe("the sheet", () => {
  it("shows placeholder rows while the prices load, then the vehicles", async () => {
    mockQuotes = { ...quotes(""), isPending: true, data: undefined };
    const view = await render(<ChooseRideScreen />);
    expect(view.getByLabelText("Getting prices")).toBeTruthy();
    expect(view.queryByText("Bike")).toBeNull();

    mockQuotes = quotes("");
    await view.rerender(<ChooseRideScreen />);
    expect(view.queryByLabelText("Getting prices")).toBeNull();
    expect(view.getByLabelText("Drag to see more vehicles")).toBeTruthy();
    expect(view.getAllByRole("radio")).toHaveLength(2);
  });
});

describe("asking for prices again", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("counts from when the prices arrived, so a phone clock hours off does not cause a loop", async () => {
    // The server's expires_at is hours in the past by this phone's clock.
    mockQuotes = quotes("", "q", Date.now() - 6 * 60 * 60 * 1000);
    await render(<ChooseRideScreen />);

    await act(async () => {
      jest.advanceTimersByTime(4 * 60 * 1000);
    });
    expect(mockRefetch).not.toHaveBeenCalled();

    await act(async () => {
      jest.advanceTimersByTime(40 * 1000); // 4.5 minutes after they arrived
    });
    expect(mockRefetch).toHaveBeenCalledTimes(1);
  });
});

describe("the chosen vehicle", () => {
  it("stays chosen when fresh prices arrive with new quote ids", async () => {
    const view = await render(<ChooseRideScreen />);
    await fireEvent.press(view.getByText("Auto"));
    expect(view.getByText(/^Book Auto/)).toBeTruthy();

    mockQuotes = quotes("", "fresh"); // the same vehicles, new quote ids
    await view.rerender(<ChooseRideScreen />);

    expect(view.getByText(/^Book Auto/)).toBeTruthy();
  });
});

describe("when the server says too many price checks", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockQuotes = {
      isPending: false,
      isError: true,
      isFetching: false,
      refetch: mockRefetch,
      errorUpdatedAt: 1,
      error: { api: true, status: 429, code: "throttled", details: { retry_after_seconds: 45 } },
    };
  });
  afterEach(() => jest.useRealTimers());

  it("holds Try again until the wait is over, then allows it", async () => {
    const view = await render(<ChooseRideScreen />);
    expect(view.getByText("Too many price checks in a short time. You can try again in 45 s.")).toBeTruthy();

    await fireEvent.press(view.getByText("Try again"));
    expect(mockRefetch).not.toHaveBeenCalled();

    await act(async () => {
      jest.advanceTimersByTime(46_000);
    });
    expect(view.getByText("You can try again now.")).toBeTruthy();
    await fireEvent.press(view.getByText("Try again"));
    expect(mockRefetch).toHaveBeenCalledTimes(1);
  });
});

describe("any other price error", () => {
  it("cannot be tapped again while a call is already going", async () => {
    mockQuotes = {
      isPending: false,
      isError: true,
      isFetching: true,
      refetch: mockRefetch,
      errorUpdatedAt: 2,
      error: { api: true, status: 503, code: "routing_unavailable", details: null },
    };
    const view = await render(<ChooseRideScreen />);

    await fireEvent.press(view.getByText("Try again"));

    expect(mockRefetch).not.toHaveBeenCalled();
  });
});

describe("booking for later", () => {
  it("asks for prices at the chosen time and says when that is", async () => {
    mockPickupAt = new Date(2026, 10, 29, 5, 45).toISOString();

    const view = await render(<ChooseRideScreen />);

    expect(view.getByText("Later · Sun 29 · 5:45 AM")).toBeTruthy();
    expect(mockAskedFor.mock.calls[0]?.[3]?.pickupAt).toBe(mockPickupAt);
  });

  it("says nothing about later for a ride now, and always says who pays tolls", async () => {
    const view = await render(<ChooseRideScreen />);

    expect(view.queryByText(/^Later/)).toBeNull();
    expect(view.getByText("Tolls, parking and airport entry are paid by you.")).toBeTruthy();
    expect(mockAskedFor.mock.calls[0]?.[3]?.pickupAt).toBeUndefined();
  });
});

describe("a rental", () => {
  it("asks for the package's prices from the pickup and says what going over costs", async () => {
    mockRentalHours = "4";
    const base = quotes("");
    const rentalQuote = (type: string, fare: number) => ({
      ...base.data.quotes[0],
      id: `r-${type}`,
      vehicle_type: type,
      fare_paise: fare,
      rental_hours: 4,
      included_km: 40,
      extra_km_paise: 1200,
      extra_minute_paise: 200,
    });
    mockQuotes = { ...base, data: { quotes: [rentalQuote("CAB", 84900), rentalQuote("SUV", 109900)] } };

    const view = await render(<ChooseRideScreen />);

    const [trip, , kind, options] = mockAskedFor.mock.calls[0] ?? [];
    expect(kind).toBe("RENTAL");
    expect(options).toEqual({ pickupAt: undefined, rentalHours: 4 });
    expect((trip as { drop?: unknown }).drop).toBeUndefined();
    expect(view.getByText("After 4 h / 40 km: ₹12/km, ₹2/min")).toBeTruthy();
    expect(view.getByText("Stop as many times as you like.")).toBeTruthy();
    expect(view.queryByText("Tolls, parking and airport entry are paid by you.")).toBeNull();
  });
});

describe("an outstation trip", () => {
  it("asks for round-trip prices and shows the fixed-price notes", async () => {
    const returnAt = new Date(2026, 10, 30, 20, 0).toISOString();
    mockOutstation = { outstation: "1", roundTrip: "1", returnAt };
    const base = quotes("");
    mockQuotes = {
      ...base,
      data: {
        quotes: [
          { ...base.data.quotes[0], vehicle_type: "CAB", billed_km: 500, days: 2, round_trip: true, min_km_per_day: 250 },
        ],
      },
    };

    const view = await render(<ChooseRideScreen />);

    const [, , kind, options] = mockAskedFor.mock.calls[0] ?? [];
    expect(kind).toBe("OUTSTATION");
    expect(options).toEqual({ roundTrip: true, returnAt });
    expect(view.getByText("500 km · 2 days")).toBeTruthy();
    expect(
      view.getByText("Fixed price. Driver allowance included. Tolls, parking and permit paid by you on the way."),
    ).toBeTruthy();
    expect(view.getByText("At least 250 km a day.")).toBeTruthy();
    expect(view.queryByText("Tolls, parking and airport entry are paid by you.")).toBeNull();
  });

  it("says the card's own daily minimum on a round trip", async () => {
    mockOutstation = { outstation: "1", roundTrip: "1", returnAt: new Date(2026, 10, 30, 20, 0).toISOString() };
    const base = quotes("");
    mockQuotes = {
      ...base,
      data: {
        quotes: [
          { ...base.data.quotes[0], vehicle_type: "CAB", billed_km: 600, days: 2, round_trip: true, min_km_per_day: 300 },
        ],
      },
    };

    const view = await render(<ChooseRideScreen />);

    expect(view.getByText("At least 300 km a day.")).toBeTruthy();
    expect(view.queryByText("At least 250 km a day.")).toBeNull();
  });

  it("sends a short trip back to Ride", async () => {
    mockOutstation = { outstation: "1" };
    mockQuotes = {
      isPending: false,
      isError: true,
      isFetching: false,
      refetch: mockRefetch,
      errorUpdatedAt: 3,
      error: { api: true, status: 422, code: "outstation_too_short", details: null },
    };

    const view = await render(<ChooseRideScreen />);

    expect(view.getByText("For trips under 40 km, use Ride.")).toBeTruthy();
  });
});

describe("the preview's sheet", () => {
  /** Five vehicles, cheapest first, as the server sends them. */
  function fiveQuotes() {
    const base = quotes("");
    const types: [string, number][] = [
      ["BIKE", 4300],
      ["AUTO", 6800],
      ["CAB", 12000],
      ["SUV", 18000],
      ["PREMIUM", 21000],
    ];
    return {
      ...base,
      data: {
        quotes: types.map(([type, fare]) => ({
          id: `q-${type}`,
          vehicle_type: type,
          fare_paise: fare,
          distance_m: 2200,
          duration_s: 600,
          route_polyline: "",
          expires_at: new Date(Date.now() + 300_000).toISOString(),
        })),
      },
    };
  }

  it("names the route and when, and goes back to change it", async () => {
    const view = await render(<ChooseRideScreen />);

    expect(view.getByText("Alappuzha beach → Boat jetty")).toBeTruthy();
    expect(view.getByText("Pickup now")).toBeTruthy();
    await fireEvent.press(view.getByLabelText("Change route"));
    expect(mockBack).toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("opened by its address, with no search before it, Change route opens one with this pickup", async () => {
    mockCanGoBack = false;
    const view = await render(<ChooseRideScreen />);

    await fireEvent.press(view.getByLabelText("Change route"));
    expect(mockBack).not.toHaveBeenCalled();
    expect(mockReplace).toHaveBeenCalledWith({
      pathname: "/rides",
      params: { pickupLat: "9.480000", pickupLng: "76.340000", pickupLabel: "Alappuzha beach" },
    });
  });

  it("for a later rental, that search opens on Rental at the same time", async () => {
    mockCanGoBack = false;
    mockRentalHours = "4";
    mockPickupAt = "2026-12-24T09:30:00.000Z";
    const view = await render(<ChooseRideScreen />);

    await fireEvent.press(view.getByLabelText("Change route"));
    expect(mockReplace).toHaveBeenCalledWith({
      pathname: "/rides",
      params: {
        pickupLat: "9.480000",
        pickupLng: "76.340000",
        pickupLabel: "Alappuzha beach",
        tab: "RENTAL",
        pickupAt: "2026-12-24T09:30:00.000Z",
      },
    });
  });

  it("shows three vehicles, then the rest on Show more", async () => {
    mockQuotes = fiveQuotes();
    const view = await render(<ChooseRideScreen />);

    expect(view.getAllByRole("radio")).toHaveLength(3);
    await fireEvent.press(view.getByText("Show 2 more vehicles"));
    expect(view.getAllByRole("radio")).toHaveLength(5);
    await fireEvent.press(view.getByText("Fewer vehicles"));
    expect(view.getAllByRole("radio")).toHaveLength(3);
  });

  it("shows every vehicle when the one chosen on the home is further down", async () => {
    mockQuotes = fiveQuotes();
    mockOutstation = { vehicle: "PREMIUM" };
    const view = await render(<ChooseRideScreen />);

    expect(view.getAllByRole("radio")).toHaveLength(5);
    expect(view.queryByText(/more vehicles/)).toBeNull();
    expect(view.getByText("Book Premium · ₹210")).toBeTruthy();
  });
});
