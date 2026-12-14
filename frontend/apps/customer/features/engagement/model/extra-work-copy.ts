import type { AmendmentLineView } from "../adapters";

const ADD_ON_NAMES: Record<string, string> = {
  floor_above_first_per_worker_day: "Work above the first floor",
  carry_distance_over_50m_per_worker_day: "Carrying distance over 50 m",
  no_lift_per_worker_day: "Work without a lift",
  packing_materials_per_worker_day: "Material packing",
};

export function extraWorkLine(line: AmendmentLineView, rates: readonly { code: string; amountLabel: string }[] = []) {
  // Recognize the server's add-on label; preserve free-form descriptions verbatim.
  const match = /^([a-z0-9_-]+):\s*\d+\s+worker-days$/i.exec(line.title);
  if (match === null) return { title: line.title, detail: null, isAddOn: false };
  const code = match[1] ?? "";
  const readable = code.replace(/[_-]+/g, " ").replace(/ per worker day$/i, "");
  const rate = rates.find((item) => item.code === code);
  return {
    title: ADD_ON_NAMES[code] ?? readable.charAt(0).toUpperCase() + readable.slice(1),
    detail: `${line.quantity} ${line.quantity === 1 ? "worker-day" : "worker-days"}${rate === undefined ? "" : ` × ${rate.amountLabel}`}`,
    isAddOn: true,
  };
}
