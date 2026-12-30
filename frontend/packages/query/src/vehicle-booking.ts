import type { Schemas } from "@vsolve/api-client";

import type { LicenceRental } from "./driving-licence";
import { rentalQuery } from "./driving-licence";
import {
  SELF_DRIVE_PATH,
  areaName,
  daysLabel,
  indiaNow,
  moment,
  rupees,
  type RentalTimes,
} from "./self-drive";
import { clockLabel, shortDay } from "./day-calendar";

/**
 * Booking a vehicle and following it (customer screens C19 and C22 to C28), shared by the website
 * and the app so both show the same state, in the same words, for the same rental.
 *
 * Everything here is pure. The server decides every state and every amount.
 */

export type VehicleRental = Schemas["CustomerVehicleRental"];
export type RentalTab = "upcoming" | "active" | "past" | "cancelled";

// Addresses -----------------------------------------------------------------------------------

export const HANDOVER_PATH = `${SELF_DRIVE_PATH}/handover`;
export const CHECKOUT_PATH = `${SELF_DRIVE_PATH}/checkout`;
export const BOOKINGS_PATH = `${SELF_DRIVE_PATH}/bookings`;

export const handoverPath = (rental: LicenceRental): string => `${HANDOVER_PATH}?${rentalQuery(rental)}`;
export const checkoutPath = (rental: LicenceRental): string => `${CHECKOUT_PATH}?${rentalQuery(rental)}`;

/** How the provider's window ended. The server has the last word on whether it was paid. */
export type Landed = "paid" | "closed" | null;

export const bookingPath = (id: string, landed: Landed = null): string =>
  `${BOOKINGS_PATH}/${id}${landed ? `?pay=${landed}` : ""}`;

export const landedFrom = (value: string | null | undefined): Landed =>
  value === "paid" || value === "closed" ? value : null;

/** The two ways a delivery request turns into a payment. */
export type DeliveryAnswer = "accept" | "collect";

export const answerPath = (id: string, answer: DeliveryAnswer): string =>
  `${CHECKOUT_PATH}?${new URLSearchParams({ booking: id, answer }).toString()}`;

export function answerFromQuery(query: {
  booking?: string | null;
  answer?: string | null;
}): { booking: string; answer: DeliveryAnswer } | null {
  const { booking, answer } = query;
  return booking && (answer === "accept" || answer === "collect") ? { booking, answer } : null;
}

export const tabFrom = (value: string | null | undefined): RentalTab =>
  RENTAL_TABS.find((tab) => tab.value === value)?.value ?? "upcoming";

// Words ---------------------------------------------------------------------------------------

export const RENTAL_TABS: readonly { value: RentalTab; label: string }[] = [
  { value: "upcoming", label: "Upcoming" },
  { value: "active", label: "Active" },
  { value: "past", label: "Past" },
  { value: "cancelled", label: "Cancelled" },
];

export const NO_RENTALS: Record<RentalTab, string> = {
  upcoming: "No upcoming rentals.",
  active: "No active rentals.",
  past: "No past rentals.",
  cancelled: "No cancelled rentals.",
};

export const CANCEL_REASONS = [
  "Plans changed",
  "Booked by mistake",
  "Found another vehicle",
  "Other",
] as const;

export const TERMS_NEEDED = "Accept the rental terms to continue.";
export const DELIVERY_NEEDS_NOTICE = "Delivery needs at least one day’s notice.";
export const DELIVERY_NOT_OFFERED = "Delivery isn’t offered for this vehicle.";
export const DELIVERY_FREE_NOW = "The partner will send a delivery price first. You pay nothing now.";
export const REFUND_TIME = "Funds return to your original payment method in 5–7 working days.";
export const NOTHING_TAKEN = "No payment has been taken.";

/** "14 Jan, 10:00 AM" */
export function momentOf(iso: string): string {
  const { day, time } = indiaNow(Date.parse(iso));
  return moment(day, time);
}

/** "6:00 PM on 13 Jan" */
function deadline(iso: string): string {
  const { day, time } = indiaNow(Date.parse(iso));
  return `${clockLabel(time)} on ${shortDay(day)}`;
}

/** For a narrow line: a long range breaks after the dash, never inside a date or before "PM". */
export const keepTogether = (range: string): string =>
  range
    .split(" – ")
    .map((side) => side.replaceAll(" ", "\u00a0"))
    .join("\u00a0– ");

/** "14 Jan, 10:00 AM – 16 Jan, 10:00 AM" */
export const periodOf = (rental: Pick<VehicleRental, "starts_at" | "ends_at">): string =>
  `${momentOf(rental.starts_at)} – ${momentOf(rental.ends_at)}`;

export const rentalOfBooking = (
  rental: Pick<VehicleRental, "vehicle" | "starts_at" | "days">,
): LicenceRental => ({ vehicleId: rental.vehicle.id, startsAt: rental.starts_at, days: rental.days });

export const addressLine = (
  address: { line: string; area?: string; city: string; pincode: string } | null,
): string =>
  address
    ? [address.line, address.area, address.city, address.pincode].filter(Boolean).join(", ")
    : "";

export const tripLabel = (trip: string | null | undefined): string =>
  trip === "ONE_WAY" ? "Drop only" : "Drop and collect";

/** Whether a delivery can still be asked for. The server asks for the day before. */
export function deliveryProblem(
  vehicle: { delivery_available: boolean },
  times: Pick<RentalTimes, "day">,
  now = Date.now(),
): string | null {
  if (!vehicle.delivery_available) return DELIVERY_NOT_OFFERED;
  return times.day <= indiaNow(now).day ? DELIVERY_NEEDS_NOTICE : null;
}

/** A booking the customer already has for exactly this rental. */
export const sameRental = (rentals: readonly VehicleRental[], wanted: LicenceRental) =>
  rentals.find(
    (rental) =>
      rental.vehicle.id === wanted.vehicleId &&
      rental.days === wanted.days &&
      Date.parse(rental.starts_at) === Date.parse(wanted.startsAt),
  );

export interface PriceRow {
  label: string;
  paise: number;
}

/** What a price is made of. Every figure is the server's. */
export function priceRows(price: {
  daily_rate_paise: number;
  days: number;
  rent_paise: number;
  platform_fee_paise: number;
  platform_fee_percent?: number;
  deposit_paise: number;
  delivery_paise?: number;
  trip?: string | null;
}): PriceRow[] {
  const rows: PriceRow[] = [
    { label: `${rupees(price.daily_rate_paise)} × ${daysLabel(price.days)}`, paise: price.rent_paise },
  ];
  if (price.platform_fee_paise > 0) {
    const percent = price.platform_fee_percent;
    rows.push({ label: percent ? `Platform fee · ${percent}%` : "Platform fee", paise: price.platform_fee_paise });
  }
  if (price.deposit_paise > 0) rows.push({ label: "Refundable deposit", paise: price.deposit_paise });
  if (price.delivery_paise) rows.push({ label: tripLabel(price.trip), paise: price.delivery_paise });
  return rows;
}

/** The rows of a rental, with its delivery price or, when it is collected instead, without it. */
export const rentalRows = (rental: VehicleRental, collect = false): PriceRow[] =>
  priceRows({
    ...rental,
    delivery_paise: collect ? 0 : rental.delivery_paise,
    trip: rental.delivery?.trip,
  });

// Where a rental stands -----------------------------------------------------------------------

export type RentalStage =
  | "asked"
  | "priced"
  | "askedAgain"
  | "deliveryEnded"
  | "pay"
  | "confirming"
  | "payAgain"
  | "confirmed"
  | "outForDelivery"
  | "onRent"
  | "returned"
  | "ended";

export type RentalIcon = "clock" | "money" | "truck" | "alert" | "check" | "card" | "refund" | "key";
export type RentalTone = "info" | "good" | "warn" | "bad";

export interface RentalView {
  stage: RentalStage;
  icon: RentalIcon;
  tone: RentalTone;
  title: string;
  detail: string;
  /** The short label on the list. */
  tag: string;
}

export function stageOf(rental: VehicleRental, landed: Landed = null): RentalStage {
  if (rental.ended) return "ended";
  switch (rental.status) {
    case "AWAITING_TRANSPORT_QUOTE":
      if (rental.delivery?.status === "QUOTED") return "priced";
      if (rental.delivery?.status === "REQUESTED") {
        return rental.delivery.quote_count > 0 ? "askedAgain" : "asked";
      }
      return "deliveryEnded";
    case "PENDING_PAYMENT":
      return landed === "paid" ? "confirming" : landed === "closed" ? "payAgain" : "pay";
    case "CONFIRMED":
      return rental.delivery?.status === "OUT_FOR_DELIVERY" ? "outForDelivery" : "confirmed";
    case "HANDOVER":
      return "onRent";
    case "RETURNED":
    case "DISPUTED":
      return "returned";
    default:
      return "ended";
  }
}

/** Money on its way back, or already there. Empty when nothing was taken. */
export function refundText(rental: Pick<VehicleRental, "refund">): string {
  if (!rental.refund || rental.refund.amount_paise === 0) return "";
  const amount = rupees(rental.refund.amount_paise);
  return rental.refund.done ? `${amount} was refunded.` : `${amount} is being refunded.`;
}

function endedView(rental: VehicleRental): Omit<RentalView, "stage"> {
  const refund = refundText(rental);
  const look = { icon: "refund" as const, tone: "info" as const, tag: "Cancelled" };
  switch (rental.ended?.by) {
    case "PAYMENT_TIME":
      return {
        icon: "clock",
        tone: "warn",
        tag: "Payment time ended",
        title: "Payment time ended",
        detail: refund || "The vehicle is no longer held for you. You can book it again.",
      };
    case "REQUEST_ENDED":
      return {
        icon: "clock",
        tone: "warn",
        tag: "Request expired",
        title: "Request expired",
        detail: "The collection time has passed. No payment was taken.",
      };
    case "PARTNER":
      return { ...look, title: "Cancelled by partner", detail: refund || NOTHING_TAKEN };
    case "OPERATIONS":
      return { ...look, title: "Cancelled by V Solve Hub", detail: refund || NOTHING_TAKEN };
    default:
      return { ...look, title: "Booking cancelled", detail: refund || NOTHING_TAKEN };
  }
}

function stageView(rental: VehicleRental, stage: RentalStage): Omit<RentalView, "stage"> {
  const { delivery } = rental;
  const replyBy = delivery ? `Reply by ${deadline(delivery.respond_by)}.` : "";
  switch (stage) {
    case "asked":
      return {
        icon: "clock",
        tone: "info",
        tag: "Delivery requested",
        title: "Waiting for the partner’s price",
        detail: replyBy,
      };
    case "askedAgain":
      return {
        icon: "clock",
        tone: "info",
        tag: "Delivery requested",
        title: "Waiting for a new price",
        detail: replyBy,
      };
    case "priced":
      return {
        icon: "money",
        tone: "info",
        tag: "Delivery price received",
        title: "Delivery price received",
        detail: delivery ? `Accept by ${deadline(delivery.respond_by)}.` : "",
      };
    case "deliveryEnded": {
      const expired = delivery?.status === "EXPIRED";
      const title = expired ? "Request expired" : "Delivery declined";
      return {
        icon: "alert",
        tone: "warn",
        tag: title,
        title,
        detail: "You can still collect it yourself.",
      };
    }
    case "pay":
      return { icon: "card", tone: "warn", tag: "Payment pending", title: "Payment pending", detail: "" };
    case "payAgain":
      return {
        icon: "alert",
        tone: "bad",
        tag: "Payment pending",
        title: "Payment didn’t go through",
        detail: "",
      };
    case "confirming":
      return {
        icon: "clock",
        tone: "info",
        tag: "Confirming payment",
        title: "We’re confirming your payment",
        detail: "Please don’t pay again.",
      };
    case "outForDelivery":
      return {
        icon: "truck",
        tone: "info",
        tag: "Out for delivery",
        title: "Out for delivery",
        detail: `${rental.partner_name} is on the way.`,
      };
    case "onRent":
      return {
        icon: "key",
        tone: "good",
        tag: "On rent",
        title: "On rent",
        detail: `Return by ${momentOf(rental.ends_at)}`,
      };
    case "returned":
      return { icon: "check", tone: "good", tag: "Returned", title: "Returned", detail: periodOf(rental) };
    case "ended":
      return endedView(rental);
    case "confirmed":
      return {
        icon: "check",
        tone: "good",
        tag: "Confirmed",
        title: "Booking confirmed",
        detail: `#${rental.reference}`,
      };
  }
}

export function rentalView(rental: VehicleRental, landed: Landed = null): RentalView {
  const stage = stageOf(rental, landed);
  return { stage, ...stageView(rental, stage) };
}

/** "₹400" that was refused, for "You rejected ₹400." */
export function refusedPrice(rental: VehicleRental): string {
  const paise = rental.delivery?.quote_paise;
  return paise
    ? `You rejected ${rupees(paise)}. The partner can send a new price. ${NOTHING_TAKEN}`
    : NOTHING_TAKEN;
}

/** The line under the vehicle on the list, and what the button there says. */
export function listLine(
  rental: VehicleRental,
  now = Date.now(),
): { title: string; detail: string; action: string } {
  const view = rentalView(rental);
  // The time to pay is over: the server is closing it, so it is not offered again.
  if ((view.stage === "pay" || view.stage === "payAgain") && rental.pay_by && Date.parse(rental.pay_by) <= now) {
    return { title: "Checking your payment", detail: "", action: "Booking details" };
  }
  switch (view.stage) {
    case "pay":
    case "payAgain":
    case "confirming":
      return { title: `Pay ${rupees(rental.to_pay_paise)}`, detail: "", action: "Pay now" };
    case "asked":
    case "askedAgain":
      return { title: view.title, detail: view.detail, action: "View request" };
    case "priced":
      return {
        title: `Delivery price · ${rupees(rental.delivery?.quote_paise ?? 0)}`,
        detail: view.detail,
        action: "Review price",
      };
    case "deliveryEnded":
      return { title: view.title, detail: view.detail, action: "View request" };
    case "confirmed":
      return rental.mode === "DELIVERY"
        ? { title: `Delivery on ${momentOf(rental.starts_at)}`, detail: "", action: "Booking details" }
        : { title: `Collect on ${momentOf(rental.starts_at)}`, detail: "", action: "Booking details" };
    case "ended":
      return { title: view.title, detail: view.detail, action: rental.refund ? "Track refund" : "Booking details" };
    case "returned":
      return { title: view.detail, detail: "", action: "View refund" };
    default:
      return { title: view.detail, detail: "", action: "Booking details" };
  }
}

/** What the booking's own page is called, by where it stands. */
export function pageTitle(stage: RentalStage): string {
  switch (stage) {
    case "asked":
    case "priced":
    case "askedAgain":
    case "deliveryEnded":
      return "Delivery request";
    case "pay":
    case "payAgain":
    case "confirming":
      return "Payment status";
    case "confirmed":
    case "outForDelivery":
      return "Booking confirmed";
    default:
      return "Your rental";
  }
}

/** "Your vehicle is held for 4:12." */
export const heldText = (left: string): string => `Your vehicle is held for ${left}.`;

export const cancelLabel = (stage: RentalStage): string =>
  stage === "asked" || stage === "askedAgain" || stage === "priced" || stage === "deliveryEnded"
    ? "Cancel request"
    : "Cancel booking";

export type RefundStep = "done" | "now" | "next";

/** Cancelled → Refund started → Credited. Null when no money goes back. */
export function refundSteps(
  rental: Pick<VehicleRental, "refund">,
): readonly { label: string; step: RefundStep }[] | null {
  if (!rental.refund || rental.refund.amount_paise === 0) return null;
  return [
    { label: "Cancelled", step: "done" },
    { label: "Refund started", step: rental.refund.done ? "done" : "now" },
    { label: "Credited", step: rental.refund.done ? "done" : "next" },
  ];
}

/** Where the vehicle is, as far as this customer may know yet. */
export function placeOf(rental: VehicleRental): { title: string; detail: string } {
  if (rental.mode === "DELIVERY") {
    return { title: "Delivery address", detail: addressLine(rental.delivery_address) };
  }
  return rental.collection
    ? { title: rental.partner_name, detail: addressLine(rental.collection) }
    : { title: "Self-collection", detail: `${areaName(rental)} · Exact address after payment` };
}
