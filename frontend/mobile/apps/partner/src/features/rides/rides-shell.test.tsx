import { fireEvent, render } from "@testing-library/react-native";
import { ConfirmProvider } from "@vsolve/mobile-ui";
import { Platform } from "react-native";

import TabsLayout from "../../../app/(app)/(tabs)/_layout";
import { getPartnerChromeMode, routeRequiresPartnerRole } from "../session/chrome";
import { RIDES_TAP_FIRST_NAV } from "../workspace/registry";
import { RIDES_ALL_PLATFORMS, blockedReasonTexts, isCaptainShell, ridesOnPlatform } from "./model/shell";

const mockPush = jest.fn();
const mockReplace = jest.fn();
let mockPathname = "/home";
let mockCaptain: { approval: string } | undefined;
let mockOwner = false;
let mockHost = false;

jest.mock("expo-router", () => ({
  usePathname: () => mockPathname,
  useRouter: () => ({ push: mockPush, replace: mockReplace, back: jest.fn() }),
  Slot: () => null,
}));
jest.mock("@vsolve/mobile-core", () => ({ useMobileLogout: () => jest.fn() }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("@/features/notifications/view/job-alerts-banner", () => ({ JobAlertsBanner: () => null, PushPermissionBanner: () => null }));
jest.mock("@/features/notifications/queries", () => ({
  useUnreadNotificationCount: () => ({ isSuccess: true, data: { unread: 0 } }),
}));
jest.mock("@/features/workspace/queries", () => ({ usePartnerWorkspaceGrants: () => ({ grants: [] }) }));
jest.mock("@/features/shared-rides/api", () => ({
  useDriverHome: ({ enabled }: { enabled: boolean }) => ({ data: enabled && mockOwner ? { is_approved: true } : undefined }),
}));
jest.mock("@/features/vehicles/use-vehicle-host", () => ({ useVehicleHost: () => ({ host: mockHost, pending: false }) }));
jest.mock("@/features/rides/queries", () => ({ useCaptainStatus: () => ({ data: mockCaptain }) }));

function setOs(os: "android" | "ios") {
  Object.defineProperty(Platform, "OS", { get: () => os, configurable: true });
}

beforeEach(() => {
  mockPush.mockClear();
  mockReplace.mockClear();
  mockPathname = "/home";
  mockCaptain = undefined;
  mockOwner = false;
  mockHost = false;
  setOs("android");
});

describe("which shell a partner gets", () => {
  it("is the Rides shell only for a captain, only on Android", () => {
    expect(isCaptainShell({ approval: "APPROVED" } as never, "android")).toBe(true);
    for (const approval of ["DRAFT", "SUBMITTED", "UNDER_REVIEW", "CHANGES_REQUIRED", "SUSPENDED"]) {
      expect(isCaptainShell({ approval } as never, "android")).toBe(false);
    }
    expect(isCaptainShell({ approval: "NOT_STARTED" } as never, "android")).toBe(false);
    expect(isCaptainShell({ approval: "APPROVED" } as never, "ios")).toBe(false);
    expect(isCaptainShell(undefined, "android")).toBe(false);
  });

  it("opens on every platform only in the development preview, still for approved captains only", () => {
    // Off unless EXPO_PUBLIC_RIDES_ALL_PLATFORMS is "true" in a development build.
    expect(RIDES_ALL_PLATFORMS).toBe(false);
    for (const os of ["ios", "web"]) {
      expect(ridesOnPlatform(os, false)).toBe(false);
      expect(ridesOnPlatform(os, true)).toBe(true);
      expect(isCaptainShell({ approval: "APPROVED" } as never, os, true)).toBe(true);
      expect(isCaptainShell({ approval: "SUBMITTED" } as never, os, true)).toBe(false);
    }
    expect(ridesOnPlatform("android", false)).toBe(true);
  });

  it("gives a captain Home, Rides, Wallet, Alerts and Me, and sends Home to the Rides home", async () => {
    mockCaptain = { approval: "APPROVED" };

    const view = await render(
      <ConfirmProvider>
        <TabsLayout />
      </ConfirmProvider>,
    );

    expect(view.getByText("Rides")).toBeTruthy();
    expect(view.getByText("Wallet")).toBeTruthy();
    expect(view.queryByText("Work")).toBeNull();
    expect(view.queryByText("Money")).toBeNull();
    expect(mockReplace).toHaveBeenCalledWith("/rides");
  });

  it("leaves a partner who is not a captain exactly as before", async () => {
    mockCaptain = { approval: "NOT_STARTED" };

    const view = await render(
      <ConfirmProvider>
        <TabsLayout />
      </ConfirmProvider>,
    );

    expect(view.getByText("Work")).toBeTruthy();
    expect(view.getByText("Money")).toBeTruthy();
    expect(view.queryByText("Wallet")).toBeNull();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("leaves the header to the vehicle screens, and to the home of a partner with vehicles", async () => {
    const shell = async () =>
      render(
        <ConfirmProvider>
          <TabsLayout />
        </ConfirmProvider>,
      );
    mockPathname = "/rentals/vehicles/new";
    const form = await shell();
    expect(form.queryByLabelText("Go back")).toBeNull();
    expect(form.queryByText("Money")).toBeNull();
    await form.unmount();

    mockPathname = "/home";
    mockHost = true;
    const home = await shell();
    expect(home.queryByLabelText("Account")).toBeNull();
    expect(home.getByText("Money")).toBeTruthy();
  });

  it("keeps a captain whose application is sent but not approved on Home, never bouncing to Rides", async () => {
    // Rides needs an approved partner, so the guard would send them straight back to Home: the
    // loop that crashed the app with "Maximum update depth exceeded".
    mockCaptain = { approval: "SUBMITTED" };

    const view = await render(
      <ConfirmProvider>
        <TabsLayout />
      </ConfirmProvider>,
    );

    expect(view.queryByText("Wallet")).toBeNull();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("navigates to the Notifications page when Alerts is pressed", async () => {
    mockCaptain = { approval: "NOT_STARTED" };

    const view = await render(
      <ConfirmProvider>
        <TabsLayout />
      </ConfirmProvider>,
    );
    await fireEvent.press(view.getByLabelText("Notifications, nothing unread"));

    expect(mockPush).toHaveBeenCalledWith("/notifications");
  });

  it("opens the same page from Alerts on the tabs of a partner with vehicles", async () => {
    mockHost = true;

    const view = await render(
      <ConfirmProvider>
        <TabsLayout />
      </ConfirmProvider>,
    );
    await fireEvent.press(view.getByLabelText("Notifications, nothing unread"));

    expect(mockPush).toHaveBeenCalledWith("/notifications");
  });

  it("sends an approved car owner with no other work to their shared rides home", async () => {
    mockCaptain = { approval: "NOT_STARTED" };
    mockOwner = true;

    await render(
      <ConfirmProvider>
        <TabsLayout />
      </ConfirmProvider>,
    );

    expect(mockReplace).toHaveBeenCalledWith("/shared-rides");
  });

  it("keeps the shared rides tabs on a car owner's profile page", async () => {
    mockCaptain = { approval: "NOT_STARTED" };
    mockOwner = true;
    mockPathname = "/me/profile";
    const view = await render(
      <ConfirmProvider>
        <TabsLayout />
      </ConfirmProvider>,
    );
    expect(view.getByText("Requests")).toBeTruthy();
    expect(view.queryByText("Work")).toBeNull();
    await fireEvent.press(view.getByRole("tab", { name: "Me" }));
    expect(mockReplace).toHaveBeenCalledWith("/shared-rides/me");
  });

  it("never shows the Rides shell on an iPhone", async () => {
    setOs("ios");
    mockCaptain = { approval: "APPROVED" };

    const view = await render(
      <ConfirmProvider>
        <TabsLayout />
      </ConfirmProvider>,
    );

    expect(view.queryByText("Wallet")).toBeNull();
    expect(mockReplace).not.toHaveBeenCalled();
  });
});

describe("the Rides routes", () => {
  it("are full tab screens that need an approved partner, except the vehicle step", () => {
    for (const path of ["/rides", "/rides/history", "/rides/wallet"]) {
      expect(getPartnerChromeMode(path)).toBe("full");
      expect(routeRequiresPartnerRole(path)).toBe(true);
    }
    expect(routeRequiresPartnerRole("/rides/vehicle")).toBe(false);
    expect(RIDES_TAP_FIRST_NAV.map((item) => item.label)).toEqual([
      "Home",
      "Rides",
      "Wallet",
      "Alerts",
      "Me",
    ]);
  });

  it("explain in plain words why duty is blocked", () => {
    expect(blockedReasonTexts(["not_approved", "fee_due"])).toEqual([
      "You can go on duty once your captain application is approved.",
      "Pay your daily fee in Wallet to go on duty.",
    ]);
    expect(blockedReasonTexts(["something_new"])).toEqual(["You can't go on duty yet."]);
  });
});
