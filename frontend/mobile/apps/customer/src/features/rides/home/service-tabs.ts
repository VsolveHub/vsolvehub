// The Pick up & Drop home's top tabs (docs/rides-v3/DECISIONS.md V1-V3).
import type { HomeAvailability } from "../use-home-availability";

export type ServiceTab = "RIDE" | "PARCEL" | "OUTSTATION" | "RENTAL";

/** The preview's order. */
export const SERVICE_TABS: readonly ServiceTab[] = ["RIDE", "PARCEL", "OUTSTATION", "RENTAL"];

export const SERVICE_TAB_NAMES: Record<ServiceTab, string> = {
  RIDE: "Rides",
  PARCEL: "Parcel",
  OUTSTATION: "Outstation",
  RENTAL: "Rental",
};

const AVAILABLE: Record<ServiceTab, keyof HomeAvailability> = {
  RIDE: "rides",
  PARCEL: "parcel",
  OUTSTATION: "outstation",
  RENTAL: "rental",
};

/**
 * The tabs the server says can be booked at this pickup, in the preview's order. While the place
 * is not known, `useHomeAvailability` answers that everything is (V3), so all four show.
 */
export function serviceTabs(availability: HomeAvailability): ServiceTab[] {
  return SERVICE_TABS.filter((tab) => availability[AVAILABLE[tab]]);
}

/** A route's `?tab=`: the old Rental and Outstation links, and Parcel's, open on their tab. */
export function tabFromParam(param: string | string[] | undefined): ServiceTab {
  const value = Array.isArray(param) ? param[0] : param;
  return SERVICE_TABS.includes(value as ServiceTab) ? (value as ServiceTab) : "RIDE";
}

/** The tab to show: the one asked for while it runs here, else the first that does. */
export function shownTab(wanted: ServiceTab, tabs: readonly ServiceTab[]): ServiceTab | null {
  if (tabs.includes(wanted)) return wanted;
  return tabs[0] ?? null;
}
