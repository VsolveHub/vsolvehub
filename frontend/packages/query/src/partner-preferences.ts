import type { Schemas } from "@vsolve/api-client";

export type WorkBase = Schemas["WorkBaseRequest"];
export type WorkPoint = Omit<WorkBase, "travel_radius_km">;
export const distances = [5, 10, 15, 20] as const;
export const bands = ["NEW", "ONE_TWO", "THREE_FIVE", "SIX_TEN", "ELEVEN_PLUS"] as const;
export type Band = Schemas["ExperienceBandEnum"];

const labels = {
  en: ["Under 1 year", "1–2 years", "3–5 years", "6–10 years", "11+ years"],
  te: ["ఏడాది లోపు", "1–2 ఏళ్లు", "3–5 ఏళ్లు", "6–10 ఏళ్లు", "11+ ఏళ్లు"],
  hi: ["1 साल से कम", "1–2 साल", "3–5 साल", "6–10 साल", "11+ साल"],
};

export function experienceLabel(
  { experience_band, experience_years: years }: { experience_band?: string; experience_years: number | null },
  locale: "en-IN" | "te-IN" | "hi-IN" = "en-IN",
): string {
  const index = bands.findIndex(band => band === experience_band);
  if (index >= 0) return labels[locale === "te-IN" ? "te" : locale === "hi-IN" ? "hi" : "en"][index]!;
  if (!years || years <= 0) return "";
  if (locale === "te-IN") return years + (years === 1 ? " ఏడాది" : " ఏళ్లు");
  if (locale === "hi-IN") return years + " साल";
  return years + (years === 1 ? " year" : " years");
}

export function bandForYears(years: number): Band | "" {
  if (years <= 0) return "";
  return years <= 2 ? "ONE_TWO" : years <= 5 ? "THREE_FIVE" : years <= 10 ? "SIX_TEN" : "ELEVEN_PLUS";
}

export function savedBase(source: Pick<Schemas["PartnerApplication"], "base_latitude" | "base_longitude" | "travel_radius_km"> & { base_postal_code?: string }): WorkBase | null {
  const { base_latitude, base_longitude } = source;
  const travel_radius_km = distances.find(km => km === source.travel_radius_km);
  return base_latitude && base_longitude && travel_radius_km
    ? { base_latitude, base_longitude, travel_radius_km, ...(source.base_postal_code && { base_postal_code: source.base_postal_code }) }
    : null;
}

const dayKeys = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];

export function scheduleSummary(schedule: Schemas["PartnerSchedule"] | null | undefined, ids: readonly string[],
  names: readonly string[], t: (key: string) => string) {
  const groups = new Map<string, string[]>();
  ids.forEach((id, index) => {
    const ranges = new Map<string, string[]>();
    const rules = (schedule?.rules ?? []).filter(rule => rule.is_active && rule.service_area_id === id)
      .sort((a, b) => a.weekday - b.weekday || a.starts_at.localeCompare(b.starts_at));
    for (const rule of rules) {
      const range = rule.starts_at.slice(0, 5) + "–" + rule.ends_at.slice(0, 5) + (rule.ends_next_day ? " (+1)" : "");
      const days = ranges.get(range) ?? [];
      days.push(t("apply.schedule.weekday." + dayKeys[rule.weekday]));
      ranges.set(range, days);
    }
    const text = [...ranges].map(([time, days]) => days.join(", ") + " · " + time).join(" / ");
    if (text) groups.set(text, [...(groups.get(text) ?? []), names[index] ?? ""]);
  });
  return [...groups].map(([text, areas]) => (areas.length === ids.length ? "" : areas.join(", ") + " · ") + text).join(" / ");
}

export function measuredAccuracy(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 && value <= 500;
}

export function presenceMessage(session: Schemas["PartnerPresence"] | undefined,
  t: (key: string, params?: Record<string, string | number>) => string) {
  if (!session) return "";
  const reason = session.instant_block_reason;
  const until = session.instant_paused_until;
  const messages: string[] = [];
  if (reason) messages.push(t(["location_stale", "instant_paused", "on_leave", "OFFLINE_FOR_SAME_DAY"].includes(reason)
    ? "prefs." + reason : "prefs.blocked"));
  if (until && Date.parse(until) > Date.parse(session.server_now)) {
    const time = new Date(until).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
    messages.push(t("prefs.until", { time }));
  }
  if (!reason && typeof session.background_reachable === "boolean") {
    messages.push(t(session.background_reachable ? "prefs.background" : "prefs.foreground"));
  }
  return messages.join(" ");
}

/** Rebase only the fields edited on this device when a version conflict reloads the draft. */
export function retainChanges<T extends object>(previous: T, draft: T, fresh: T): T {
  const result = { ...fresh };
  for (const key of Object.keys(draft) as (keyof T)[]) {
    if (JSON.stringify(previous[key]) !== JSON.stringify(draft[key])) result[key] = draft[key];
  }
  return result;
}
