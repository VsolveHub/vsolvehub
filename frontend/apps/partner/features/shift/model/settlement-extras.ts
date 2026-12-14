import type { useT } from "@vsolve/ui";

const LABELS: Record<string, string> = {
  carry_distance_over_50m_per_worker_day: "work.settlement.extraName.carry",
  floor_above_first_per_worker_day: "work.settlement.extraName.floor",
  no_lift_per_worker_day: "work.settlement.extraName.lift",
  packing_materials_per_worker_day: "work.settlement.extraName.packing",
};

/** Display only: preserve the server's amounts and amendment identifiers. */
export function settlementExtraTitle(title: string, t: ReturnType<typeof useT>): string {
  const match = /^([a-z0-9_-]+)(?::.*)?$/i.exec(title);
  if (match === null) return title;
  const code = match[1] ?? "";
  const key = LABELS[code];
  if (key !== undefined) return t(key);
  const readable = title.replace(/[_-]+/g, " ").replace(/ per worker day(?=:|$)/i, "");
  return readable.charAt(0).toUpperCase() + readable.slice(1);
}
