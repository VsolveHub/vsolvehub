import type { Schemas } from "@vsolve/api-client";
import { describe, expect, it } from "vitest";

import { scheduleUpdate, simpleWeek, suggestedWeek, toggleDay } from "./partner-hours";
import { experienceLabel, measuredAccuracy, presenceMessage, retainChanges, savedBase } from "./partner-preferences";

describe("service partner preferences", () => {
  it("distinguishes new partners, exact years and missing experience", () => {
    expect(experienceLabel({ experience_band: "NEW", experience_years: null })).toBe("Under 1 year");
    expect(experienceLabel({ experience_band: "ONE_TWO", experience_years: null }, "hi-IN")).toBe("1–2 साल");
    expect(experienceLabel({ experience_band: "ELEVEN_PLUS", experience_years: null }, "te-IN")).toBe("11+ ఏళ్లు");
    expect(experienceLabel({ experience_years: 7 })).toBe("7 years");
    expect(experienceLabel({ experience_years: null })).toBe("");
  });

  it("does not manufacture a location from a partial response", () => {
    expect(savedBase({ base_latitude: null, base_longitude: "78", travel_radius_km: 5 })).toBeNull();
  });

  it("preserves confirmed PINs and keeps a legacy base in manual mode", () => {
    const base = { base_latitude: "17.4", base_longitude: "78.4", travel_radius_km: 10 };
    expect(savedBase(base)).toEqual(base);
    const verified = { ...base, base_postal_code: "500032" };
    expect(savedBase(verified)).toEqual(verified);
  });

  it("keeps changes on a version conflict without overwriting unrelated server edits", () => {
    expect(retainChanges({ name: "old", distance: 5 }, { name: "old", distance: 10 },
      { name: "new", distance: 5 })).toEqual({ name: "new", distance: 10 });
  });

  it("supports Sunday alone, with no extra weekdays or duplicate rules", () => {
    expect(suggestedWeek("a").map(p => p.weekday)).toEqual([0, 1, 2, 3, 4, 5]);
    const sunday = toggleDay([], 6, "a", "10:00", "14:00");
    expect(scheduleUpdate(undefined, ["a", "b"], sunday, true).rules.map(r => r.weekday)).toEqual([6, 6]);
    expect(simpleWeek([...sunday, ...sunday])).toBe(false);
    expect(simpleWeek(sunday.map(p => ({ ...p, endsNextDay: true })))).toBe(false);
  });

  it("adds hours for a new area without copying or dropping old exceptions", () => {
    const rule = { id: "r", service_area_id: "a", weekday: 2, starts_at: "18:00:00",
      ends_at: "01:00:00", ends_next_day: true, is_active: true };
    const off = { id: "off", service_area_id: "a", date: "2027-01-01", is_available: false,
      starts_at: null, ends_at: null, ends_next_day: false, reason: "" };
    const payload = scheduleUpdate({ rules: [rule], exceptions: [off] }, ["a", "b"], suggestedWeek("b"), false);
    expect(payload.rules).toHaveLength(7);
    expect(payload.rules[0]).toMatchObject({ ends_next_day: true, weekday: 2, service_area_id: "a" });
    expect(payload.exceptions.map(e => e.service_area_id)).toEqual(["a"]);
  });

  it("does not treat a reachable phone as a current GPS fix", () => {
    expect([null, 0, NaN, 501, 500].map(measuredAccuracy)).toEqual([false, false, false, false, true]);
    const session = { id: "s", service_area_id: "a", started_at: "", last_persisted_heartbeat_at: "",
      server_now: "2026-12-01T09:00:00Z", instant_paused_until: null, instant_block_reason: "location_stale",
      background_reachable: true } satisfies Schemas["PartnerPresence"];
    expect(presenceMessage(session, key => key)).toBe("prefs.location_stale");
    expect(presenceMessage({ ...session, instant_block_reason: null }, key => key)).toBe("prefs.background");
  });
});
