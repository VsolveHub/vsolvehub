import { catalogs } from "@/i18n/catalogs";

import {
  availabilityCopyKeys,
  availabilityState,
  canReceiveInstantJobs,
  type AvailabilityInput,
  type AvailabilityState,
} from "./availability";

const ONLINE: AvailabilityInput = {
  presence: "online",
  hasSession: true,
  endReason: null,
  blockReason: null,
  networkOnline: true,
  locationPermission: true,
  locationSwitchOn: true,
};

const state = (changes: Partial<AvailabilityInput>) => availabilityState({ ...ONLINE, ...changes });

const ALL_STATES: AvailabilityState[] = [
  "checking",
  "connecting",
  "offline",
  "missed_offers",
  "session_expired",
  "online",
  "reconnecting",
  "permission_missing",
  "gps_disabled",
  "location_stale",
  "day_off",
  "paused",
];

describe("what the availability panel leads with", () => {
  it("says online only with a live session, a connection, location access, location on and nothing blocking", () => {
    expect(state({})).toBe("online");
    expect(canReceiveInstantJobs("online")).toBe(true);
    for (const other of ALL_STATES.filter((value) => value !== "online")) {
      expect(canReceiveInstantJobs(other)).toBe(false);
    }
  });

  it("says offline after the partner went offline themself", () => {
    expect(state({ presence: "offline", hasSession: false })).toBe("offline");
    expect(state({ presence: "offline", hasSession: false, endReason: "PARTNER_OFFLINE" })).toBe("offline");
  });

  it("names two missed offers, and asks to go online again after any other ending", () => {
    expect(state({ presence: "offline", hasSession: false, endReason: "MISSED_OFFERS" })).toBe("missed_offers");
    for (const reason of ["PRESENCE_EXPIRED", "REPLACED", "SUSPENDED", "ENDED"]) {
      expect(state({ presence: "offline", hasSession: false, endReason: reason })).toBe("session_expired");
    }
  });

  it("shows checking and connecting as themselves, never as online", () => {
    expect(state({ presence: "checking" })).toBe("checking");
    expect(state({ presence: "connecting" })).toBe("connecting");
  });

  it("asks for location access when it was refused", () => {
    expect(state({ presence: "location_denied", hasSession: false })).toBe("permission_missing");
    expect(state({ locationPermission: false })).toBe("permission_missing");
  });

  it("asks to switch location on when it is off", () => {
    expect(state({ locationSwitchOn: false })).toBe("gps_disabled");
  });

  it("says reconnecting without a connection or when the server could not be reached", () => {
    expect(state({ networkOnline: false })).toBe("reconnecting");
    expect(state({ presence: "stale" })).toBe("reconnecting");
    expect(state({ presence: "unknown" })).toBe("reconnecting");
    // The server has not heard from this phone recently.
    expect(state({ blockReason: "OFFLINE_FOR_SAME_DAY" })).toBe("reconnecting");
  });

  it("passes on the server's own reason for holding instant jobs back", () => {
    expect(state({ blockReason: "location_stale" })).toBe("location_stale");
    expect(state({ blockReason: "on_leave" })).toBe("day_off");
    expect(state({ blockReason: "instant_paused" })).toBe("paused");
  });

  it("does not guess before the phone has checked its location", () => {
    expect(state({ locationPermission: null, locationSwitchOn: null })).toBe("online");
    expect(state({ blockReason: undefined })).toBe("online");
  });

  it("puts a missing connection ahead of location problems, which cannot be confirmed without one", () => {
    expect(state({ networkOnline: false, locationPermission: false, blockReason: "location_stale" })).toBe(
      "reconnecting",
    );
    expect(state({ locationPermission: false, locationSwitchOn: false })).toBe("permission_missing");
    expect(state({ locationSwitchOn: false, blockReason: "location_stale" })).toBe("gps_disabled");
  });
});

describe("the words for each state", () => {
  it("has a heading and a line for every state in English, Telugu and Hindi", () => {
    for (const locale of ["en-IN", "te-IN", "hi-IN"] as const) {
      const catalog = catalogs[locale] as Record<string, string>;
      for (const value of ALL_STATES) {
        const keys = availabilityCopyKeys(value);
        expect([locale, keys.title, Boolean(catalog[keys.title])]).toEqual([locale, keys.title, true]);
        expect([locale, keys.detail, Boolean(catalog[keys.detail])]).toEqual([locale, keys.detail, true]);
      }
    }
  });

  it("uses the agreed English words", () => {
    const en = catalogs["en-IN"] as Record<string, string>;
    const copy = (value: AvailabilityState) => {
      const keys = availabilityCopyKeys(value);
      return [en[keys.title], en[keys.detail]];
    };
    expect(copy("offline")).toEqual(["You're offline", "Go online to receive instant jobs."]);
    expect(copy("online")[1]).toBe("Ready to receive instant jobs.");
    expect(copy("location_stale")[0]).toBe("Refresh your location to receive jobs");
    expect(copy("permission_missing")[0]).toBe("Allow location access to receive jobs");
    expect(copy("gps_disabled")[0]).toBe("Turn on your phone's location");
    expect(copy("reconnecting")[0]).toBe("Reconnecting…");
    expect(copy("day_off")[0]).toBe("Instant jobs are paused during your day off");
    expect(copy("missed_offers")[0]).toBe("You're offline after two missed offers");
    expect(copy("session_expired")[0]).toBe("Go online to receive jobs again");
  });

  it("never shows codes, ids or times", () => {
    for (const locale of ["en-IN", "te-IN", "hi-IN"] as const) {
      const catalog = catalogs[locale] as Record<string, string>;
      for (const value of ALL_STATES) {
        const keys = availabilityCopyKeys(value);
        for (const text of [catalog[keys.title], catalog[keys.detail]]) {
          expect(text).not.toMatch(/[A-Z]{3,}_[A-Z]|\{\{|\d{1,2}:\d{2}|[0-9a-f]{8}-/);
        }
      }
    }
  });
});
