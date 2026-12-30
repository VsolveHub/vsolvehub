import { fireEvent, render, screen } from "@testing-library/react-native";
import { Text } from "@vsolve/mobile-ui";
import { Linking, Platform } from "react-native";
import * as WebBrowser from "expo-web-browser";
import { MeHome } from "./me-home";
const mockPush = jest.fn();
const mockLogout = jest.fn();
const mockPresence = jest.fn();
const mockGrants = jest.fn();
jest.mock("expo-web-browser", () => ({ openBrowserAsync: jest.fn() }));
jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock("@vsolve/mobile-core", () => ({ useMobileLogout: () => mockLogout }));
jest.mock("@/features/profile/queries", () => ({ usePartnerProfile: () => ({ data: { display_name: "Lakeview PG", phone_number: "+919900000044", skills: [] } }) }));
jest.mock("@/features/presence/view/partner-presence", () => ({ PartnerPresence: () => { mockPresence(); return null; } }));
let mockCaptain: Record<string, unknown> | undefined;
jest.mock("@/features/rides/queries", () => ({ useCaptainStatus: () => ({ data: mockCaptain }) }));
jest.mock("@/features/workspace/queries", () => ({ usePartnerWorkspaceGrants: () => mockGrants() }));
beforeEach(() => { jest.clearAllMocks(); mockCaptain = undefined; mockGrants.mockReturnValue({ grants: [{ workspaceKey: "A9_STAY", actions: [] }], isPending: false }); mockLogout.mockResolvedValue(undefined); });
it("matches the website account sections and links directly to notification pages", async () => {
  await render(<MeHome />);
  for (const text of ["Lakeview PG", "Application & KYC Documents", "Verified KYC files, agreements & records", "English", "Notifications", "Notification preferences", "Push Notification Diagnostics"]) expect(screen.getByText(text)).toBeTruthy();
  expect(mockPresence).not.toHaveBeenCalled();
  expect(screen.queryByText("Specialty Workspaces")).toBeNull();

  await fireEvent.press(screen.getByText("Notification preferences"));
  expect(mockPush).toHaveBeenCalledWith("/me/notifications");
  await fireEvent.press(screen.getByText("Push Notification Diagnostics"));
  expect(mockPush).toHaveBeenCalledWith("/me/push-diagnostics");
});
it("keeps profile, bank and sign-out navigation functional", async () => {
  await render(<MeHome />);
  await fireEvent.press(screen.getByText("Personal Profile")); expect(mockPush).toHaveBeenCalledWith("/me/profile");
  await fireEvent.press(screen.getByText("Money & Earnings")); expect(mockPush).toHaveBeenCalledWith("/money");
  await fireEvent.press(screen.getByText("Sign Out")); expect(mockLogout).toHaveBeenCalledTimes(1);
});
it("uses the website's red sign-out label", async () => {
  await render(<MeHome />);
  expect(screen.getByText("Sign Out").props.className).toContain("text-red-700");
});
it("calls the configured support contact", async () => {
  const call = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
  try { await render(<MeHome />); await fireEvent.press(screen.getByText("Partner Helpline")); expect(call).toHaveBeenCalledWith("tel:+918790564634"); } finally { call.mockRestore(); }
});
it("does not show Money for a listing-only employer", async () => {
  mockGrants.mockReturnValue({ grants: [{ workspaceKey: "A10_LISTING", actions: [] }], isPending: false }); await render(<MeHome />);
  expect(screen.queryByText("Money & Earnings")).toBeNull();
});
it("shows My day rates under Me for a crew lead, and not for anyone else", async () => {
  mockGrants.mockReturnValue({ grants: [{ workspaceKey: "A3_TIME_BLOCK", actions: ["crew.manage"] }], isPending: false });
  const { unmount } = await render(<MeHome />);
  await fireEvent.press(screen.getByText("My day rates")); expect(mockPush).toHaveBeenCalledWith("/me/day-rates");
  await unmount();
  mockGrants.mockReturnValue({ grants: [{ workspaceKey: "A9_STAY", actions: [] }], isPending: false }); await render(<MeHome />);
  expect(screen.queryByText("My day rates")).toBeNull();
});

it("opens the partner website's legal pages from Me", async () => {
  await render(<MeHome />);
  expect(screen.getByText("Legal")).toBeTruthy();
  await fireEvent.press(screen.getByText("Terms & Conditions"));
  expect(WebBrowser.openBrowserAsync).toHaveBeenNthCalledWith(1, "https://partner.vsolvehub.com/terms");
  await fireEvent.press(screen.getByText("Privacy Policy"));
  expect(WebBrowser.openBrowserAsync).toHaveBeenNthCalledWith(2, "https://partner.vsolvehub.com/privacy");
});

it("offers job alerts under Notifications to a partner who gets job offers", async () => {
  mockGrants.mockReturnValue({ grants: [{ workspaceKey: "A5_CUSTOM_PROJECT", actions: [] }], isPending: false });
  await render(<MeHome />);
  await fireEvent.press(screen.getByText("Job alerts"));
  expect(mockPush).toHaveBeenCalledWith("/job-alerts");
});

it("does not offer job alerts to a stays-only or listing-only account, which never gets an offer", async () => {
  const { unmount } = await render(<MeHome />);
  expect(screen.queryByText("Job alerts")).toBeNull();
  await unmount();
  mockGrants.mockReturnValue({ grants: [{ workspaceKey: "A10_LISTING", actions: [] }], isPending: false });
  await render(<MeHome />);
  expect(screen.queryByText("Job alerts")).toBeNull();
});

it("opens account deletion from Me", async () => {
  await render(<MeHome />);
  await fireEvent.press(screen.getByText("Delete account"));
  expect(mockPush).toHaveBeenCalledWith("/me/delete-account");
});

it("shows a car owner their card and rows, and none of the home-services work", async () => {
  mockGrants.mockReturnValue({ grants: [], isPending: false });
  await render(<MeHome owner={{ card: <Text>Car card</Text>, rows: <Text>Owner rows</Text> }} />);
  for (const text of ["Car card", "Owner rows", "Personal Profile", "App Language", "Partner Helpline", "Delete account", "Sign Out"]) expect(screen.getByText(text)).toBeTruthy();
  for (const text of ["Lakeview PG", "Money & Earnings", "My work", "Application & KYC Documents"]) expect(screen.queryByText(text)).toBeNull();
  expect(mockPresence).not.toHaveBeenCalled();
  expect(screen.getByText("Choose which alerts reach this phone.")).toBeTruthy();
  expect(screen.queryByText(/dispatch offers/)).toBeNull();
});

it("keeps the job alert wording for a car owner who also does other work", async () => {
  mockGrants.mockReturnValue({ grants: [{ workspaceKey: "home_services", actions: [] }], isPending: false });
  await render(<MeHome owner={{ card: <Text>Car card</Text>, rows: null }} />);
  expect(screen.getByText(/dispatch offers/)).toBeTruthy();
});

describe("a captain", () => {
  beforeEach(() => {
    jest.replaceProperty(Platform, "OS", "android");
    mockCaptain = { approval: "APPROVED", vehicle: { vehicle_type: "BIKE", registration_number: "TS09AB1234", make_model: "Honda Shine", colour: "Black" } };
  });
  afterEach(() => jest.restoreAllMocks());

  it("gets a Rides section: the vehicle to read, and battery help", async () => {
    await render(<MeHome />);
    expect(screen.getByText("Rides")).toBeTruthy();
    expect(screen.getByText("Bike \u00b7 TS09AB1234")).toBeTruthy();
    await fireEvent.press(screen.getByText("Your vehicle"));
    expect(await screen.findByText("Honda Shine")).toBeTruthy();
    await fireEvent.press(screen.getByText("Battery help"));
    expect(await screen.findByText("Keep VSolve running")).toBeTruthy();
  });

  it("is not shown to anyone who is not a captain", async () => {
    mockCaptain = undefined;
    await render(<MeHome />);
    expect(screen.queryByText("Battery help")).toBeNull();
  });
});
