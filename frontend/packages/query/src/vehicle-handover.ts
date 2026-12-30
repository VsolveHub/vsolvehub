import type { Schemas } from "@vsolve/api-client";

import { bookingPath } from "./vehicle-booking";
import { partnerBookingPath } from "./partner-vehicle-booking";

/**
 * Handing a vehicle over and driving it (customer C29 and C30, partner P25 to P27), shared by both
 * apps. Everything here is pure. The server keeps the order and gives out the code.
 */

export type CustomerHandover = Schemas["CustomerHandover"];
export type PartnerHandover = Schemas["PartnerHandover"];
export type HandoverLicence = Schemas["HandoverLicence"];
export type ConditionRecord = Schemas["ConditionRecord"];
export type ConditionPhoto = Schemas["ConditionPhoto"];
export type ConditionAngle = Schemas["AngleEnum"];
export type HandoverItem = Schemas["VehicleHandoverItemEnum"];
export type CarriedPaper = Schemas["CarriedPaper"];

export const conditionPath = (id: string): string => `${bookingPath(id)}/condition`;
export const partnerHandoverPath = (id: string): string => `${partnerBookingPath(id)}/handover`;

export const CODE_LENGTH = 4;
export const MAX_CUSTOMER_PHOTOS = 4;
export const SOON_HOURS = 3;

/** The checks open this long before the booked start. The server decides; see `OPENS_BEFORE` there. */
export const HANDOVER_OPENS_HOURS = 1;
export const handoverOpensAt = (startsAt: string): string =>
  new Date(Date.parse(startsAt) - HANDOVER_OPENS_HOURS * 3_600_000).toISOString();

// Readings ------------------------------------------------------------------------------------

/** "24,580 km" */
export const kilometres = (km: number): string => `${km.toLocaleString("en-IN")} km`;

export const FUEL_LEVELS = [100, 75, 50, 25, 0] as const;
export const isElectric = (vehicle: { fuel: string }): boolean => vehicle.fuel === "ELECTRIC";

const FUEL_NAMES: Record<number, string> = {
  100: "Full",
  75: "¾ tank",
  50: "½ tank",
  25: "¼ tank",
  0: "Empty",
};

/** "¾ tank", or "80%" of a battery. */
export const fuelText = (percent: number, vehicle: { fuel: string }): string =>
  (isElectric(vehicle) ? undefined : FUEL_NAMES[percent]) ?? `${percent}%`;

/** A whole number typed by hand, spaces and commas ignored. Null when it is not one. */
export function wholeNumber(text: string, max: number): number | null {
  const digits = text.replace(/[\s,]/g, "");
  if (!/^\d+$/.test(digits)) return null;
  const value = Number(digits);
  return value <= max ? value : null;
}
export const MAX_ODOMETER_KM = 2_000_000;

export const photosBy = (
  record: Pick<ConditionRecord, "photos"> | null,
  side: ConditionPhoto["taken_by"],
): ConditionPhoto[] => record?.photos.filter((photo) => photo.taken_by === side) ?? [];

// The customer's side -------------------------------------------------------------------------

export const ANGLE_NAMES: Record<ConditionAngle, string> = {
  FRONT: "Front",
  REAR: "Rear",
  LEFT: "Left",
  RIGHT: "Right",
  INTERIOR: "Interior",
  DASHBOARD: "Dashboard",
  OTHER: "Your photo",
};

export const ITEM_NAMES: Record<HandoverItem, string> = {
  VEHICLE_PAPERS: "Vehicle papers",
  SPARE_KEY: "Spare key",
  HELMETS: "Helmets",
  PRIMARY_KEY: "Primary key",
};

/** The registration and insurance. The other two are never sent to a customer. */
export const paperName = (kind: CarriedPaper["kind"]): string =>
  kind === "INSURANCE" ? "Insurance" : "Registration certificate";

export const CODE_LATER = "You’ll get it at handover, after you check the vehicle.";
export const CODE_LOCKED = "Confirm the vehicle’s condition to unlock.";
export const CODE_CARE = "Share only when you receive the keys.";

/** What C29 shows. */
export type ConditionView = "early" | "hold" | "waiting" | "check" | "sent" | "confirmed" | "onRent";

export function conditionView(
  handover: Pick<CustomerHandover, "step" | "on_hold">,
  open: boolean,
): ConditionView {
  if (handover.step === "DONE") return "onRent";
  if (handover.on_hold) return "hold";
  if (!open) return "early";
  switch (handover.step) {
    case "WAITING":
      return "check";
    case "DIFFERENT":
      return "sent";
    case "CODE":
      return "confirmed";
    default:
      return "waiting";
  }
}

/** The text of the locked code row on the booking. */
export function lockedCodeText(
  handover: Pick<CustomerHandover, "on_hold" | "step"> | undefined,
  open: boolean,
): string {
  if (!open) return CODE_LATER;
  if (handover?.on_hold) return "Support is checking your licence with the partner.";
  return handover?.step === "DIFFERENT" ? "The partner is updating the record." : CODE_LOCKED;
}

// The clock -----------------------------------------------------------------------------------

export type ClockState = "running" | "soon" | "late";

export interface RentalClock {
  state: ClockState;
  /** "18h 24m", or "2d 03h" when there is more than a day. */
  time: string;
}

const MINUTE = 60_000;
const two = (value: number): string => String(value).padStart(2, "0");

/** `leftMs` is negative once the return time has passed. */
export function rentalClock(leftMs: number): RentalClock {
  const late = leftMs < 0;
  const minutes = Math.floor(Math.abs(leftMs) / MINUTE);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  const time = days > 0 ? `${days}d ${two(hours % 24)}h` : `${two(hours)}h ${two(minutes % 60)}m`;
  return { state: late ? "late" : hours < SOON_HOURS ? "soon" : "running", time };
}

// The partner's side --------------------------------------------------------------------------

export const LICENCE_CHECKS = ["seen", "photoMatches", "details", "person"] as const;
export type LicenceCheck = (typeof LICENCE_CHECKS)[number];

export type HandoverPage = "blocked" | "early" | "mismatch" | "licence" | "condition" | "waiting" | "different" | "code" | "done";

/** The one page the partner's handover shows now. */
export function handoverPage(handover: Pick<PartnerHandover, "step" | "blocked">): HandoverPage {
  if (handover.step === "DONE") return "done";
  if (handover.blocked === "handover_too_early") return "early";
  if (handover.blocked === "licence_mismatch") return "mismatch";
  if (handover.blocked) return "blocked";
  const pages = {
    LICENCE: "licence",
    CONDITION: "condition",
    WAITING: "waiting",
    DIFFERENT: "different",
    CODE: "code",
  } as const;
  return pages[handover.step];
}

const BLOCKED = ["handover_too_late", "handover_not_out", "vehicle_papers_expired", "handover_not_open"];
export const blockedKey = (code: string): string =>
  `vehicles.handover.blocked.${BLOCKED.includes(code) ? code : "handover_not_open"}`;

export const fuelKey = (percent: number): string => `vehicles.handover.fuel.${percent}`;
export const itemKey = (item: HandoverItem): string => `vehicles.handover.item.${item}`;

export interface ConditionForm {
  odometer: string;
  /** Fuel or battery, as text, so an empty battery field can be told from 0. */
  fuel: string;
  marks: string;
  items: readonly HandoverItem[];
}

/** An update starts from what was sent before. A first record starts with everything handed over. */
export const firstForm = (handover: PartnerHandover, vehicle: { fuel: string }): ConditionForm => {
  const { condition } = handover;
  return condition
    ? {
        odometer: String(condition.odometer_km),
        fuel: String(condition.fuel_percent),
        marks: condition.marks,
        items: condition.items,
      }
    : { odometer: "", fuel: isElectric(vehicle) ? "" : "100", marks: "", items: handover.items };
};

export type ConditionField = "odometer" | "fuel" | "photos";

export function conditionProblems(
  form: ConditionForm,
  angles: readonly ConditionAngle[],
  sent: Partial<Record<ConditionAngle, string>>,
): ConditionField[] {
  const problems: ConditionField[] = [];
  if (wholeNumber(form.odometer, MAX_ODOMETER_KM) === null) problems.push("odometer");
  if (wholeNumber(form.fuel, 100) === null) problems.push("fuel");
  if (angles.some((angle) => !sent[angle])) problems.push("photos");
  return problems;
}
