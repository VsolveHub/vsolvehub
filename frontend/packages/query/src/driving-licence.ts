import type { Schemas } from "@vsolve/api-client";

import type { IsoDay } from "./day-calendar";
import { SELF_DRIVE_PATH, indiaNow, startsAt, type RentalTimes } from "./self-drive";

/** The driving licence a self-drive rental needs (C20, C21): rules and words for both customer apps. */

export type LicenceStatus = Schemas["LicenceStatus"];
export type LicenceClass = Schemas["DrivingLicenceClassEnum"];
export type LicenceSide = Schemas["LicencePhotoUploadRequest"]["side"];

/** The rental a licence is wanted for. */
export interface LicenceRental {
  vehicleId: string;
  startsAt: string;
  days: number;
}

export const LICENCE_PATH = `${SELF_DRIVE_PATH}/licence`;
export const LICENCE_STATUS_PATH = `${LICENCE_PATH}/status`;

export const rentalQuery = (rental: LicenceRental): string =>
  new URLSearchParams({
    vehicle: rental.vehicleId,
    from: rental.startsAt,
    days: String(rental.days),
  }).toString();

export const rentalFor = (vehicleId: string, times: RentalTimes): LicenceRental => ({
  vehicleId,
  startsAt: startsAt(times),
  days: times.days,
});

export const licencePath = (rental: LicenceRental): string => `${LICENCE_PATH}?${rentalQuery(rental)}`;

/** To replace a licence that is already added, for example to correct a date. */
export const changeLicencePath = (rental: LicenceRental): string => `${licencePath(rental)}&change=1`;

/** Without a rental: the one the customer last added a licence for. */
export const licenceStatusPath = (rental?: LicenceRental): string =>
  rental ? `${LICENCE_STATUS_PATH}?${rentalQuery(rental)}` : LICENCE_STATUS_PATH;

/** The rental in a page's address, or null when it is missing or broken. */
export function rentalFromQuery(query: {
  vehicle?: string | null;
  from?: string | null;
  days?: string | null;
}): LicenceRental | null {
  const days = Number(query.days);
  if (!query.vehicle || !query.from || !Number.isInteger(days) || days < 1) return null;
  if (Number.isNaN(Date.parse(query.from))) return null;
  return { vehicleId: query.vehicle, startsAt: query.from, days };
}

/** The rental the server answered for, to go back to it. Null once its vehicle is gone. */
export function rentalOf(status: LicenceStatus): LicenceRental | null {
  if (!status.vehicle || !status.starts_at || !status.days) return null;
  return { vehicleId: status.vehicle.id, startsAt: status.starts_at, days: status.days };
}

export const timesOf = (rental: LicenceRental): RentalTimes => ({
  ...indiaNow(Date.parse(rental.startsAt)),
  days: rental.days,
});

export const LICENCE_KIND: Record<LicenceClass, string> = {
  LMV: "Car licence · LMV",
  MCWG: "Geared two-wheeler licence",
  MCWOG: "Gearless two-wheeler licence",
};

export const LICENCE_SIDES: readonly { value: LicenceSide; label: string; hint: string }[] = [
  { value: "FRONT", label: "Front", hint: "Full card" },
  { value: "BACK", label: "Back", hint: "All corners" },
];

export const LICENCE_PHOTO_TYPES: readonly string[] = ["image/jpeg", "image/png"];
export const LICENCE_PHOTO_BYTES = 10 * 1024 * 1024;

export const LICENCE_PRIVACY =
  "Once you pay, the partner sees the front of your licence, its dates and your date of birth, to compare them with the original.";
export const LICENCE_HOLDER = "Only the licence holder may drive.";
export const BRING_LICENCE = "Bring your original driving licence. You can’t take the vehicle without it.";

/** What is wrong with a chosen photo before it is sent, or null. */
export function photoProblem(file: { type: string; size: number }): string | null {
  if (!LICENCE_PHOTO_TYPES.includes(file.type)) return "Choose a JPEG or PNG photo.";
  return file.size > LICENCE_PHOTO_BYTES ? "The photo must be 10 MB or smaller." : null;
}

/** As typed. Dates are null until they are real ones. */
export interface LicenceDetails {
  number: string;
  expiresOn: IsoDay | null;
  dateOfBirth: IsoDay | null;
}

export type LicenceField = LicenceSide | keyof LicenceDetails;

/** What is still missing. Whether the licence covers the rental is the server's answer. */
export function missingDetails(
  photos: Partial<Record<LicenceSide, string>>,
  details: LicenceDetails,
): Partial<Record<LicenceField, string>> {
  const missing: Partial<Record<LicenceField, string>> = {};
  if (!photos.FRONT) missing.FRONT = "Add the front photo.";
  if (!photos.BACK) missing.BACK = "Add the back photo.";
  if (!details.number.trim()) missing.number = "Enter your licence number.";
  if (!details.expiresOn) missing.expiresOn = "Enter the expiry date.";
  if (!details.dateOfBirth) missing.dateOfBirth = "Enter your date of birth.";
  return missing;
}

export interface LicenceResult {
  tone: "good" | "bad";
  title: string;
  detail: string;
  action: string;
}

/** C21 for each state. */
export function licenceResult(status: LicenceStatus): LicenceResult {
  if (status.state === "ADDED") {
    return {
      tone: "good",
      title: "Licence added",
      detail: "You can use this licence for future rentals.",
      action: "Continue booking",
    };
  }
  return {
    tone: "bad",
    title: status.state === "MISSING" ? "Add your driving licence" : "Please add another licence",
    detail: status.message,
    action: "Add licence",
  };
}
