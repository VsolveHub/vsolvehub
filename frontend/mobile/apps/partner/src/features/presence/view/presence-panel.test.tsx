import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import { I18nProvider } from "@vsolve/mobile-ui";
import { Linking, Platform } from "react-native";

import { catalogs } from "../../../i18n/catalogs";
import { PresencePanel } from "./presence-panel";

const mockProfile = jest.fn();
const mockGoOnline = jest.fn();
const mockPosition = jest.fn();
const mockGet = jest.fn();
const mockPost = jest.fn();
const mockAgree = jest.fn();
let mockPresence: { sessionId: string | null; status: string } = { sessionId: null, status: "offline" };
let mockSnapshot: { background_reachable: boolean } | undefined;

jest.mock("@vsolve/mobile-core", () => ({
  getApiClient: () => ({ GET: mockGet, POST: mockPost, DELETE: jest.fn() }),
  getCurrentPosition: () => mockPosition(),
  hasLocationPermission: () => Promise.resolve(true),
  PERMISSION_DENIED: "PERMISSION_DENIED",
  SERVICES_DISABLED: "SERVICES_DISABLED",
  TIMEOUT: "TIMEOUT",
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("@/features/profile/queries", () => ({
  usePartnerProfile: () => mockProfile(),
  useUpdatePartnerProfile: () => ({ mutate: mockAgree, reset: jest.fn(), isPending: false, isError: false }),
}));
jest.mock("../queries", () => ({
  useGoOnline: () => ({ mutateAsync: mockGoOnline, isPending: false, isError: false, error: null }),
  useGoOffline: () => ({ mutateAsync: jest.fn(), isPending: false }),
  useHeartbeat: () => ({ mutateAsync: jest.fn() }),
  usePresenceSnapshot: () => mockSnapshot,
}));
jest.mock("./partner-presence-provider", () => ({
  usePartnerPresence: () => mockPresence,
}));
jest.mock("../model/stored-session", () => ({
  writeStoredSession: jest.fn(),
  clearStoredSession: jest.fn(),
  readEndReason: () => null,
  subscribeStoredSession: () => () => undefined,
}));
jest.mock("../model/heartbeat-lease", () => ({
  announceHeartbeat: jest.fn(),
  claimRecurringHeartbeat: () => () => undefined,
  onHeartbeat: () => () => undefined,
}));
jest.mock("../model/use-partner-receiving-offers", () => ({ sessionIsGone: () => false }));
// The phone's location switch is on; the shared location service is not under test here.
jest.mock("@/features/location/device", () => ({
  locationSwitchOn: async () => true,
  turnOnLocation: jest.fn(),
}));
jest.mock("../model/background-location", () => ({
  backgroundPresenceSupported: () => false,
  endReasonOf: () => null,
  startBackgroundPresence: jest.fn(),
  stopBackgroundPresence: jest.fn(async () => undefined),
}));

const AMEERPET = "Hyderabad 500016 – Ameerpet, Begumpet";
const KUKATPALLY = "Hyderabad 500072 – Kukatpally";

function profileWith(serviceAreas: string[]) {
  mockProfile.mockReturnValue({ data: { service_areas: serviceAreas }, isError: false, refetch: jest.fn() });
}

function show() {
  return render(
    <I18nProvider locale="en-IN" catalog={catalogs["en-IN"]}>
      <PresencePanel consentVersion="location-v1" variant="driver" />
    </I18nProvider>,
  );
}

describe("PresencePanel", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPosition.mockResolvedValue({ coords: { latitude: 17.44, longitude: 78.38, accuracy: 12 } });
    mockGoOnline.mockResolvedValue({ id: "session-1" });
  });
  afterEach(() => jest.restoreAllMocks());

  it("shows where the Partner works, read-only, and never the platform's other areas", async () => {
    profileWith([AMEERPET, KUKATPALLY]);
    const view = await show();

    expect(view.getByText(`${AMEERPET} +1 more`)).toBeTruthy();
    expect(view.queryByText("Choose Service Area")).toBeNull();
    expect(view.queryByText("High booking demand")).toBeNull();
  });

  it.each([
    ["ios", true],
    ["android", false],
  ] as const)("while online on %s, says instant jobs pause with the app closed: %s", async (os, says) => {
    jest.replaceProperty(Platform, "OS", os);
    mockPresence = { sessionId: "session-1", status: "online" };
    mockSnapshot = { background_reachable: true };
    profileWith([KUKATPALLY]);
    const view = await show();

    expect(await view.findByText("🟢 You're online")).toBeTruthy();
    expect(view.queryByText(/On iPhone, instant jobs pause/) !== null).toBe(says);
    mockPresence = { sessionId: null, status: "offline" };
    mockSnapshot = undefined;
  });

  it("goes online with one tap and sends no area: the server picks one of the Partner's own", async () => {
    profileWith([KUKATPALLY]);
    const view = await show();

    await fireEvent.press(view.getByLabelText("Go Online"));

    await waitFor(() => expect(mockGoOnline).toHaveBeenCalledTimes(1));
    const body = mockGoOnline.mock.calls[0][0];
    expect(body).not.toHaveProperty("service_area_id");
    expect(body).toMatchObject({ latitude: "17.440000", longitude: "78.380000", consent_version: "location-v1" });
  });

  it("says before the tap that there is no working area yet, and does not go online", async () => {
    profileWith([]);
    const view = await show();

    expect(view.getByText("No working area yet")).toBeTruthy();
    await fireEvent.press(view.getByLabelText("Go Online"));
    expect(mockGoOnline).not.toHaveBeenCalled();
  });

  it("lists every area on tap, with a way to ask support for another", async () => {
    const openURL = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    profileWith([AMEERPET, KUKATPALLY]);
    const view = await show();

    await fireEvent.press(view.getByLabelText(`Working in: ${AMEERPET}, ${KUKATPALLY}`));

    expect(view.getByText("Where you work")).toBeTruthy();
    expect(view.getByText(AMEERPET)).toBeTruthy();
    expect(view.getByText(KUKATPALLY)).toBeTruthy();
    await fireEvent.press(view.getByText("Chat on WhatsApp"));
    expect(openURL).toHaveBeenCalledWith(expect.stringContaining("https://wa.me/918790564634?text="));
  });
});

function ok<T>(data: T) {
  return { data, response: { ok: true, headers: { get: () => null } } };
}

const NO_PINS = { areas: [], requests: [], max_requests: 5 };

/** A service Partner on Home, which uses the "driver" layout for every Partner. */
function showServices() {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <I18nProvider locale="en-IN" catalog={catalogs["en-IN"]}>
        <PresencePanel consentVersion="location-v1" variant="driver" canAddPins />
      </I18nProvider>
    </QueryClientProvider>,
  );
}

function pinBodies() {
  return mockPost.mock.calls.filter((call) => call[0] === "/api/v1/partner/area-pins/").map((call) => call[1].body);
}

describe("adding a PIN code from Home", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    profileWith([]);
    mockGet.mockResolvedValue(ok(NO_PINS));
  });

  it("asks for a PIN code instead of only a chat, and adds an open area at once", async () => {
    mockPost.mockResolvedValue(
      ok({
        outcome: "ADDED",
        postal_code: "480107",
        place: "Chhindwara",
        area_name: "Chhindwara",
        distance_km: null,
        base_postal_code: "",
        leaving_area_names: [],
      }),
    );
    const view = await showServices();

    expect(view.getByText("Add your PIN code to get jobs.")).toBeTruthy();
    await fireEvent.press(view.getByText("Add PIN code"));
    await fireEvent.changeText(view.getByPlaceholderText("480107"), "480107");
    await fireEvent.press(view.getByText("Add"));

    await waitFor(() => expect(view.getByText("480107 added")).toBeTruthy());
    expect(pinBodies()).toEqual([{ postal_code: "480107", move_base: false }]);
    expect(view.getByText("Get scheduled jobs too?")).toBeTruthy();
    await fireEvent.press(view.getByText("Yes, I agree"));
    expect(mockAgree).toHaveBeenCalledWith({ scheduled_consent: true }, expect.anything());
  });

  it("says a saved PIN code is waiting", async () => {
    mockGet.mockResolvedValue(
      ok({
        ...NO_PINS,
        requests: [
          {
            id: "req-1",
            postal_code: "500099",
            place: null,
            status: "WAITING",
            covering_area_id: null,
            covering_area_name: null,
            created_at: "2026-12-21T10:00:00Z",
            notified_at: null,
            dismissed_at: null,
          },
        ],
      }),
    );
    const view = await showServices();

    await waitFor(() => expect(view.getByText("PIN code saved")).toBeTruthy());
    expect(view.getByText("We’ll add 500099 when we start there.")).toBeTruthy();
  });

  // The first release keyed this to the layout, and service Partners on Home saw only WhatsApp.
  it("offers Add PIN code on Home to a service Partner who already has an area", async () => {
    profileWith([AMEERPET]);
    const view = await showServices();

    await fireEvent.press(view.getByLabelText(`Working in: ${AMEERPET}`));

    expect(view.getByText("Add PIN code")).toBeTruthy();
    expect(view.queryByText("Need another area? Talk to us and we will add it.")).toBeNull();
  });

  it("keeps captains on WhatsApp, without asking the server about PIN codes", async () => {
    const view = await show();

    expect(view.getByText("No working area yet")).toBeTruthy();
    expect(view.queryByText("Add PIN code")).toBeNull();
    expect(mockGet).not.toHaveBeenCalled();
  });
});
