import { act, fireEvent, render, waitFor } from "@testing-library/react-native";

import { PickupDropHome } from "./PickupDropHome";

const mockPush = jest.fn();
const mockSetParams = jest.fn();
let mockParams: Record<string, string> = {};
let mockAvailability: Record<string, unknown> | undefined;
let mockHistory: { id: string; state: string; kind: string }[] = [];
let mockRecent: { label: string; latitude: string; longitude: string }[] = [];
const mockPosition = jest.fn();
const mockOpenNotifications = jest.fn();
const mockWhereTo = jest.fn();
let mockSelfDrive: "open" | "closed" = "closed";

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush, back: jest.fn(), replace: jest.fn(), canGoBack: () => true, setParams: mockSetParams }),
  useLocalSearchParams: () => mockParams,
}));
jest.mock("expo-image", () => ({ Image: () => null }));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: ({ children }: { children: unknown }) => children }));
jest.mock("@vsolve/mobile-core", () => ({
  useAuthStore: (select: (state: { status: string }) => unknown) => select({ status: "signedIn" }),
  getCurrentPosition: (...args: unknown[]) => mockPosition(...args),
  useReverseGeocode: () => ({
    mutate: (_input: unknown, options: { onSuccess: (res: { formatted_address: string }) => void }) =>
      options.onSuccess({ formatted_address: "Madhapur, Hyderabad" }),
  }),
}));
jest.mock("@/features/notifications/alerts-bus", () => ({ requestOpenNotifications: () => mockOpenNotifications() }));
jest.mock("@/features/notifications/queries", () => ({ useUnreadNotificationCount: () => ({ data: { unread: 3 } }) }));
jest.mock("../queries", () => ({
  isOpenRide: (state: string) => ["SEARCHING", "IN_TRIP"].includes(state),
  useAvailability: () => ({ data: mockAvailability }),
  useRideHistory: () => ({ data: { results: mockHistory } }),
  useRecentPlaces: () => ({ data: { results: mockRecent } }),
}));
jest.mock("../screens/WhereToScreen", () => ({
  WhereToScreen: (props: Record<string, unknown>) => {
    mockWhereTo(props);
    return null;
  },
}));
let mockSharedOpen = false;
jest.mock("@/features/outstation/api", () => ({ useSharedHome: () => ({ data: { open: mockSharedOpen } }) }));
jest.mock("@/features/outstation/home", () => {
  const { Text } = jest.requireActual("react-native");
  return { OutstationHome: () => <Text>Outstation home</Text> };
});
jest.mock("@/features/self-drive/self-drive-gate", () => ({ useCustomerSelfDrive: () => mockSelfDrive }));
jest.mock("../LaterSheet", () => ({ LaterSheet: () => null }));
// Reads the customer's rentals: it has its own test.
jest.mock("@/features/self-drive/current-rental", () => ({ CurrentRental: () => null }));

const BOOK_AHEAD = { min_minutes: 60, max_days: 7, step_minutes: 15 };
const EVERYWHERE = {
  vehicle_types: ["BIKE", "AUTO", "CAB", "EV_CAB"],
  parcel: [
    { vehicle_type: "BIKE", max_weight_grams: 10000, size_label: "40 x 30 x 20 cm" },
    { vehicle_type: "AUTO", max_weight_grams: 50000, size_label: "1.3 x 3.5 x 3.3 ft" },
  ],
  parcel_rules: { value_cap_paise: 500000, prohibited_items: ["Alcohol"] },
  rental: [{ vehicle_type: "CAB", packages: [] }],
  outstation: ["CAB"],
  book_ahead: BOOK_AHEAD,
};
const PICKUP = { pickupLat: "17.4483", pickupLng: "78.3915", pickupLabel: "Madhapur, Hyderabad" };

async function renderHome() {
  const view = await render(<PickupDropHome />);
  // The location answer, then the street address for it.
  await act(async () => undefined);
  return view;
}

beforeEach(() => {
  mockPush.mockClear();
  mockSetParams.mockClear();
  mockWhereTo.mockClear();
  mockOpenNotifications.mockClear();
  mockParams = {};
  mockSelfDrive = "closed";
  mockAvailability = EVERYWHERE;
  mockHistory = [];
  mockRecent = [];
  mockPosition.mockReset();
  mockPosition.mockResolvedValue({ coords: { latitude: 17.4483, longitude: 78.3915 } });
});

test("shows the four tabs in the preview's order, Rides first", async () => {
  const view = await renderHome();

  const tabs = view.getAllByRole("tab").map((tab) => tab.props.accessibilityLabel);
  expect(tabs).toEqual(["Rides", "Parcel", "Outstation", "Rental"]);
  expect(view.getByLabelText("Rides").props.accessibilityState).toEqual({ selected: true });
  expect(view.getByText("Choose your ride")).toBeTruthy();
  expect(view.getByText("Madhapur, Hyderabad")).toBeTruthy();
});

test("shows the pickup on one line, all of it there for a screen reader (V25)", async () => {
  const view = await renderHome();

  expect(view.getByText("Madhapur, Hyderabad").props.numberOfLines).toBe(1);
  expect(view.getByLabelText("Pickup, Madhapur, Hyderabad. Change pickup")).toBeTruthy();
  // The title is measured by a copy nobody sees or hears: it shows once.
  expect(view.getAllByText("Pick up & Drop")).toHaveLength(1);
  expect(view.getByText("Pick up & Drop").props.numberOfLines).toBe(1);
});

test("shows only the services the server lists here (V3)", async () => {
  mockAvailability = { ...EVERYWHERE, parcel: [], rental: [] };

  const view = await renderHome();

  expect(view.getAllByRole("tab").map((tab) => tab.props.accessibilityLabel)).toEqual(["Rides", "Outstation"]);
});

test("one service has no tab bar", async () => {
  mockAvailability = { ...EVERYWHERE, parcel: [], rental: [], outstation: [] };

  const view = await renderHome();

  expect(view.queryAllByRole("tab")).toHaveLength(0);
  expect(view.getByText("Choose your ride")).toBeTruthy();
});

test("says so honestly where nothing can be booked, and offers another pickup", async () => {
  mockAvailability = { ...EVERYWHERE, vehicle_types: [], parcel: [], rental: [], outstation: [] };

  const view = await renderHome();

  expect(view.getByText("Pick up & Drop isn't available here yet")).toBeTruthy();
  await fireEvent.press(view.getByText("Change pickup"));
  expect(mockPush).toHaveBeenLastCalledWith({ pathname: "/rides", params: { focus: "pickup" } });
});

test("while the place is unknown, every tab shows (V3)", async () => {
  mockPosition.mockRejectedValue({ code: 1 });
  mockAvailability = undefined;

  const view = await renderHome();

  expect(view.getAllByRole("tab")).toHaveLength(4);
  expect(view.getByText("Choose pickup")).toBeTruthy();
});

test("Where to opens the search with the pickup already found", async () => {
  const view = await renderHome();

  await fireEvent.press(view.getByLabelText("Where to?"));
  expect(mockPush).toHaveBeenLastCalledWith({ pathname: "/rides", params: { focus: "drop", ...PICKUP } });

  await fireEvent.press(view.getByLabelText("Auto"));
  expect(mockPush).toHaveBeenLastCalledWith({
    pathname: "/rides",
    params: { focus: "drop", ...PICKUP, vehicle: "AUTO" },
  });
});

test("a recent drop goes straight to the prices", async () => {
  mockRecent = [{ label: "Inorbit Mall, HITEC City", latitude: "17.434000", longitude: "78.386000" }];

  const view = await renderHome();

  await fireEvent.press(view.getByLabelText("Inorbit Mall, HITEC City"));
  expect(mockPush).toHaveBeenLastCalledWith({
    pathname: "/rides/choose-ride",
    params: { ...PICKUP, dropLat: "17.434000", dropLng: "78.386000", dropLabel: "Inorbit Mall, HITEC City" },
  });
});

test("the Parcel tab sends with the server's weights and keeps sending or receiving", async () => {
  const view = await renderHome();

  await fireEvent.press(view.getByLabelText("Parcel"));
  expect(view.getByText("Send by")).toBeTruthy();
  expect(view.getByText("Up to 10 kg")).toBeTruthy();
  expect(view.getByText("Up to 50 kg")).toBeTruthy();
  // Parcels are always now (V6).
  expect(view.queryByLabelText("Book for later")).toBeNull();

  await fireEvent.press(view.getByText("I'm receiving"));
  await fireEvent.press(view.getByLabelText("Rides"));
  await fireEvent.press(view.getByLabelText("Parcel"));
  expect(view.getByRole("radio", { name: "I'm receiving" }).props.accessibilityState).toEqual({ checked: true });

  await fireEvent.press(view.getByLabelText("Where should it go?"));
  expect(mockPush).toHaveBeenLastCalledWith({
    pathname: "/rides/parcel",
    params: { focus: "drop", ...PICKUP, mode: "RECEIVE" },
  });
});

test("Rental keeps today's booking screen; Outstation has its own home", async () => {
  mockParams = { tab: "RENTAL" };
  const view = await renderHome();

  expect(view.getByLabelText("Rental").props.accessibilityState).toEqual({ selected: true });
  expect(mockWhereTo).toHaveBeenLastCalledWith(expect.objectContaining({ embedded: true, initialTab: "RENTAL" }));

  await fireEvent.press(view.getByLabelText("Outstation"));
  expect(view.getByText("Outstation home")).toBeTruthy();
});

test("opens the tab a screen sends it back with, though it is already open", async () => {
  mockParams = { tab: "PARCEL" };
  const view = await renderHome();
  expect(view.getByLabelText("Parcel").props.accessibilityState).toEqual({ selected: true });

  // Rides history's Plan a ride goes back here with the Rides tab.
  mockParams = { tab: "RIDE" };
  await view.rerender(<PickupDropHome />);

  expect(view.getByLabelText("Rides").props.accessibilityState).toEqual({ selected: true });
});

test("the page's address follows the tab, so Plan a ride opens Rides after another was picked", async () => {
  mockParams = { tab: "RIDE" };
  const view = await renderHome();

  await fireEvent.press(view.getByLabelText("Parcel"));
  expect(mockSetParams).toHaveBeenLastCalledWith({ tab: "PARCEL" });

  mockParams = { tab: "PARCEL" };
  await view.rerender(<PickupDropHome />);
  // Plan a ride, from Your bookings.
  mockParams = { tab: "RIDE" };
  await view.rerender(<PickupDropHome />);

  expect(view.getByLabelText("Rides").props.accessibilityState).toEqual({ selected: true });
});

test("a trip still going can be resumed, and the header opens notifications and rides", async () => {
  mockHistory = [{ id: "ride-7", state: "IN_TRIP", kind: "RIDE" }];

  const view = await renderHome();

  await fireEvent.press(view.getByText("Resume your ride"));
  expect(mockPush).toHaveBeenLastCalledWith("/rides/ride/ride-7");
  await fireEvent.press(view.getByLabelText("Notifications, 3 unread"));
  expect(mockOpenNotifications).toHaveBeenCalled();
  await fireEvent.press(view.getByLabelText("Your rides"));
  expect(mockPush).toHaveBeenLastCalledWith("/rides/history");
});

test("the package guidelines come from the server", async () => {
  const view = await renderHome();

  await fireEvent.press(view.getByLabelText("Parcel"));
  await fireEvent.press(view.getByLabelText("Sending a parcel? View package guidelines"));
  // The prohibited list opens on a tap inside the sheet, as in the preview.
  await fireEvent.press(await view.findByText("Prohibited items"));
  await waitFor(() => expect(view.getByText("• Alcohol")).toBeTruthy());
});

test("the Rental tab goes straight to rentals with a driver while self-drive is closed", async () => {
  mockParams = { tab: "RENTAL" };
  const view = await renderHome();

  expect(view.queryByText("Vehicle rentals")).toBeNull();
  expect(mockWhereTo).toHaveBeenCalledWith(expect.objectContaining({ embedded: true, initialTab: "RENTAL" }));
});

test("with self-drive open, the Rental tab asks which kind of rental", async () => {
  mockSelfDrive = "open";
  mockParams = { tab: "RENTAL" };
  const view = await renderHome();

  expect(view.getByText("Vehicle rentals")).toBeTruthy();
  expect(mockWhereTo).not.toHaveBeenCalled();
  await fireEvent.press(view.getByRole("button", { name: /^Self-drive/ }));
  expect(mockPush).toHaveBeenCalledWith("/rentals/self-drive");
  await fireEvent.press(view.getByRole("button", { name: /^With driver/ }));
  expect(mockWhereTo).toHaveBeenCalledWith(expect.objectContaining({ initialTab: "RENTAL" }));
  await fireEvent.press(view.getByLabelText("Back to rental types"));
  expect(view.getByText("Vehicle rentals")).toBeTruthy();
});

test("self-drive keeps the Rental tab where no captain takes rentals", async () => {
  mockSelfDrive = "open";
  mockAvailability = { ...EVERYWHERE, rental: [] };
  mockParams = { tab: "RENTAL" };
  const view = await renderHome();

  expect(view.getByRole("button", { name: /^Self-drive/ })).toBeTruthy();
  expect(view.queryByRole("button", { name: /^With driver/ })).toBeNull();
});
