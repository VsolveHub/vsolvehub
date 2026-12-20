import { fireEvent, render, waitFor } from "@testing-library/react-native";
import { I18nProvider } from "@vsolve/mobile-ui";
import { Linking } from "react-native";

import { catalogs } from "../../../i18n/catalogs";
import { PresencePanel } from "./presence-panel";

const mockProfile = jest.fn();
const mockGoOnline = jest.fn();
const mockPosition = jest.fn();

jest.mock("@vsolve/mobile-core", () => ({
  getCurrentPosition: () => mockPosition(),
  hasLocationPermission: () => Promise.resolve(true),
  PERMISSION_DENIED: "PERMISSION_DENIED",
  SERVICES_DISABLED: "SERVICES_DISABLED",
  TIMEOUT: "TIMEOUT",
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("@/features/profile/queries", () => ({ usePartnerProfile: () => mockProfile() }));
jest.mock("../queries", () => ({
  useGoOnline: () => ({ mutateAsync: mockGoOnline, isPending: false, isError: false, error: null }),
  useGoOffline: () => ({ mutateAsync: jest.fn(), isPending: false }),
  useHeartbeat: () => ({ mutateAsync: jest.fn() }),
  usePresenceSnapshot: () => undefined,
}));
jest.mock("./partner-presence-provider", () => ({
  usePartnerPresence: () => ({ sessionId: null, status: "offline" }),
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
