import type { Schemas } from "@vsolve/api-client";

import { partnerBookingPath } from "./partner-vehicle-booking";
import { rupees } from "./self-drive";
import { bookingPath } from "./vehicle-booking";
import { MAX_ODOMETER_KM, wholeNumber, type ConditionAngle } from "./vehicle-handover";
import { paiseFrom } from "./vehicle-listing";

/**
 * Taking a vehicle back (customer C34 to C39, partner P31 to P35), shared by both apps.
 * Everything here is pure. The server works out every amount and moves the deposit.
 */

export type VehicleReturn = Schemas["VehicleReturn"];
export type RentalCharge = Schemas["RentalCharge"];
export type ChargeKind = Schemas["RentalChargeKindEnum"];
export type ClaimKind = Schemas["VehicleChargeClaimKindEnum"];
export type DisputeReason = Schemas["VehicleDisputeReasonEnum"];
export type OpsVehicleCharge = Schemas["OpsVehicleCharge"];

export const returnPath = (id: string): string => `${bookingPath(id)}/return`;
export const partnerReturnPath = (id: string): string => `${partnerBookingPath(id)}/return`;

export const MAX_EVIDENCE_PHOTOS = 4;

export const CHARGE_NAMES: Record<ChargeKind, string> = {
  EXTRA_KM: "Extra distance",
  FUEL: "Fuel short",
  DAMAGE: "Damage",
  CLEANING: "Cleaning",
  MISSING_ITEM: "Missing item",
  LATE_FEE: "Late return",
};
export const chargeKey = (kind: ChargeKind): string => `vehicles.return.charge.${kind}`;

export const DISPUTE_REASONS: readonly DisputeReason[] = ["ALREADY_PRESENT", "TOO_HIGH", "INCORRECT"];
export const REASON_NAMES: Record<string, string> = {
  ALREADY_PRESENT: "Already present",
  TOO_HIGH: "Amount too high",
  INCORRECT: "Incorrect charge",
  NO_REPLY: "No reply in time",
};
export const reasonKey = (reason: string): string => `vehicles.return.reason.${reason}`;

/** What Operations approved, or what was asked while it is open. */
export const chargeAmount = (charge: Pick<RentalCharge, "amount_paise" | "approved_paise">): number =>
  charge.approved_paise ?? charge.amount_paise;

/** How a charge stands, for the customer. */
export function chargeStanding(charge: Pick<RentalCharge, "status" | "approved_paise" | "amount_paise">): string {
  switch (charge.status) {
    case "WAITING":
      return "Waiting for your reply";
    case "ACCEPTED":
      return "Accepted";
    case "DISPUTED":
      return "Under review";
    case "DECIDED":
      if (charge.approved_paise === 0) return "Dismissed";
      return charge.approved_paise === charge.amount_paise ? "Approved" : "Reduced";
  }
}

export const waitingCharges = (data: Pick<VehicleReturn, "charges">): RentalCharge[] =>
  data.charges.filter((charge) => charge.status === "WAITING");

export interface MoneyRow {
  label: string;
  paise: number;
}

/** The deposit against the charges: what comes back, or what is still owed. */
export function depositRows(data: VehicleReturn): { rows: MoneyRow[]; total: MoneyRow } {
  const charged = data.charges.reduce((sum, charge) => sum + chargeAmount(charge), 0);
  const over = charged - data.deposit_paise;
  return {
    rows: [
      { label: "Refundable deposit", paise: data.deposit_paise },
      ...data.charges.map((charge) => ({
        label: CHARGE_NAMES[charge.kind],
        paise: -chargeAmount(charge),
      })),
    ],
    total: over > 0 ? { label: "Balance to pay", paise: over } : { label: "Refund", paise: -over },
  };
}

/** "−₹1,200" for money taken away. */
export const signedRupees = (paise: number): string =>
  paise < 0 ? `−${rupees(-paise)}` : rupees(paise);

export function refundStateText(data: Pick<VehicleReturn, "refund_state" | "refund_paise">): string {
  if (data.refund_paise === 0) return "Nothing to refund";
  switch (data.refund_state) {
    case "CREDITED":
      return "Refund credited";
    case "FAILED":
      return "Refund failed";
    default:
      return "Deposit refund";
  }
}

// The customer's checklist --------------------------------------------------------------------

export function returnChecklist(items: readonly string[]): string[] {
  return [
    "Take your belongings",
    "Check the fuel level",
    ...(items.includes("VEHICLE_PAPERS") ? ["Return the vehicle papers"] : []),
    "Hand over the keys",
    ...(items.includes("HELMETS") ? ["Return the helmets"] : []),
  ];
}

// The partner's inspection --------------------------------------------------------------------

export interface InspectionForm {
  odometer: string;
  fuel: string;
}

export type InspectionField = "odometer" | "low" | "fuel" | "photos";

export function inspectionProblems(
  form: InspectionForm,
  data: Pick<VehicleReturn, "angles" | "before">,
  sent: Partial<Record<ConditionAngle, string>>,
): InspectionField[] {
  const problems: InspectionField[] = [];
  const km = wholeNumber(form.odometer, MAX_ODOMETER_KM);
  if (km === null) problems.push("odometer");
  else if (data.before && km < data.before.odometer_km) problems.push("low");
  if (wholeNumber(form.fuel, 100) === null) problems.push("fuel");
  if ((data.angles as ConditionAngle[]).some((angle) => !sent[angle])) problems.push("photos");
  return problems;
}

// The partner's claims ------------------------------------------------------------------------

/** Fuel is offered only when the record shows less of it. */
export function claimKinds(data: Pick<VehicleReturn, "before" | "after">): ClaimKind[] {
  const short = !!data.before && !!data.after && data.after.fuel_percent < data.before.fuel_percent;
  return [...(short ? (["FUEL"] as const) : []), "DAMAGE", "CLEANING", "MISSING_ITEM"];
}

export interface ClaimForm {
  /** Rupees, as typed. */
  amount: string;
  note: string;
}
export type Claims = Partial<Record<ClaimKind, ClaimForm>>;

export const claimPaise = (claim: ClaimForm): number | null => {
  const paise = paiseFrom(claim.amount);
  return paise !== null && paise > 0 ? paise : null;
};

/** What would be asked in all, the distance included. Wrong amounts count as nothing. */
export const claimedPaise = (
  claims: Claims,
  data: Pick<VehicleReturn, "extra_km" | "extra_km_paise">,
): number =>
  Object.values(claims).reduce((sum, claim) => sum + (claimPaise(claim) ?? 0), 0) +
  data.extra_km * data.extra_km_paise;
