import type { JobAlertPhoneStatus } from "../native";
import { jobAlertChecks } from "./checks";

const healthy: JobAlertPhoneStatus = {
  notifications: true,
  channelOn: true,
  ringOnSilent: true,
  alarmVolume: true,
  fullScreen: true,
  batteryUnrestricted: true,
  manufacturer: "google",
  overlay: true,
};

// One store for every fresh copy of the module below, as the phone keeps it across launches.
const mockStore = new Map<string, string>();
jest.mock("@react-native-async-storage/async-storage", () => ({
  __esModule: true,
  default: {
    getItem: async (key: string) => mockStore.get(key) ?? null,
    setItem: async (key: string, value: string) => {
      mockStore.set(key, value);
    },
  },
}));

/** A fresh copy of the module each time: its once-a-launch guard starts unclaimed. */
function freshModule(): typeof import("./overlay-ask") {
  let loaded: typeof import("./overlay-ask") | undefined;
  jest.isolateModules(() => {
    loaded = jest.requireActual("./overlay-ask");
  });
  return loaded!;
}

beforeEach(() => {
  mockStore.clear();
});

describe("localDay", () => {
  it("is the phone's own calendar day, zero-padded", () => {
    const { localDay } = freshModule();
    expect(localDay(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
    expect(localDay(new Date(2026, 11, 29, 0, 1))).toBe("2026-12-29");
  });
});

describe("overlayIsFirstProblem", () => {
  const { overlayIsFirstProblem } = freshModule();

  it("is true when Display over other apps is the one thing left to fix", () => {
    const checks = jobAlertChecks({ permission: "granted", phone: { ...healthy, overlay: false }, autostartPhone: false });
    expect(overlayIsFirstProblem(checks)).toBe(true);
  });

  it("waits while a setting that matters more is broken: one thing at a time", () => {
    const checks = jobAlertChecks({
      permission: "granted",
      phone: { ...healthy, overlay: false, fullScreen: false },
      autostartPhone: false,
    });
    expect(overlayIsFirstProblem(checks)).toBe(false);
  });

  it("is false once it is on, before the checks are read, and on a build without the card", () => {
    const on = jobAlertChecks({ permission: "granted", phone: healthy, autostartPhone: false });
    const { overlay: _overlay, ...older } = healthy;
    const oldBuild = jobAlertChecks({ permission: "granted", phone: older, autostartPhone: false });
    expect(overlayIsFirstProblem(on)).toBe(false);
    expect(overlayIsFirstProblem(null)).toBe(false);
    expect(overlayIsFirstProblem(oldBuild)).toBe(false);
  });
});

describe("claimOverlayAsk", () => {
  it("asks on the first launch of the day and remembers the day", async () => {
    const { claimOverlayAsk, OVERLAY_ASKED_KEY } = freshModule();
    await expect(claimOverlayAsk("2026-12-29")).resolves.toBe(true);
    expect(mockStore.get(OVERLAY_ASKED_KEY)).toBe("2026-12-29");
  });

  it("asks once a launch, even with the work and the rides Home both mounted", async () => {
    const { claimOverlayAsk } = freshModule();
    const answers = await Promise.all([claimOverlayAsk("2026-12-29"), claimOverlayAsk("2026-12-29")]);
    expect(answers).toEqual([true, false]);
  });

  it("does not ask again the same day after a restart, and asks again the next day", async () => {
    await freshModule().claimOverlayAsk("2026-12-29");

    await expect(freshModule().claimOverlayAsk("2026-12-29")).resolves.toBe(false);
    await expect(freshModule().claimOverlayAsk("2026-12-30")).resolves.toBe(true);
  });
});
