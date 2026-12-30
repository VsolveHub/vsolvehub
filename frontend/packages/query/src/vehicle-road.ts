import type { Schemas } from "@vsolve/api-client";

import { partnerBookingPath } from "./partner-vehicle-booking";
import { bookingPath, momentOf } from "./vehicle-booking";

/**
 * While the vehicle is out (customer C31 to C33, partner P28 to P30): more days, running late and
 * calls for help, shared by both apps. Everything here is pure; the server works out the money.
 */

export type VehicleRoad = Schemas["VehicleRoad"];
export type RentalExtension = Schemas["RentalExtension"];
export type ExtensionQuote = Schemas["ExtensionQuote"];
export type RoadCase = Schemas["RoadCase"];
export type CaseKind = RoadCase["kind"];
export type ReportKind = Schemas["VehicleReportKindEnum"];
export type OpsRoadCase = Schemas["OpsRoadCase"];
export type CaseResolution = Schemas["VehicleCaseResolutionEnum"];

export const extendPath = (id: string): string => `${bookingPath(id)}/extend`;
export const latePath = (id: string): string => `${bookingPath(id)}/late`;
export const helpPath = (id: string): string => `${bookingPath(id)}/help`;
export const partnerLatePath = (id: string): string => `${partnerBookingPath(id)}/late`;
export const partnerHelpPath = (id: string): string => `${partnerBookingPath(id)}/help`;

export const EMERGENCY_NUMBER = "112";
export const MAX_EXTRA_DAYS = 29;

export const REPORT_KINDS: readonly ReportKind[] = ["BREAKDOWN", "ACCIDENT", "TYRE_BATTERY", "LOST_KEY"];

export const CASE_NAMES: Record<CaseKind, string> = {
  ACCIDENT: "Accident",
  BREAKDOWN: "Breakdown",
  TYRE_BATTERY: "Flat tyre or battery",
  LOST_KEY: "Lost key",
  NOT_RETURNED: "Not returned",
};
export const caseKey = (kind: CaseKind): string => `vehicles.road.case.${kind}`;

export const RESOLUTION_NAMES: Record<CaseResolution, string> = {
  REPAIRED: "Repaired on the spot",
  TOWED: "Towed to a garage",
  REPLACED: "Replacement vehicle given",
  RETURNED: "Vehicle returned",
  FALSE_ALARM: "False alarm",
};

export const openCases = (road: Pick<VehicleRoad, "cases">): RoadCase[] =>
  road.cases.filter((one) => one.status !== "RESOLVED");

/** "2 hours 5 minutes", for how late a vehicle is. */
export function lateText(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const part = (value: number, word: string) => (value ? `${value} ${word}${value === 1 ? "" : "s"}` : "");
  return [part(hours, "hour"), part(rest, "minute")].filter(Boolean).join(" ") || "0 minutes";
}

/** How the customer's latest extension stands. Null once there is nothing to say. */
export function extensionLine(extension: RentalExtension | null): string | null {
  switch (extension?.status) {
    case "REQUESTED":
      return "Waiting for partner approval. We’ll notify you.";
    case "APPROVED":
      return `Approved. Pay by ${momentOf(extension.expires_at)} to confirm the new return time.`;
    case "DECLINED":
      return "The partner declined this extension.";
    case "EXPIRED":
      return "Your last request closed. The return time is unchanged.";
    case "PAID":
      return `Extended. Return by ${momentOf(extension.ends_at)}.`;
    default:
      return null;
  }
}

/** A request that is still being answered or paid for. */
export const isOpenExtension = (extension: RentalExtension | null): boolean =>
  extension?.status === "REQUESTED" || extension?.status === "APPROVED";
