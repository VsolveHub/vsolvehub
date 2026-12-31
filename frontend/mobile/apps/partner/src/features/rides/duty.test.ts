import { Platform } from "react-native";

import { START_FAILED_MESSAGE, goOffDuty, goOnDuty, reconcileDuty } from "./duty";
import { foregroundPingsRunning, stopForegroundPings } from "./foreground-pings";

const mockRequest = jest.fn();
const mockStart = jest.fn();
const mockStop = jest.fn();
const mockHasStarted = jest.fn();
const mockAskLocation = jest.fn();
const mockReadPosition = jest.fn();
const mockStore: Record<string, string> = {};

jest.mock("expo-task-manager", () => ({ defineTask: jest.fn() }));
jest.mock("expo-location", () => ({
  Accuracy: { High: 4 },
  startLocationUpdatesAsync: (...args: unknown[]) => mockStart(...args),
  stopLocationUpdatesAsync: (...args: unknown[]) => mockStop(...args),
  hasStartedLocationUpdatesAsync: (...args: unknown[]) => mockHasStarted(...args),
  requestForegroundPermissionsAsync: (...args: unknown[]) => mockAskLocation(...args),
  getCurrentPositionAsync: (...args: unknown[]) => mockReadPosition(...args),
}));
jest.mock("@vsolve/api-client", () => ({
  request: (call: () => unknown) => mockRequest(call),
  isApiRequestError: () => false,
}));
jest.mock("@vsolve/mobile-core", () => ({
  getApiClient: () => ({ POST: (path: string) => path, GET: (path: string) => path }),
  useAuthStore: { getState: () => ({ token: "t", hydrate: async () => undefined }) },
  kvGet: async (key: string) => mockStore[key] ?? null,
  kvSet: async (key: string, value: string) => {
    mockStore[key] = value;
  },
}));

const order: string[] = [];

function paths(): string[] {
  return mockRequest.mock.calls.map(([call]) => (call as () => string)());
}

beforeEach(() => {
  jest.replaceProperty(Platform, "OS", "android");
  stopForegroundPings();
  order.length = 0;
  mockRequest.mockReset().mockImplementation(async (call: () => string) => {
    order.push(call());
    return { on_duty: true, started_at: "x", server_now: new Date().toISOString() };
  });
  mockStart.mockReset().mockImplementation(async () => {
    order.push("start-gps");
  });
  mockStop.mockReset().mockImplementation(async () => {
    order.push("stop-gps");
  });
  mockHasStarted.mockReset().mockResolvedValue(false);
});

describe("going on duty", () => {
  it("asks the server first, saves the clock, then starts GPS with the brief's options", async () => {
    await goOnDuty();

    expect(order).toEqual(["/api/v1/partner/rides/duty/start/", "start-gps"]);
    expect(mockStore["rides.clockOffsetMs"]).toBeDefined();
    expect(mockStart).toHaveBeenCalledWith(
      "rides-location",
      expect.objectContaining({ timeInterval: 5000, distanceInterval: 0 }),
    );
  });

  it("goes off duty again at once if GPS cannot start, so the server is never on duty silently", async () => {
    mockStart.mockRejectedValue(new Error("ForegroundServiceStartNotAllowedException"));

    await expect(goOnDuty()).rejects.toThrow(START_FAILED_MESSAGE);
    expect(paths()).toEqual(["/api/v1/partner/rides/duty/start/", "/api/v1/partner/rides/duty/stop/"]);
  });

  it("does not start GPS when the server refuses (no pass, not approved)", async () => {
    mockRequest.mockRejectedValue(new Error("pass_required"));

    await expect(goOnDuty()).rejects.toThrow("pass_required");
    expect(mockStart).not.toHaveBeenCalled();
  });
});

describe("going off duty", () => {
  it("stops GPS first, then tells the server", async () => {
    mockHasStarted.mockResolvedValue(true);

    await goOffDuty();

    expect(order).toEqual(["stop-gps", "/api/v1/partner/rides/duty/stop/"]);
  });
});

describe("matching the phone to the server on open", () => {
  it("restarts GPS when the server says on duty but the phone is silent", async () => {
    expect(await reconcileDuty(true)).toBe("restarted");
    expect(mockStart).toHaveBeenCalled();
  });

  it("takes the server off duty when GPS cannot restart", async () => {
    mockStart.mockRejectedValue(new Error("denied"));

    expect(await reconcileDuty(true)).toBe("stopped");
    expect(paths()).toEqual(["/api/v1/partner/rides/duty/stop/"]);
  });

  it("stops GPS when the server ended duty", async () => {
    mockHasStarted.mockResolvedValue(true);

    expect(await reconcileDuty(false)).toBe("stopped");
    expect(mockStop).toHaveBeenCalledWith("rides-location");
  });

  it("changes nothing when they already agree", async () => {
    expect(await reconcileDuty(false)).toBe("in_sync");
    mockHasStarted.mockResolvedValue(true);
    expect(await reconcileDuty(true)).toBe("in_sync");
    expect(mockStart).not.toHaveBeenCalled();
    expect(mockStop).not.toHaveBeenCalled();
  });
});

// The development preview off Android (`RIDES_ALL_PLATFORMS`): no location service, so duty
// sends the position while the app is open.
describe("off Android, in the development preview", () => {
  beforeEach(() => {
    jest.replaceProperty(Platform, "OS", "ios");
    mockAskLocation.mockReset().mockResolvedValue({ granted: true });
    mockReadPosition.mockReset().mockResolvedValue({
      timestamp: Date.now(),
      coords: { latitude: 17.44, longitude: 78.35, accuracy: 8, heading: null },
    });
  });
  afterEach(() => stopForegroundPings());

  it("goes on duty with location while using the app, never the background service", async () => {
    await goOnDuty();

    expect(mockAskLocation).toHaveBeenCalled();
    expect(mockStart).not.toHaveBeenCalled();
    expect(foregroundPingsRunning()).toBe(true);
    await waitForPing();
    expect(paths()).toContain("/api/v1/partner/rides/location/");
  });

  it("goes off duty again at once when location is refused", async () => {
    mockAskLocation.mockResolvedValue({ granted: false });

    await expect(goOnDuty()).rejects.toThrow(START_FAILED_MESSAGE);
    expect(paths()).toEqual(["/api/v1/partner/rides/duty/start/", "/api/v1/partner/rides/duty/stop/"]);
    expect(foregroundPingsRunning()).toBe(false);
  });

  it("stops sending when going off duty, or when the server ended duty", async () => {
    await goOnDuty();
    await goOffDuty();
    expect(foregroundPingsRunning()).toBe(false);

    expect(await reconcileDuty(true)).toBe("restarted");
    expect(await reconcileDuty(true)).toBe("in_sync");
    expect(await reconcileDuty(false)).toBe("stopped");
    expect(foregroundPingsRunning()).toBe(false);
    expect(mockStart).not.toHaveBeenCalled();
  });
});

async function waitForPing() {
  for (let tries = 0; tries < 20 && !paths().includes("/api/v1/partner/rides/location/"); tries += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}
