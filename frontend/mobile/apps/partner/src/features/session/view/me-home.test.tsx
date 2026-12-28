import { fireEvent, render, screen } from "@testing-library/react-native";
import { Linking } from "react-native";
import * as WebBrowser from "expo-web-browser";
import { MeHome } from "./me-home";
const mockPush = jest.fn();
const mockLogout = jest.fn();
const mockEmbedded = jest.fn();
const mockPresence = jest.fn();
const mockGrants = jest.fn();
const mockJobAlerts = jest.fn();
jest.mock("expo-web-browser", () => ({ openBrowserAsync: jest.fn() }));
jest.mock("@/features/job-alerts/view/job-alerts-card", () => ({ JobAlertsCard: () => { mockJobAlerts(); return null; } }));
jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock("@vsolve/mobile-core", () => ({ useMobileLogout: () => mockLogout }));
jest.mock("@/features/profile/queries", () => ({ usePartnerProfile: () => ({ data: { display_name: "Lakeview PG", phone_number: "+919900000044", skills: [] } }) }));
jest.mock("@/features/presence/view/partner-presence", () => ({ PartnerPresence: () => { mockPresence(); return null; } }));
jest.mock("@/features/notifications/view/partner-push-preferences-screen", () => ({ PartnerPushPreferencesScreen: (props: unknown) => { mockEmbedded(props); return null; } }));
jest.mock("@/features/rides/queries", () => ({ useCaptainStatus: () => ({ data: undefined }) }));
jest.mock("@/features/workspace/queries", () => ({ usePartnerWorkspaceGrants: () => mockGrants() }));
beforeEach(() => { jest.clearAllMocks(); mockGrants.mockReturnValue({ grants: [{ workspaceKey: "A9_STAY", actions: [] }], isPending: false }); mockLogout.mockResolvedValue(undefined); });
it("matches the website account sections and embeds notification preferences", async () => {
  await render(<MeHome />);
  for (const text of ["Lakeview PG", "Application & KYC Documents", "Verified KYC files, agreements & records", "English", "Notifications"]) expect(screen.getByText(text)).toBeTruthy();
  expect(mockEmbedded).toHaveBeenCalledWith({ embedded: true }); expect(mockPresence).not.toHaveBeenCalled();
  expect(screen.queryByText("Specialty Workspaces")).toBeNull();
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

// The defect: an approved partner had no way to open Job alerts or send a test ring — the card
// lived only on the application screens, and Me's embedded notification list hides its button.
it("offers job alerts on Me to a partner who gets job offers", async () => {
  mockGrants.mockReturnValue({ grants: [{ workspaceKey: "A5_CUSTOM_PROJECT", actions: [] }], isPending: false });
  await render(<MeHome />);
  expect(mockJobAlerts).toHaveBeenCalled();
});

it("does not offer job alerts to a stays-only or listing-only account, which never gets an offer", async () => {
  const { unmount } = await render(<MeHome />);
  expect(mockJobAlerts).not.toHaveBeenCalled();
  await unmount();
  mockGrants.mockReturnValue({ grants: [{ workspaceKey: "A10_LISTING", actions: [] }], isPending: false });
  await render(<MeHome />);
  expect(mockJobAlerts).not.toHaveBeenCalled();
});

it("opens account deletion from Me", async () => {
  await render(<MeHome />);
  await fireEvent.press(screen.getByText("Delete account"));
  expect(mockPush).toHaveBeenCalledWith("/me/delete-account");
});
