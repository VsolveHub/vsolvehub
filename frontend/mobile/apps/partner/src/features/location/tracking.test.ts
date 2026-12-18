import type { LocationObject, LocationTaskOptions } from "expo-location";
import * as TaskManager from "expo-task-manager";
import { AppState } from "react-native";

import {
  LOCATION_TASK,
  attachLocationConsumer,
  deliverLocations,
  detachLocationConsumer,
  installLocationLifecycle,
  reconcileLocationTracking,
  registerLocationConsumer,
  resetLocationTrackingForTests,
  stopAllLocationTracking,
} from "./tracking";

const mockStore: Record<string, string> = {};
let mockRunning = false;
let mockOptions: unknown = null;
const mockStart = jest.fn();
const mockStop = jest.fn();
let mockToken: string | null = "token";
const mockHydrate = jest.fn();
type AuthListener = (state: { token: string | null }, previous: { token: string | null }) => void;
let mockAuthListener: AuthListener | null = null;
let mockBeforeSignOut: (() => Promise<void>) | null = null;

jest.mock("expo-task-manager", () => ({ defineTask: jest.fn() }));
jest.mock("expo-location", () => ({
  Accuracy: { Balanced: 3, High: 4 },
  hasStartedLocationUpdatesAsync: async () => mockRunning,
  startLocationUpdatesAsync: (task: string, options: unknown) => mockStart(task, options),
  stopLocationUpdatesAsync: (task: string) => mockStop(task),
}));
jest.mock("@vsolve/mobile-ui", () => ({ COLOR_TOKENS: { action: "action" } }));
jest.mock("@vsolve/mobile-core", () => ({
  kvGet: async (key: string) => mockStore[key] ?? null,
  kvSet: async (key: string, value: string) => {
    mockStore[key] = value;
  },
  onBeforeSignOut: (task: () => Promise<void>) => {
    mockBeforeSignOut = task;
    return () => undefined;
  },
  useAuthStore: {
    getState: () => ({ token: mockToken, hydrate: async () => mockHydrate() }),
    subscribe: (listener: AuthListener) => {
      mockAuthListener = listener;
      return () => undefined;
    },
  },
}));

// Defined once, at import, the way Android finds it after starting the app without a screen.
const taskExecutor = (TaskManager.defineTask as jest.Mock).mock.calls[0]?.[1] as (body: {
  data?: { locations: LocationObject[] };
  error?: unknown;
}) => Promise<void>;

const RIDES = { accuracy: 4, timeInterval: 5000, distanceInterval: 0 } as LocationTaskOptions;
const SERVICES = { accuracy: 3, timeInterval: 300_000, distanceInterval: 0 } as LocationTaskOptions;
const ridesDeliver = jest.fn(async () => undefined);
const servicesDeliver = jest.fn(async () => undefined);
const servicesBeforeSignOut = jest.fn(async () => undefined);
const servicesSignedOut = jest.fn();
let appState = "active";

function reading(timestamp: number): LocationObject {
  return {
    timestamp,
    coords: { latitude: 17.44, longitude: 78.35, altitude: null, accuracy: 20, altitudeAccuracy: null, heading: null, speed: null },
  };
}

function active(): unknown {
  return JSON.parse(mockStore["location.activeConsumers"] ?? "null");
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeAll(() => {
  Object.defineProperty(AppState, "currentState", { configurable: true, get: () => appState });
});

beforeEach(() => {
  for (const key of Object.keys(mockStore)) delete mockStore[key];
  mockRunning = false;
  mockOptions = null;
  mockToken = "token";
  appState = "active";
  mockStart.mockReset().mockImplementation(async (_task: string, options: unknown) => {
    mockRunning = true;
    mockOptions = options;
  });
  mockStop.mockReset().mockImplementation(async () => {
    mockRunning = false;
    mockOptions = null;
  });
  mockHydrate.mockReset();
  for (const mock of [ridesDeliver, servicesDeliver, servicesBeforeSignOut, servicesSignedOut]) mock.mockClear();
  resetLocationTrackingForTests();
  registerLocationConsumer("rides", { rank: 2, options: () => RIDES, deliver: ridesDeliver });
  registerLocationConsumer("services", {
    rank: 1,
    options: () => SERVICES,
    deliver: servicesDeliver,
    beforeSignOut: servicesBeforeSignOut,
    signedOut: servicesSignedOut,
  });
});

describe("one service, two independent consumers", () => {
  it("starts for Services at Services' settings and stops when Services leaves", async () => {
    expect(await attachLocationConsumer("services")).toBe("started");
    expect(mockStart).toHaveBeenCalledWith(LOCATION_TASK, SERVICES);
    expect(active()).toEqual(["services"]);

    expect(await detachLocationConsumer("services")).toBe(true);
    expect(mockStop).toHaveBeenCalledWith(LOCATION_TASK);
    expect(mockRunning).toBe(false);
    expect(active()).toEqual([]);
  });

  it("restarts nothing when the same consumer starts again", async () => {
    await attachLocationConsumer("rides");
    expect(await attachLocationConsumer("rides")).toBe("unchanged");
    expect(mockStart).toHaveBeenCalledTimes(1);
  });

  it("keeps one consumer when it is registered twice, with its newest settings", async () => {
    const newer = { ...SERVICES, timeInterval: 240_000 } as LocationTaskOptions;
    registerLocationConsumer("services", { rank: 1, options: () => newer, deliver: servicesDeliver });

    await attachLocationConsumer("services");
    await deliverLocations([reading(1)]);

    expect(mockStart).toHaveBeenCalledWith(LOCATION_TASK, newer);
    expect(servicesDeliver).toHaveBeenCalledTimes(1);
  });

  it("runs at Rides' settings while both are active, and both receive every reading", async () => {
    await attachLocationConsumer("services");
    expect(await attachLocationConsumer("rides")).toBe("reconfigured");
    expect(mockOptions).toBe(RIDES);
    expect(mockStop).not.toHaveBeenCalled();

    await deliverLocations([reading(1)]);
    expect(ridesDeliver).toHaveBeenCalledWith([reading(1)]);
    expect(servicesDeliver).toHaveBeenCalledWith([reading(1)]);
  });

  it("does not restart Rides when Services joins, and Rides keeps its trip settings when Services leaves", async () => {
    await attachLocationConsumer("rides");
    expect(await attachLocationConsumer("services")).toBe("unchanged");
    expect(await detachLocationConsumer("services")).toBe(true);

    expect(mockStart).toHaveBeenCalledTimes(1);
    expect(mockStop).not.toHaveBeenCalled();
    expect(mockOptions).toBe(RIDES);
    await deliverLocations([reading(1)]);
    expect(ridesDeliver).toHaveBeenCalled();
    expect(servicesDeliver).not.toHaveBeenCalled();
  });

  it("returns to Services' settings at once when Rides ends on screen, without stopping", async () => {
    await attachLocationConsumer("services");
    await attachLocationConsumer("rides");

    await detachLocationConsumer("rides");

    expect(mockStop).not.toHaveBeenCalled();
    expect(mockOptions).toBe(SERVICES);
    expect(active()).toEqual(["services"]);
  });

  it("keeps Rides' settings when Rides ends in the background, losing no update, until the app returns", async () => {
    await attachLocationConsumer("services");
    await attachLocationConsumer("rides");
    appState = "background";

    await detachLocationConsumer("rides");
    expect(mockOptions).toBe(RIDES); // Android refuses to reconfigure from the background
    await deliverLocations([reading(1)]);
    expect(servicesDeliver).toHaveBeenCalled();
    expect(ridesDeliver).not.toHaveBeenCalled();

    appState = "active";
    await reconcileLocationTracking();
    expect(mockOptions).toBe(SERVICES);
  });
});

describe("never tracking without a reason", () => {
  it("stops a service nobody is using at its next reading", async () => {
    mockRunning = true;
    mockStore["location.activeConsumers"] = "[]";

    await deliverLocations([reading(1)]);

    expect(mockStop).toHaveBeenCalledWith(LOCATION_TASK);
    expect(ridesDeliver).not.toHaveBeenCalled();
    expect(servicesDeliver).not.toHaveBeenCalled();
  });

  it("stops a service nobody is using when the app returns, and never starts one from nothing", async () => {
    mockRunning = true;
    mockStore["location.activeConsumers"] = "[]";
    await reconcileLocationTracking();
    expect(mockStop).toHaveBeenCalled();

    mockStore["location.activeConsumers"] = JSON.stringify(["services"]);
    await reconcileLocationTracking();
    expect(mockStart).not.toHaveBeenCalled();
  });

  it("stops everything without a session token, and sends nothing", async () => {
    await attachLocationConsumer("services");
    mockToken = null;

    await deliverLocations([reading(1)]);

    expect(mockHydrate).toHaveBeenCalled();
    expect(mockStop).toHaveBeenCalledWith(LOCATION_TASK);
    expect(servicesDeliver).not.toHaveBeenCalled();
    expect(active()).toEqual([]);
  });

  it("leaves nothing claiming the service when Android refuses to start it", async () => {
    mockStart.mockRejectedValueOnce(new Error("ForegroundServiceStartNotAllowedException"));

    await expect(attachLocationConsumer("services")).rejects.toThrow();
    expect(active()).toEqual([]);
  });

  it("leaves a running consumer as it was when another one cannot start", async () => {
    await attachLocationConsumer("services");
    mockStart.mockImplementationOnce(async () => {
      throw new Error("ForegroundServiceStartNotAllowedException");
    });

    await expect(attachLocationConsumer("rides")).rejects.toThrow();
    expect(mockRunning).toBe(true);
    expect(mockOptions).toBe(SERVICES);
    expect(active()).toEqual(["services"]);
  });

  it("stops nothing twice", async () => {
    await stopAllLocationTracking();
    expect(mockStop).not.toHaveBeenCalled();
    expect(active()).toEqual([]);
  });
});

describe("after Android restarts the app without a screen", () => {
  it("hands readings to the consumers recorded in storage", async () => {
    mockRunning = true;
    mockStore["location.activeConsumers"] = JSON.stringify(["services"]);

    await taskExecutor({ data: { locations: [reading(7)] } });

    expect(servicesDeliver).toHaveBeenCalledWith([reading(7)]);
    expect(ridesDeliver).not.toHaveBeenCalled();
  });

  it("treats a service from before this update as Rides duty, and does not restart it", async () => {
    mockRunning = true;

    await taskExecutor({ data: { locations: [reading(7)] } });
    expect(ridesDeliver).toHaveBeenCalled();
    expect(await attachLocationConsumer("rides")).toBe("unchanged");
    expect(mockStart).not.toHaveBeenCalled();
  });

  it("ignores a delivery that carries an error", async () => {
    await attachLocationConsumer("services");
    await taskExecutor({ error: new Error("location unavailable") });
    expect(servicesDeliver).not.toHaveBeenCalled();
  });
});

describe("signing out and changing account", () => {
  it("lets each domain clean up with the token still valid, then stops everything", async () => {
    installLocationLifecycle();
    await attachLocationConsumer("services");

    await mockBeforeSignOut?.();

    expect(servicesBeforeSignOut).toHaveBeenCalled();
    expect(mockStop).toHaveBeenCalledWith(LOCATION_TASK);
    expect(active()).toEqual([]);
  });

  it("stops tracking and forgets local state when another account signs in on this phone", async () => {
    installLocationLifecycle();
    await attachLocationConsumer("services");

    mockAuthListener?.({ token: "someone-else" }, { token: "token" });
    await settle();

    expect(mockStop).toHaveBeenCalledWith(LOCATION_TASK);
    expect(servicesSignedOut).toHaveBeenCalled();
  });

  it("does nothing when someone signs in on a phone that had no session", async () => {
    installLocationLifecycle();
    await attachLocationConsumer("services");

    mockAuthListener?.({ token: "token" }, { token: null });
    await settle();

    expect(mockStop).not.toHaveBeenCalled();
    expect(servicesSignedOut).not.toHaveBeenCalled();
  });
});
