import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { Keyboard } from "react-native";

import { WhereToScreen } from "./WhereToScreen";

let mockAvailability: Record<string, unknown> | undefined;
const mockPush = jest.fn();
const mockBack = jest.fn();
const mockReplace = jest.fn();
let mockCanGoBack = true;
const mockSheets: { allowNow?: boolean; onChange: (value: Date | null) => void }[] = [];
const mockGetCurrentPosition = jest.fn();
const mockAnimateToRegion = jest.fn();
let mockMapProps: Record<string, unknown> | null = null;
const WARANGAL = { label: "Warangal, Telangana", latitude: "17.968000", longitude: "79.594000" };
const KAPIL = { place_id: "p-kapil", main_text: "Kapil Towers", secondary_text: "Financial District", distance_m: 3400 };
const mockAutocomplete = jest.fn();
const mockPlaceDetails = jest.fn();
let mockSaved: Record<string, unknown>[] = [];

jest.mock("expo-router", () => ({
  useRouter: () => ({ back: mockBack, canGoBack: () => mockCanGoBack, push: mockPush, replace: mockReplace }),
}));
jest.mock("react-native-maps", () => {
  const React = require("react");
  const MockMapView = React.forwardRef(function MockMap(props: Record<string, unknown>, ref: unknown) {
    mockMapProps = props;
    React.useImperativeHandle(ref, () => ({ animateToRegion: mockAnimateToRegion }));
    return null;
  });
  return {
    __esModule: true,
    default: MockMapView,
    Marker: () => null,
    PROVIDER_DEFAULT: undefined,
    PROVIDER_GOOGLE: "google",
  };
});
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("@vsolve/mobile-core", () => ({
  PERMISSION_DENIED: 1,
  getCurrentPosition: (...args: unknown[]) => mockGetCurrentPosition(...args),
  usePlaceAutocomplete: (query: string, session: string, bias: unknown) => {
    mockAutocomplete(query, session, bias);
    return { data: query.length >= 3 ? { results: [KAPIL] } : undefined, isFetching: false, isError: false };
  },
  usePlaceDetails: () => ({
    isPending: false,
    isError: false,
    mutate: (input: unknown, options: { onSuccess: (place: unknown) => void }) => {
      mockPlaceDetails(input);
      options.onSuccess(WARANGAL);
    },
  }),
  useReverseGeocode: () => ({ mutate: jest.fn() }),
}));
jest.mock("expo-crypto", () => ({ randomUUID: () => `session-${++mockSessions}` }));
let mockSessions = 0;
jest.mock("../../addresses/queries", () => ({ useAddresses: () => ({ data: mockSaved }) }));
jest.mock("@vsolve/query/native", () => ({ describeError: () => ({ message: "error" }) }));
jest.mock("../LaterSheet", () => ({
  LaterSheet: (props: (typeof mockSheets)[number]) => {
    mockSheets.push(props);
    return null;
  },
}));
let mockRecent: { label: string; latitude: string; longitude: string }[] = [];
jest.mock("../queries", () => ({
  useAvailability: () => ({ data: mockAvailability }),
  useRecentPlaces: (enabled: boolean) => ({
    data: enabled ? { results: mockRecent } : undefined,
    isError: false,
  }),
}));

const BOOK_AHEAD = { min_minutes: 60, max_days: 7, step_minutes: 15 };
const pack = (hours: number) => ({ hours, km: hours * 10, price_paise: hours * 20000 });

beforeEach(() => {
  mockPush.mockClear();
  mockBack.mockClear();
  mockReplace.mockClear();
  mockCanGoBack = true;
  mockSheets.length = 0;
  mockAnimateToRegion.mockClear();
  mockMapProps = null;
  mockGetCurrentPosition.mockReset();
  mockGetCurrentPosition.mockResolvedValue({ coords: { latitude: 17.44, longitude: 78.35, accuracy: 10 } });
  mockAvailability = { vehicle_types: ["CAB"], rental: [], outstation: [], book_ahead: BOOK_AHEAD };
  mockRecent = [];
  mockSaved = [];
  mockAutocomplete.mockClear();
  mockPlaceDetails.mockClear();
  mockSessions = 0;
});

describe("Back", () => {
  it("goes back to the page before", async () => {
    const view = await render(<WhereToScreen />);
    await waitFor(() => expect(view.getByLabelText("Where to?")).toBeTruthy());

    await fireEvent.press(view.getByLabelText("Back"));
    expect(mockBack).toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("opened by its address, with no page before it, opens the Pick up & Drop home on Rides", async () => {
    mockCanGoBack = false;
    const view = await render(<WhereToScreen />);
    await waitFor(() => expect(view.getByLabelText("Where to?")).toBeTruthy());

    await fireEvent.press(view.getByLabelText("Back"));
    expect(mockBack).not.toHaveBeenCalled();
    expect(mockReplace).toHaveBeenCalledWith({ pathname: "/rides/start", params: { tab: "RIDE" } });
  });

  it("does the same on Pick up & Drop, opening the home on Parcel", async () => {
    mockCanGoBack = false;
    const view = await render(<WhereToScreen kind="PARCEL" />);
    await waitFor(() => expect(view.getByLabelText("Where should it go?")).toBeTruthy());

    await fireEvent.press(view.getByLabelText("Back"));
    expect(mockReplace).toHaveBeenCalledWith({ pathname: "/rides/start", params: { tab: "PARCEL" } });
  });
});

describe("the RECENT list", () => {
  it("shows the server's recent drop places, and a tap makes one the drop", async () => {
    mockRecent = [WARANGAL];
    const view = await render(<WhereToScreen />);
    await waitFor(() => expect(view.getByLabelText("Where to?")).toBeTruthy());

    await fireEvent.press(view.getByLabelText("Where to?"));
    expect(view.getByText("Recent destinations")).toBeTruthy();
    await fireEvent.press(view.getByLabelText(WARANGAL.label));

    await waitFor(() => expect(view.getByLabelText("Continue")).toBeTruthy());
    await fireEvent.press(view.getByLabelText("Continue"));
    const [target] = mockPush.mock.calls[0] ?? [];
    expect(target.params.dropLabel).toBe(WARANGAL.label);
    expect(target.params.dropLat).toBe("17.968");
  });

  it("shows nothing when the rider has no recent places", async () => {
    const view = await render(<WhereToScreen />);
    await waitFor(() => expect(view.getByLabelText("Where to?")).toBeTruthy());
    await fireEvent.press(view.getByLabelText("Where to?"));

    expect(view.queryByText("Recent destinations")).toBeNull();
  });
});

describe("the Now / Later pill", () => {
  it("shows on the ride screen once the server says what can be booked here", async () => {
    const view = await render(<WhereToScreen />);

    await waitFor(() => expect(view.getByLabelText("Choose when")).toBeTruthy());
    expect(view.getByText("Now")).toBeTruthy();
    await fireEvent.press(view.getByLabelText("Choose when"));
  });

  it("is not on Pick up & Drop", async () => {
    const view = await render(<WhereToScreen kind="PARCEL" />);

    expect(view.queryByLabelText("Choose when")).toBeNull();
  });

  it("is not shown where no ride runs", async () => {
    mockAvailability = { vehicle_types: [], rental: [], outstation: [], book_ahead: BOOK_AHEAD };

    const view = await render(<WhereToScreen />);

    expect(view.queryByLabelText("Choose when")).toBeNull();
  });
});

describe("the Rental tab", () => {
  beforeEach(() => {
    mockAvailability = {
      vehicle_types: ["CAB"],
      rental: [{ vehicle_type: "CAB", packages: [pack(2), pack(4), pack(8)] }],
      outstation: [],
      book_ahead: BOOK_AHEAD,
    };
  });

  it("shows the Ride search where no rental runs", async () => {
    mockAvailability = { vehicle_types: ["CAB"], rental: [], outstation: [], book_ahead: BOOK_AHEAD };

    const view = await render(<WhereToScreen initialTab="RENTAL" />);

    expect(view.getByText("Plan your ride")).toBeTruthy();
    expect(view.queryByLabelText("4 hours, 40 km")).toBeNull();
  });

  it("asks for a package instead of a destination, starting on 4 h", async () => {
    const view = await render(<WhereToScreen initialTab="RENTAL" />);

    expect(view.queryByLabelText("Where to?")).toBeNull();
    expect(view.getByLabelText("2 hours, 20 km")).toBeTruthy();
    expect(view.getByLabelText("4 hours, 40 km").props.accessibilityState).toEqual({ checked: true });
  });

  it("goes on with the pickup and the chosen package only", async () => {
    const view = await render(<WhereToScreen initialTab="RENTAL" />);
    await fireEvent.press(view.getByLabelText("8 hours, 80 km"));

    await waitFor(() => expect(view.getByLabelText("Continue")).toBeTruthy());
    await fireEvent.press(view.getByLabelText("Continue"));

    const [target] = mockPush.mock.calls[0] ?? [];
    expect(target.pathname).toBe("/rides/choose-ride");
    expect(target.params.rentalHours).toBe("8");
    expect(target.params.dropLat).toBeUndefined();
  });
});

describe("the Outstation tab", () => {
  beforeEach(() => {
    mockAvailability = { vehicle_types: ["CAB"], rental: [], outstation: ["CAB"], book_ahead: BOOK_AHEAD };
  });

  it("shows the Ride search where no outstation trip runs", async () => {
    mockAvailability = { vehicle_types: ["CAB"], rental: [], outstation: [], book_ahead: BOOK_AHEAD };

    const view = await render(<WhereToScreen initialTab="OUTSTATION" />);

    expect(view.getByText("Plan your ride")).toBeTruthy();
    expect(view.queryByText("Round trip")).toBeNull();
  });

  it("asks for a return time on a round trip, and passes the trip on", async () => {
    const view = await render(<WhereToScreen initialTab="OUTSTATION" />);
    await fireEvent.changeText(view.getByLabelText("Where to?"), "Warangal");
    await waitFor(() => expect(view.getByLabelText("Kapil Towers, Financial District")).toBeTruthy());
    await fireEvent.press(view.getByLabelText("Kapil Towers, Financial District"));
    await waitFor(() => expect(view.getByLabelText("Continue")).toBeTruthy());

    await fireEvent.press(view.getByText("Round trip"));
    expect(view.getByLabelText("Continue").props.accessibilityState).toMatchObject({ disabled: true });
    expect(view.getByText("Return · Choose a time")).toBeTruthy();

    const back = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
    const returnSheet = mockSheets.filter((sheet) => sheet.allowNow === false).at(-1);
    await act(async () => returnSheet?.onChange(back));
    await fireEvent.press(view.getByLabelText("Continue"));

    const [target] = mockPush.mock.calls[0] ?? [];
    expect(target.params).toMatchObject({ outstation: "1", roundTrip: "1", returnAt: back.toISOString() });
    expect(target.params.dropLabel).toBe(WARANGAL.label);
  });
});

describe("the destination map", () => {
  it("centers on the customer's area when location is already resolved", async () => {
    const view = await render(<WhereToScreen />);
    await waitFor(() => expect(mockGetCurrentPosition).toHaveBeenCalledTimes(1));

    await fireEvent.press(view.getByLabelText("Set location on map"));

    expect(mockMapProps?.initialRegion).toEqual({
      latitude: 17.44,
      longitude: 78.35,
      latitudeDelta: 0.02,
      longitudeDelta: 0.02,
    });
    expect(mockMapProps?.showsMyLocationButton).toBe(true);

    await act(async () => {
      (mockMapProps?.onMapReady as (() => void) | undefined)?.();
    });

    expect(mockAnimateToRegion).toHaveBeenCalledWith(
      { latitude: 17.44, longitude: 78.35, latitudeDelta: 0.02, longitudeDelta: 0.02 },
      0,
    );
  });

  it("animates to the customer's area when location resolves after opening the map", async () => {
    let resolvePosition!: (value: { coords: { latitude: number; longitude: number; accuracy: number } }) => void;
    mockGetCurrentPosition.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolvePosition = resolve;
        }),
    );

    const view = await render(<WhereToScreen />);
    await fireEvent.press(view.getByLabelText("Set location on map"));

    expect(mockMapProps?.initialRegion).toBeUndefined();

    await act(async () => {
      (mockMapProps?.onMapReady as (() => void) | undefined)?.();
    });
    expect(mockAnimateToRegion).not.toHaveBeenCalled();

    await act(async () => {
      resolvePosition({ coords: { latitude: 17.44, longitude: 78.35, accuracy: 10 } });
    });

    await waitFor(() =>
      expect(mockAnimateToRegion).toHaveBeenCalledWith(
        { latitude: 17.44, longitude: 78.35, latitudeDelta: 0.02, longitudeDelta: 0.02 },
        300,
      ),
    );
  });
});

describe("search like a ride app", () => {
  async function typeInDrop(text: string) {
    const view = await render(<WhereToScreen />);
    await waitFor(() => expect(view.getByLabelText("Where to?")).toBeTruthy());
    await fireEvent.press(view.getByLabelText("Where to?"));
    await fireEvent.changeText(view.getByLabelText("Where to?"), text);
    return view;
  }

  it("shows each result's name, area and distance", async () => {
    const view = await typeInDrop("Kapil");

    await waitFor(() => expect(view.getByText("Kapil Towers")).toBeTruthy());
    expect(view.getByText("Financial District")).toBeTruthy();
    expect(view.getByText("3.4 km")).toBeTruthy();
  });

  it("gets the pin of the chosen result in the same session as the typing", async () => {
    const view = await typeInDrop("Kapil");
    await waitFor(() => expect(view.getByText("Kapil Towers")).toBeTruthy());
    const [, session] = mockAutocomplete.mock.calls.at(-1) ?? [];

    await fireEvent.press(view.getByLabelText("Kapil Towers, Financial District"));

    expect(mockPlaceDetails).toHaveBeenCalledWith({ placeId: "p-kapil", session });
    await waitFor(() => expect(view.getByLabelText("Continue")).toBeTruthy());
  });

  it("looks around the pickup within 50 km", async () => {
    await typeInDrop("Kapil");

    await waitFor(() =>
      expect(mockAutocomplete).toHaveBeenLastCalledWith("Kapil", expect.any(String), {
        latitude: 17.44,
        longitude: 78.35,
        radiusM: 50000,
      }),
    );
  });

  it("looks all over India for an Outstation drop, still measuring from the pickup", async () => {
    mockAvailability = { vehicle_types: ["CAB"], rental: [], outstation: [{ id: "o" }], book_ahead: BOOK_AHEAD };
    const view = await render(<WhereToScreen initialTab="OUTSTATION" />);
    await waitFor(() => expect(view.getByLabelText("Where to?")).toBeTruthy());
    await fireEvent.changeText(view.getByLabelText("Where to?"), "Kapil");

    await waitFor(() =>
      expect(mockAutocomplete).toHaveBeenLastCalledWith("Kapil", expect.any(String), {
        latitude: 17.44,
        longitude: 78.35,
      }),
    );
  });

  it("starts a fresh search session after a saved place is picked", async () => {
    mockSaved = [
      {
        id: "a-1",
        label: "Home",
        line1: "12 Road No 4",
        locality: "Gachibowli",
        city: "Hyderabad",
        latitude: "17.448000",
        longitude: "78.350000",
      },
    ];
    const view = await typeInDrop("Kapil");
    await waitFor(() => expect(view.getByText("Kapil Towers")).toBeTruthy());
    const [, before] = mockAutocomplete.mock.calls.at(-1) ?? [];

    await fireEvent.changeText(view.getByLabelText("Where to?"), "");
    await fireEvent.press(view.getByLabelText("Home, 12 Road No 4, Gachibowli, Hyderabad"));
    await waitFor(() => expect(view.getByLabelText("Continue")).toBeTruthy());
    await fireEvent.press(view.getByLabelText("Where to?"));
    await fireEvent.changeText(view.getByLabelText("Where to?"), "Kapil");

    const [, after] = mockAutocomplete.mock.calls.at(-1) ?? [];
    expect(after).not.toBe(before);
  });

  it("lists saved addresses before typing, and a tap makes one the drop", async () => {
    mockSaved = [
      {
        id: "a-1",
        label: "Home",
        line1: "12 Road No 4",
        locality: "Gachibowli",
        city: "Hyderabad",
        latitude: "17.448000",
        longitude: "78.350000",
      },
    ];
    const view = await render(<WhereToScreen />);
    await waitFor(() => expect(view.getByLabelText("Where to?")).toBeTruthy());
    await fireEvent.press(view.getByLabelText("Where to?"));

    expect(view.getByText("Saved places")).toBeTruthy();
    await fireEvent.press(view.getByLabelText("Home, 12 Road No 4, Gachibowli, Hyderabad"));

    await waitFor(() => expect(view.getByLabelText("Continue")).toBeTruthy());
    await fireEvent.press(view.getByLabelText("Continue"));
    const [target] = mockPush.mock.calls[0] ?? [];
    expect(target.params.dropLabel).toBe("12 Road No 4, Gachibowli, Hyderabad");
  });
});

describe("the preview's search page", () => {
  it("has no Ride · Rental · Outstation switch: the home's tabs are those (V29)", async () => {
    mockAvailability = {
      vehicle_types: ["CAB"],
      rental: [{ vehicle_type: "CAB", packages: [pack(4)] }],
      outstation: ["CAB"],
      book_ahead: BOOK_AHEAD,
    };

    const view = await render(<WhereToScreen />);
    await waitFor(() => expect(view.getByLabelText("Where to?")).toBeTruthy());

    expect(view.queryByText("Ride")).toBeNull();
    expect(view.queryByText("Rental")).toBeNull();
    expect(view.queryByText("Outstation")).toBeNull();
  });

  it("keeps Continue on screen but off until both places are set", async () => {
    const view = await render(<WhereToScreen />);
    await waitFor(() => expect(view.getByLabelText("Continue")).toBeTruthy());

    expect(view.getByLabelText("Continue").props.accessibilityState).toMatchObject({ disabled: true });
    expect(view.getByText("Plan your ride")).toBeTruthy();
  });

  it("is titled Parcel locations for Pick up & Drop", async () => {
    const view = await render(<WhereToScreen kind="PARCEL" />);

    expect(view.getByText("Parcel locations")).toBeTruthy();
  });

  it("asks for another drop when the drop is the pickup", async () => {
    mockSaved = [
      {
        id: "a-1",
        label: "Home",
        line1: "12 Road No 4",
        locality: "Gachibowli",
        city: "Hyderabad",
        latitude: "17.44",
        longitude: "78.35",
      },
    ];
    const view = await render(<WhereToScreen />);
    await waitFor(() => expect(view.getByLabelText("Where to?")).toBeTruthy());
    await fireEvent.press(view.getByLabelText("Where to?"));
    await fireEvent.press(view.getByLabelText("Home, 12 Road No 4, Gachibowli, Hyderabad"));

    await waitFor(() => expect(view.getByText("Choose a different drop location.")).toBeTruthy());
    expect(view.getByLabelText("Continue").props.accessibilityState).toMatchObject({ disabled: true });
  });

  it("swaps the pickup and the drop", async () => {
    mockRecent = [WARANGAL];
    const view = await render(<WhereToScreen />);
    await waitFor(() => expect(view.getByLabelText("Where to?")).toBeTruthy());
    await fireEvent.press(view.getByLabelText("Where to?"));
    await fireEvent.press(view.getByLabelText(WARANGAL.label));

    await fireEvent.press(view.getByLabelText("Swap locations"));
    await fireEvent.press(view.getByLabelText("Continue"));
    const [target] = mockPush.mock.calls[0] ?? [];
    expect(target.params.pickupLabel).toBe(WARANGAL.label);
    expect(target.params.dropLabel).toBe("Your location");
  });

  it("shows each chosen place on one line, the route read out whole (V25)", async () => {
    mockRecent = [WARANGAL];
    const view = await render(<WhereToScreen />);
    await waitFor(() => expect(view.getByLabelText("Where to?")).toBeTruthy());
    await fireEvent.press(view.getByLabelText("Where to?"));
    await fireEvent.press(view.getByLabelText(WARANGAL.label));

    expect(view.getByLabelText(`Pickup Your location. Drop ${WARANGAL.label}`)).toBeTruthy();
    const lines = view.getAllByText(WARANGAL.label);
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) expect(line.props.numberOfLines).toBe(1);
  });

  it("drops a pin on the map and confirms it as the drop", async () => {
    const view = await render(<WhereToScreen />);
    await waitFor(() => expect(mockGetCurrentPosition).toHaveBeenCalledTimes(1));
    await fireEvent.press(view.getByLabelText("Set location on map"));
    expect(view.getByText("Set destination")).toBeTruthy();

    await act(async () => {
      (mockMapProps?.onPress as ((e: unknown) => void) | undefined)?.({
        nativeEvent: { coordinate: { latitude: 17.9, longitude: 79.5 } },
      });
    });
    await fireEvent.press(view.getByText("Confirm location"));

    await waitFor(() =>
      expect(view.getByLabelText("Continue").props.accessibilityState).toMatchObject({ disabled: false }),
    );
    await fireEvent.press(view.getByLabelText("Continue"));
    const [target] = mockPush.mock.calls[0] ?? [];
    expect(target.params.dropLat).toBe("17.9");
  });
});

describe("with the keyboard open", () => {
  /** Keyboard events the test sends itself, to every listener (the page and the kit both listen). */
  function fakeKeyboard() {
    const handlers: Record<string, ((event?: unknown) => void)[]> = {};
    const spy = jest.spyOn(Keyboard, "addListener").mockImplementation(((event: string, handler: (event?: unknown) => void) => {
      (handlers[event] ??= []).push(handler);
      return {
        remove: () => {
          handlers[event] = (handlers[event] ?? []).filter((each) => each !== handler);
        },
      };
    }) as unknown as typeof Keyboard.addListener);
    const send = (names: string[], event?: unknown) =>
      act(async () => {
        for (const name of names) for (const handler of handlers[name] ?? []) handler(event);
      });
    return {
      spy,
      open: () => send(["keyboardWillShow", "keyboardDidShow"], { endCoordinates: { height: 300 } }),
      close: () => send(["keyboardWillHide", "keyboardDidHide"]),
    };
  }

  it("puts Continue away so the matches have the room, and brings it back when the keyboard closes", async () => {
    const keyboard = fakeKeyboard();
    const view = await render(<WhereToScreen />);
    await waitFor(() => expect(view.getByLabelText("Continue")).toBeTruthy());

    await keyboard.open();
    expect(view.queryByLabelText("Continue")).toBeNull();
    expect(view.queryByLabelText("Your rides")).toBeNull();

    await keyboard.close();
    expect(view.getByLabelText("Continue")).toBeTruthy();
    keyboard.spy.mockRestore();
  });

  it("lists the matches straight under the fields once a place is typed", async () => {
    const view = await render(<WhereToScreen />);
    await waitFor(() => expect(view.getByLabelText("Where to?")).toBeTruthy());
    const page = () => JSON.stringify(view.toJSON());
    // Before typing, the two shortcuts come first.
    expect(page().indexOf("Set location on map")).toBeGreaterThan(-1);

    await fireEvent.press(view.getByLabelText("Where to?"));
    await fireEvent.changeText(view.getByLabelText("Where to?"), "Kapil");
    await waitFor(() => expect(view.getByText("Kapil Towers")).toBeTruthy());

    expect(page().indexOf("Kapil Towers")).toBeLessThan(page().indexOf("Set location on map"));
  });
});
