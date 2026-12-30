import type { Schemas } from "@vsolve/api-client";

import { partnerBookingPath } from "./partner-vehicle-booking";
import { bookingPath } from "./vehicle-booking";
import { paiseFrom } from "./vehicle-listing";

/**
 * After a rental (customer C40 to C42, partner P11 and P36 to P39), shared by both apps.
 * Everything here is pure. The server works out every amount and every count.
 */

export type RentalFine = Schemas["RentalFine"];
export type FineKind = Schemas["VehicleFineKindEnum"];
export type FineReason = "TOO_HIGH" | "INCORRECT";
export type MyAfter = Schemas["MyAfter"];
export type PartnerAfter = Schemas["PartnerAfter"];
export type RentalReceipt = Schemas["RentalReceipt"];
export type PublicReview = Schemas["PublicReview"];
export type Score = Schemas["Score"];
export type PartnerReviews = Schemas["PartnerReviews"];
export type VehicleDashboard = Schemas["VehicleDashboard"];
export type DashboardItem = Schemas["VehicleDashboardItem"];
export type OpsVehicleFine = Schemas["OpsVehicleFine"];
export type OpsReview = Schemas["OpsReview"];

export const finesPath = (id: string): string => `${bookingPath(id)}/fines`;
export const ratePath = (id: string): string => `${bookingPath(id)}/rate`;
export const receiptPath = (id: string): string => `${bookingPath(id)}/receipt`;
export const partnerFinePath = (id: string): string => `${partnerBookingPath(id)}/fine`;
export const PARTNER_REVIEWS_PATH = "/rentals/vehicles/reviews";

export const FINE_KINDS: readonly FineKind[] = ["TRAFFIC", "TOLL"];
export const FINE_NAMES: Record<FineKind, string> = { TRAFFIC: "Traffic fine", TOLL: "FASTag toll" };
export const fineKey = (kind: FineKind): string => `vehicles.after.fine.${kind}`;

export const FINE_REASONS: readonly FineReason[] = ["TOO_HIGH", "INCORRECT"];

export function fineStanding(fine: Pick<RentalFine, "status">): string {
  return {
    WAITING: "Waiting for your reply",
    DISPUTED: "Under review",
    APPROVED: "Approved, to be paid",
    DISMISSED: "Dismissed",
    PAID: "Paid",
  }[fine.status];
}
export const fineStatusKey = (status: RentalFine["status"]): string => `vehicles.after.status.${status}`;

export const REVIEW_TAGS = ["CLEAN", "EASY_PICKUP", "HELPFUL", "ON_TIME"] as const;
export type ReviewTag = (typeof REVIEW_TAGS)[number];
export const TAG_NAMES: Record<ReviewTag, string> = {
  CLEAN: "Clean",
  EASY_PICKUP: "Easy pickup",
  HELPFUL: "Helpful",
  ON_TIME: "On time",
};

/** "4.8 · 86 reviews"; empty until somebody has rated it. */
export function ratingLine(average: number | null | undefined, count: number): string {
  if (!average || count <= 0) return "";
  return `${average.toFixed(1)} · ${count} ${count === 1 ? "review" : "reviews"}`;
}

export interface FineForm {
  kind: FineKind;
  /** "2027-01-15" and "14:20", local time. */
  date: string;
  time: string;
  place: string;
  amount: string;
}

export const emptyFine = (): FineForm => ({ kind: "TRAFFIC", date: "", time: "", place: "", amount: "" });

/** A time typed with number keys only, 24-hour: "1420" is "14:20" and "920" is "09:20". */
export function typedTime(text: string): string {
  let digits = text.replace(/\D/g, "");
  if (Number(digits[0]) > 2) digits = `0${digits}`;
  digits = digits.slice(0, 4);
  return digits.length > 2 ? `${digits.slice(0, 2)}:${digits.slice(2)}` : digits;
}

/** The moment typed, or null when it is not a date and time. */
export function fineMoment(form: Pick<FineForm, "date" | "time">): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.date) || !/^\d{1,2}:\d{2}$/.test(form.time)) return null;
  const moment = new Date(`${form.date}T${form.time.padStart(5, "0")}:00`);
  return Number.isNaN(moment.getTime()) ? null : moment;
}

export type FineProblem = "date" | "outside" | "place" | "amount" | "photo";

/** What still stops the fine being sent. The server checks the same things again. */
export function fineProblems(
  form: FineForm,
  rental: { handed_over_at: string | null; returned_at: string | null },
  photos: number,
): FineProblem[] {
  const problems: FineProblem[] = [];
  const moment = fineMoment(form);
  if (!moment) problems.push("date");
  else if (
    !rental.handed_over_at ||
    !rental.returned_at ||
    moment < new Date(rental.handed_over_at) ||
    moment > new Date(rental.returned_at)
  ) {
    problems.push("outside");
  }
  if (!form.place.trim()) problems.push("place");
  if (!paiseFrom(form.amount)) problems.push("amount");
  if (photos < 1) problems.push("photo");
  return problems;
}

/** Where a "needs attention" row leads. */
export function attentionPath(item: DashboardItem): string {
  if (item.kind === "PAPERS") return `/rentals/vehicles/${item.vehicle_id}`;
  const booking = partnerBookingPath(item.booking_id ?? "");
  return item.kind === "LATE" ? `${booking}/late` : booking;
}

const twoDigits = (value: number): string => String(value).padStart(2, "0");

/** The local days the customer had the vehicle, oldest first: what a fine can be dated. */
export function fineDays(rental: { handed_over_at: string | null; returned_at: string | null }): string[] {
  if (!rental.handed_over_at || !rental.returned_at) return [];
  const day = new Date(rental.handed_over_at);
  day.setHours(12, 0, 0, 0);
  const last = new Date(rental.returned_at);
  last.setHours(12, 0, 0, 0);
  const days: string[] = [];
  while (day <= last) {
    days.push(`${day.getFullYear()}-${twoDigits(day.getMonth() + 1)}-${twoDigits(day.getDate())}`);
    day.setDate(day.getDate() + 1);
  }
  return days;
}
