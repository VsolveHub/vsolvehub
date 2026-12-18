import { ApiRequestError } from "@vsolve/api-client";
import type { LocationObject } from "expo-location";
import { Platform } from "react-native";

import { resetClockForTests } from "@/features/location/clock";
import { attachLocationConsumer, detachLocationConsumer, registerLocationConsumer } from "@/features/location/tracking";
import { useLocaleStore } from "@/i18n/locale-store";

import {
  SERVICES_MOVED_METERS,
  SERVICES_READING_INTERVAL_MS,
  SERVICES_REFRESH_MS,
  beatIsDue,
  endReasonOf,
  resumeBackgroundPresence,
  sendServicesBeat,
  servicesLocationOptions,
  startBackgroundPresence,
  stopBackgroundPresence,
} from "./background-location";
import { clearStoredSession, readPersistedSession } from "./stored-session";

const mockStore: Record<string, string> = {};
const mockPost = jest.fn();

jest.mock("@vsolve/api-client", () => ({
  ...jest.requireActual("@vsolve/api-client"),
  request: (operation: () => Promise<unknown>) => operation(),
}));
jest.mock("@vsolve/mobile-core", () => ({
  getApiClient: () => ({ POST: (path: string, init: unknown) => mockPost(path, init) }),
  kvGet: async (key: string) => mockStore[key] ?? null,
  kvSet: async (key: string, value: string) => {
    mockStore[key] = value;
  },
}));
jest.mock("expo-location", () => ({ Accuracy: { Balanced: 3, High: 4 } }));
jest.mock("@/features/location/tracking", () => ({
  BRAND_NOTIFICATION_COLOR: "action",
  attachLocationConsumer: jest.fn(),
  detachLocationConsumer: jest.fn(),
  registerLocationConsumer: jest.fn(),
  newestLocation: (locations: readonly { timestamp: number }[]) =>
    locations.reduce<{ timestamp: number } | null>(
      (newest, location) => (newest === null || location.timestamp > newest.timestamp ? location : newest),
      null,
    ),
}));
jest.mock("./stored-session", () => ({ readPersistedSession: jest.fn(), clearStoredSession: jest.fn() }));

// Registered once, at import, so the shared service can reach Services after a restart.
const registration = (registerLocationConsumer as jest.Mock).mock.calls[0] as [
  string,
  { rank: number; deliver: unknown; beforeSignOut: () => Promise<void>; signedOut: () => Promise<void> },
];

const attach = attachLocationConsumer as jest.Mock;
const detach = detachLocationConsumer as jest.Mock;
const readSession = readPersistedSession as jest.Mock;
const clearSession = clearStoredSession as jest.Mock;

const NOW = Date.parse("2026-12-18T09:00:00Z");
const HOME = { latitude: 17.44, longitude: 78.35 };
const SESSION = "session-1";
const CONSENT = "2026-07";
const LAST_BEAT = "presence.lastBackgroundBeat";
let now = NOW;
let restorePlatform: (() => void) | null = null;

function reading(overrides: { at?: number; accuracy?: number | null; latitude?: number } = {}): LocationObject {
  return {
    timestamp: overrides.at ?? now - 4000,
    coords: {
      latitude: overrides.latitude ?? HOME.latitude,
      longitude: HOME.longitude,
      accuracy: overrides.accuracy === undefined ? 25.2 : overrides.accuracy,
      altitude: null,
      altitudeAccuracy: null,
      heading: null,
      speed: null,
    },
  };
}

function apiError(status: number, code: string, details: unknown = {}): ApiRequestError {
  return Object.assign(Object.create(ApiRequestError.prototype) as ApiRequestError, { status, code, details });
}

function heartbeatBody(): unknown {
  return (mockPost.mock.calls.at(-1)?.[1] as { body: unknown } | undefined)?.body;
}

function lastBeat(): unknown {
  const raw = mockStore[LAST_BEAT];
  return raw ? JSON.parse(raw) : null;
}

function onAndroid(): void {
  restorePlatform = jest.replaceProperty(Platform, "OS", "android").restore;
}

beforeEach(() => {
  for (const key of Object.keys(mockStore)) delete mockStore[key];
  now = NOW;
  jest.spyOn(Date, "now").mockImplementation(() => now);
  mockPost.mockReset().mockResolvedValue({ id: SESSION, server_now: "2026-12-18T09:00:30Z" });
  attach.mockReset().mockResolvedValue("started");
  detach.mockReset().mockResolvedValue(true);
  readSession.mockReset().mockResolvedValue(SESSION);
  clearSession.mockReset();
  resetClockForTests();
  useLocaleStore.setState({ locale: "en-IN" });
  mockStore["presence.locationConsent"] = CONSENT;
});

afterEach(() => {
  (Date.now as jest.Mock).mockRestore();
  restorePlatform?.();
  restorePlatform = null;
});

describe("the shared service's settings for Services", () => {
  it("takes a low-power reading every five minutes, without a distance filter that would starve a partner at home", () => {
    expect(servicesLocationOptions()).toEqual({
      accuracy: 3,
      timeInterval: 5 * 60_000,
      distanceInterval: 0,
      deferredUpdatesInterval: 0,
      foregroundService: {
        notificationTitle: "VSolveHub Partner",
        notificationBody: "You're online and available for instant jobs.",
        notificationColor: "action",
        killServiceOnDestroy: false,
      },
    });
  });

  it("writes the notification in the partner's language", () => {
    useLocaleStore.setState({ locale: "hi-IN" });
    expect(servicesLocationOptions().foregroundService?.notificationBody).toBe(
      "आप ऑनलाइन हैं और तुरंत मिलने वाले कामों के लिए उपलब्ध हैं।",
    );
  });

  it("is registered below Rides, so Rides' faster settings win when both are active", () => {
    expect(registration[0]).toBe("services");
    expect(registration[1].rank).toBe(1);
    expect(registration[1].deliver).toBe(sendServicesBeat);
  });
});

describe("when a heartbeat is due", () => {
  const last = { at: NOW, ...HOME };

  it("sends the first one at once, and again about every ten minutes", () => {
    expect(beatIsDue(null, NOW, HOME)).toBe(true);
    expect(beatIsDue(last, NOW + SERVICES_READING_INTERVAL_MS - 1000, HOME)).toBe(false);
    // A reading that arrives a little early still counts as the ten-minute one.
    expect(beatIsDue(last, NOW + SERVICES_REFRESH_MS - 60_000, HOME)).toBe(true);
  });

  it("sends sooner once the partner has moved a kilometre, and not for a short walk", () => {
    const moved = { latitude: HOME.latitude + 0.011, longitude: HOME.longitude }; // about 1.2 km north
    const walked = { latitude: HOME.latitude + 0.002, longitude: HOME.longitude }; // about 220 m
    expect(beatIsDue(last, NOW + 60_000, moved)).toBe(true);
    expect(beatIsDue(last, NOW + 60_000, walked)).toBe(false);
    expect(SERVICES_MOVED_METERS).toBe(1000);
  });

  it("sends when the phone's clock went backwards rather than waiting for it to catch up", () => {
    expect(beatIsDue(last, NOW - 3_600_000, HOME)).toBe(true);
  });
});

describe("one batch of readings with the screen off", () => {
  it("sends the session's heartbeat with the newest accurate reading and when it was taken", async () => {
    mockStore["rides.clockOffsetMs"] = "2000"; // the server's clock is 2 s ahead of the phone's
    const older = reading({ at: now - 60_000, latitude: 17.43 });
    const newest = reading({ at: now - 4000 });

    await expect(sendServicesBeat([newest, older])).resolves.toBe("sent");

    expect(mockPost).toHaveBeenCalledWith("/api/v1/partner/presence/heartbeat/", expect.anything());
    expect(heartbeatBody()).toEqual({
      session_id: SESSION,
      latitude: "17.440000",
      longitude: "78.350000",
      accuracy_m: 26,
      consent_version: CONSENT,
      captured_at: new Date(now - 4000 + 2000).toISOString(),
    });
    expect(lastBeat()).toEqual({ at: NOW, ...HOME });
    expect(mockStore["rides.clockOffsetMs"]).toBe("30000"); // learned from the answer's server_now
  });

  it("keeps the session alive without a location when the reading is too rough or missing", async () => {
    await sendServicesBeat([reading({ accuracy: 900 })]);
    expect(heartbeatBody()).toEqual({ session_id: SESSION });

    mockStore[LAST_BEAT] = "";
    await sendServicesBeat([reading({ accuracy: null })]);
    expect(heartbeatBody()).toEqual({ session_id: SESSION });

    mockStore[LAST_BEAT] = "";
    await sendServicesBeat([]);
    expect(heartbeatBody()).toEqual({ session_id: SESSION });
  });

  it("sends no location without the partner's location consent", async () => {
    delete mockStore["presence.locationConsent"];
    await sendServicesBeat([reading()]);
    expect(heartbeatBody()).toEqual({ session_id: SESSION });
  });

  it("stays quiet between heartbeats, and keeps the last sent position across a reading with none", async () => {
    await sendServicesBeat([reading()]);
    now += SERVICES_READING_INTERVAL_MS;
    await expect(sendServicesBeat([reading()])).resolves.toBe("skipped");
    expect(mockPost).toHaveBeenCalledTimes(1);

    now += SERVICES_READING_INTERVAL_MS;
    await expect(sendServicesBeat([reading({ accuracy: 900 })])).resolves.toBe("sent");
    expect(lastBeat()).toEqual({ at: now, ...HOME });
  });

  it("stops the Services use of the service when the phone is no longer online", async () => {
    readSession.mockResolvedValue(null);

    await expect(sendServicesBeat([reading()])).resolves.toBe("ended");

    expect(mockPost).not.toHaveBeenCalled();
    expect(detach).toHaveBeenCalledWith("services");
  });

  it.each([
    ["the session was ended or replaced", apiError(409, "partner_presence_ended", { end_reason: "REPLACED" }), "REPLACED"],
    ["missed offers took the partner offline", apiError(409, "partner_presence_ended", { end_reason: "MISSED_OFFERS" }), "MISSED_OFFERS"],
    ["the partner was suspended", apiError(403, "partner_not_operationally_eligible"), "ENDED"],
    ["the sign-in expired", apiError(401, "not_authenticated"), "ENDED"],
  ])("goes offline on the phone, with the reason, when %s", async (_case, error, reason) => {
    mockPost.mockRejectedValue(error);
    mockStore[LAST_BEAT] = JSON.stringify({ at: NOW - SERVICES_REFRESH_MS, ...HOME });

    await expect(sendServicesBeat([reading()])).resolves.toBe("ended");

    expect(clearSession).toHaveBeenCalledWith({ endReason: reason });
    expect(detach).toHaveBeenCalledWith("services");
    expect(lastBeat()).toBeNull();
  });

  it.each([
    ["there is no signal", new Error("Network request failed")],
    ["the server has a fault", apiError(503, "service_unavailable")],
    ["the reading was refused", apiError(400, "validation_error")],
  ])("keeps the session and tries again at the next reading when %s", async (_case, error) => {
    mockPost.mockRejectedValueOnce(error);

    await expect(sendServicesBeat([reading()])).resolves.toBe("dropped");
    expect(clearSession).not.toHaveBeenCalled();
    expect(detach).not.toHaveBeenCalled();

    now += SERVICES_READING_INTERVAL_MS;
    await expect(sendServicesBeat([reading()])).resolves.toBe("sent");
    expect(mockPost).toHaveBeenCalledTimes(2);
  });
});

describe("starting and stopping Services reporting", () => {
  it("does nothing on a phone without Android's location service", async () => {
    restorePlatform = jest.replaceProperty(Platform, "OS", "ios").restore;

    await expect(startBackgroundPresence({ consentVersion: CONSENT })).resolves.toBe("unsupported");
    await expect(resumeBackgroundPresence()).resolves.toBe("unsupported");
    await stopBackgroundPresence();

    expect(attach).not.toHaveBeenCalled();
    expect(detach).not.toHaveBeenCalled();
  });

  it("starts from Go Online without repeating the location Go Online just sent", async () => {
    onAndroid();
    delete mockStore["presence.locationConsent"];

    await expect(startBackgroundPresence({ consentVersion: CONSENT, sent: HOME })).resolves.toBe("started");

    expect(attach).toHaveBeenCalledWith("services");
    expect(mockStore["presence.locationConsent"]).toBe(CONSENT);
    await expect(sendServicesBeat([reading()])).resolves.toBe("skipped");
  });

  it("resumes on returning to the app only for a partner who started it before", async () => {
    onAndroid();
    delete mockStore["presence.locationConsent"];
    await expect(resumeBackgroundPresence()).resolves.toBe("no_consent");
    expect(attach).not.toHaveBeenCalled();

    mockStore["presence.locationConsent"] = CONSENT;
    attach.mockResolvedValue("unchanged");
    await expect(resumeBackgroundPresence()).resolves.toBe("unchanged");
  });

  it("stops on Go Offline and never throws", async () => {
    onAndroid();
    mockStore[LAST_BEAT] = JSON.stringify({ at: NOW, ...HOME });
    detach.mockRejectedValue(new Error("not running"));

    await expect(stopBackgroundPresence()).resolves.toBeUndefined();
    expect(detach).toHaveBeenCalledWith("services");
    expect(lastBeat()).toBeNull();
  });
});

describe("signing out", () => {
  it("takes the partner offline on the server while the token still works", async () => {
    await registration[1].beforeSignOut();

    expect(mockPost).toHaveBeenCalledWith("/api/v1/partner/presence/offline/", { body: { session_id: SESSION } });
    expect(clearSession).toHaveBeenCalled();
  });

  it("still forgets the session on the phone when there is no signal", async () => {
    mockPost.mockRejectedValue(new Error("Network request failed"));
    await registration[1].beforeSignOut();
    expect(clearSession).toHaveBeenCalled();
  });

  it("forgets the session when another account signs in", async () => {
    mockStore[LAST_BEAT] = JSON.stringify({ at: NOW, ...HOME });
    await registration[1].signedOut();
    expect(clearSession).toHaveBeenCalled();
    expect(lastBeat()).toBeNull();
    expect(mockPost).not.toHaveBeenCalled();
  });
});

describe("the reason the server gave", () => {
  it("reads end_reason only from an API error that carries one", () => {
    expect(endReasonOf(apiError(409, "partner_presence_ended", { end_reason: "PRESENCE_EXPIRED" }))).toBe(
      "PRESENCE_EXPIRED",
    );
    expect(endReasonOf(apiError(409, "partner_presence_ended", {}))).toBeNull();
    expect(endReasonOf(apiError(409, "partner_presence_ended", { end_reason: "" }))).toBeNull();
    expect(endReasonOf(new Error("Network request failed"))).toBeNull();
  });
});
