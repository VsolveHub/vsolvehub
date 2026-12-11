// Ported from frontend/packages/ui/src/readout.tsx `formatDate`.
const DATE_ONLY = new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "2-digit", year: "numeric" });

/** `dd/mm/yyyy`, as the website shows dates. An unreadable value shows as nothing. */
export function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : DATE_ONLY.format(date);
}
