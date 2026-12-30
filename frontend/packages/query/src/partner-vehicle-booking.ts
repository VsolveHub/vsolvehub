import type { Schemas } from "@vsolve/api-client";

import { clockLabel, shortDay } from "./day-calendar";
import { indiaNow, rupees } from "./self-drive";
import { VEHICLES_PATH, paiseFrom, type Tone, type Translate } from "./vehicle-listing";

/**
 * The bookings of a partner's vehicles (partner screens P21 to P24), shared by the website and the
 * app so both show the same state, in the same words, for the same booking.
 *
 * Everything here is pure. The server decides every state and every amount. Words are message keys
 * from `partner-vehicle-booking-copy`.
 */

export type PartnerRental = Schemas["PartnerVehicleRental"];
export type PartnerRentalTab = "requests" | "upcoming" | "active" | "returned" | "cancelled";
export type DeliveryTrip = Schemas["RentalTransportTripEnum"];

// Addresses -----------------------------------------------------------------------------------

export const PARTNER_BOOKINGS_PATH = `${VEHICLES_PATH}/bookings`;
export const partnerBookingPath = (id: string): string => `${PARTNER_BOOKINGS_PATH}/${id}`;

export const PARTNER_TABS: readonly PartnerRentalTab[] = [
  "requests",
  "upcoming",
  "active",
  "returned",
  "cancelled",
];
export const partnerTabFrom = (value: string | null | undefined): PartnerRentalTab =>
  PARTNER_TABS.find((tab) => tab === value) ?? "requests";

// Times ---------------------------------------------------------------------------------------

/** "14 Jan, 10:00 AM", in India. */
export function partnerMoment(iso: string, locale?: string): string {
  const { day, time } = indiaNow(Date.parse(iso));
  return `${shortDay(day, locale)}, ${clockLabel(time)}`;
}

export const partnerPeriod = (
  rental: Pick<PartnerRental, "starts_at" | "ends_at">,
  locale?: string,
): string => `${partnerMoment(rental.starts_at, locale)} – ${partnerMoment(rental.ends_at, locale)}`;

// Where a booking stands ----------------------------------------------------------------------

export type PartnerStage =
  | "price"
  | "priceAgain"
  | "sent"
  | "limit"
  | "declined"
  | "expired"
  | "paying"
  | "confirmed"
  | "paid"
  | "out"
  | "onRent"
  | "returned"
  | "ended";

export function partnerStage(rental: PartnerRental): PartnerStage {
  if (rental.ended) return "ended";
  const { delivery } = rental;
  switch (rental.status) {
    case "AWAITING_TRANSPORT_QUOTE":
      if (!delivery) return "expired";
      if (delivery.status === "REQUESTED") return delivery.quote_count > 0 ? "priceAgain" : "price";
      if (delivery.status === "QUOTED") return "sent";
      if (delivery.status === "EXPIRED") return "expired";
      return delivery.quote_count >= delivery.max_quotes ? "limit" : "declined";
    case "PENDING_PAYMENT":
      return "paying";
    case "CONFIRMED":
      if (rental.mode !== "DELIVERY") return "confirmed";
      return delivery?.status === "OUT_FOR_DELIVERY" ? "out" : "paid";
    case "HANDOVER":
      return "onRent";
    case "RETURNED":
    case "DISPUTED":
      return "returned";
    default:
      return "ended";
  }
}

const TONES: Record<PartnerStage, Tone> = {
  price: "warning",
  priceAgain: "warning",
  sent: "info",
  limit: "warning",
  declined: "warning",
  expired: "warning",
  paying: "info",
  confirmed: "success",
  paid: "success",
  out: "success",
  onRent: "success",
  returned: "info",
  ended: "danger",
};

export const stageTone = (stage: PartnerStage): Tone => TONES[stage];
export const stageLabelKey = (stage: PartnerStage): string => `vehicles.booking.stage.${stage}`;

/** The button of a booking's card. */
export const stageActionKey = (stage: PartnerStage): string =>
  stage === "price" || stage === "priceAgain"
    ? `vehicles.booking.action.${stage}`
    : stage === "paid"
      ? "vehicles.booking.startDelivery"
      : "vehicles.booking.view";

/** A request nobody has paid for yet. It has the "Delivery request" page. */
export const isRequest = (stage: PartnerStage): boolean =>
  ["price", "priceAgain", "sent", "limit", "declined", "expired", "paying"].includes(stage);

export const canPrice = (stage: PartnerStage): boolean => stage === "price" || stage === "priceAgain";

/** Declining is the way out of an unpriced request, and a closed one has nothing left to cancel. */
export const canPartnerCancel = (rental: PartnerRental, stage: PartnerStage): boolean =>
  rental.can_cancel && ["sent", "paying", "confirmed", "paid", "out"].includes(stage);

export interface StageNote {
  tone: Tone;
  text: string;
}

/** What has just happened, and what comes next. */
export function stageNotes(
  rental: PartnerRental,
  stage: PartnerStage,
  t: Translate,
  locale?: string,
): StageNote[] {
  const name = rental.customer_name;
  const { delivery } = rental;
  const reply = (): StageNote => ({
    tone: "warning",
    text: t("vehicles.booking.replyBy", {
      number: (delivery?.quote_count ?? 0) + 1,
      total: delivery?.max_quotes ?? 0,
      when: delivery ? partnerMoment(delivery.respond_by, locale) : "",
    }),
  });
  switch (stage) {
    case "price":
      return [reply()];
    case "priceAgain": {
      const count = (delivery?.max_quotes ?? 0) - (delivery?.quote_count ?? 0);
      return [{ tone: "warning", text: t("vehicles.booking.rejected", { name, count }) }, reply()];
    }
    case "limit":
      return [
        { tone: "warning", text: t("vehicles.booking.limit", { name, total: delivery?.max_quotes ?? 0 }) },
      ];
    case "ended":
      return [{ tone: "warning", text: endedText(rental, t) }, ...refundNote(rental, t)];
    case "confirmed":
    case "onRent":
    case "returned":
      return [];
    default:
      return [{ tone: TONES[stage], text: t(`vehicles.booking.note.${stage}`, { name }) }];
  }
}

function endedText(rental: PartnerRental, t: Translate): string {
  const by = rental.ended?.by ?? "REQUEST_ENDED";
  const text = t(`vehicles.booking.ended.${by}`, { name: rental.customer_name });
  const reason = rental.ended?.reason;
  return reason ? `${text} ${t("vehicles.booking.reason", { reason: reasonLabel(reason, t) })}` : text;
}

function refundNote(rental: PartnerRental, t: Translate): StageNote[] {
  if (!rental.refund || rental.refund.amount_paise === 0) return [];
  return [
    {
      tone: "info",
      text: t(rental.refund.done ? "vehicles.booking.refundDone" : "vehicles.booking.refundStarted", {
        name: rental.customer_name,
        amount: rupees(rental.refund.amount_paise),
      }),
    },
  ];
}

/** How far the rental has come: 1 after the payment, 2 after the handover, 3 after the return. */
export const activityDone = (stage: PartnerStage): number =>
  stage === "returned" ? 3 : stage === "onRent" ? 2 : 1;

export const ACTIVITY = ["paid", "handover", "return", "settlement"] as const;

/** The number for this trip: who receives a delivery, or who comes to collect. */
export const callNumber = (rental: PartnerRental): string =>
  (rental.mode === "DELIVERY" && rental.delivery_address?.contact_phone) || rental.customer_phone;

export const partnerPlace = (rental: PartnerRental): string => {
  const place = rental.mode === "DELIVERY" ? rental.delivery_address : rental.collection;
  return place ? [place.line, place.area, place.city, place.pincode].filter(Boolean).join(", ") : "";
};

export const tripKey = (trip: string | null | undefined): string =>
  `vehicles.booking.trip.${trip === "ONE_WAY" ? "ONE_WAY" : "ROUND_TRIP"}`;
export const TRIPS: readonly DeliveryTrip[] = ["ONE_WAY", "ROUND_TRIP"];

/** In paise, or null when it is not a price. */
export function deliveryPrice(text: string): number | null {
  const paise = paiseFrom(text);
  return paise && paise > 0 ? paise : null;
}

// Cancelling ----------------------------------------------------------------------------------

/** What is sent. The customer reads it, so it is the same English in every language. */
export const PARTNER_CANCEL_REASONS = [
  "Vehicle unavailable",
  "Maintenance needed",
  "Incorrect availability",
  "Other",
] as const;

const REASON_KEYS: Record<string, string> = {
  "Vehicle unavailable": "vehicles.booking.reason.unavailable",
  "Maintenance needed": "vehicles.booking.reason.maintenance",
  "Incorrect availability": "vehicles.booking.reason.availability",
  Other: "vehicles.booking.reason.other",
};

export function reasonLabel(reason: string, t: Translate): string {
  const key = REASON_KEYS[reason];
  return key ? t(key) : reason;
}

export const isPaid = (rental: Pick<PartnerRental, "paid_at">): boolean => rental.paid_at !== null;
