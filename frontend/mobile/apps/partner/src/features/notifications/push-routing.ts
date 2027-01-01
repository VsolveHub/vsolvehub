// Partner push tap routing. targetHref first, then the push-only kinds.
import type { Schemas } from "@vsolve/api-client";
import type { PushPayload } from "@vsolve/mobile-core";
import { pushedAppPath } from "@vsolve/mobile-core/push-routing";

import { targetHref } from "./model/feed";

/** The partner app's top-level routes, the ones a pushed web link may open. */
const PARTNER_APP_ROOTS = ["/apply", "/dispatch", "/home", "/listings", "/me", "/money", "/rentals", "/stays", "/work"] as const;

export type PushTarget = { kind: string; id?: string } | null;

export type PushDestination =
  | { readonly type: "route"; readonly href: string }
  | { readonly type: "alerts" };

/** A captain's ride push: the offer itself (with the button pressed on it), its trip, or the fee to pay. */
function rideHref(target: PushTarget | undefined, actionId: string | null = null): string | null {
  if (target?.kind === "RIDE_OFFER" && target.id) {
    const action = actionId === "accept" || actionId === "decline" ? `?action=${actionId}` : "";
    return `/rides/offer/${target.id}${action}`;
  }
  if (target?.kind === "CAPTAIN_WALLET") return "/rides/wallet";
  return target?.kind === "CAPTAIN_TRIP" ? "/rides/trip" : null;
}

export function resolvePartnerPush(target: PushTarget): PushDestination {
  const ride = rideHref(target);
  if (ride !== null) return { type: "route", href: ride };
  if (target && "id" in target && typeof target.id === "string") {
    const href = targetHref(target as Schemas["NotificationTarget"]);
    if (href) return { type: "route", href };
  }
  if (target?.kind === "DISPATCH_OFFER" && "id" in target && target.id) {
    return { type: "route", href: `/dispatch/${target.id}` };
  }
  if (target?.kind === "PARTNER_OFFERS") return { type: "route", href: "/work/offers" };
  if (target?.kind === "PARTNER_WORK") return { type: "route", href: "/work/all" };
  if (
    target?.kind === "APPLICATION" ||
    target?.kind === "PARTNER_APPLICATION" ||
    target?.kind === "APPLICATION_APPROVED" ||
    target?.kind === "APPLICATION_DECLINED" ||
    target?.kind === "PARTNER_APPLICATION_DECLINED"
  ) {
    return { type: "route", href: "/apply/status" };
  }
  if (target?.kind === "APPLICATION_DOCUMENT" || target?.kind === "DOCUMENT_REUPLOAD") {
    return { type: "route", href: "/apply/documents" };
  }
  return { type: "alerts" };
}

export function isOfferCreatedPush(data: { purpose?: unknown } | null | undefined): boolean {
  return data?.purpose === "partner.offer_created";
}

/** The `data.purpose` of the test alert the job-alerts setup sends (`apps.mobile.job_alerts`). */
export const JOB_ALERT_TEST_PURPOSE = "partner.job_alert_test";

export function isJobAlertTestPush(data: { purpose?: unknown } | null | undefined): boolean {
  return data?.purpose === JOB_ALERT_TEST_PURPOSE;
}

/**
 * A visit offer's alert, tapped: the offer list opened on that offer, carrying the answer when one
 * of the alert's own buttons was pressed (`accept`, `decline`), so that one tap is the decision.
 * Null when the push is not a visit offer or names no offer.
 */
export function visitOfferHref(data: PushPayload, actionId: string | null): string | null {
  if (!isOfferCreatedPush(data)) return null;
  const offerId = typeof data.offer_id === "string" && data.offer_id !== "" ? data.offer_id : null;
  if (offerId === null) return null;
  const action = actionId === "accept" || actionId === "decline" ? `&action=${actionId}` : "";
  return `/work/offers?offer=${encodeURIComponent(offerId)}${action}`;
}

/** The `data.purpose` of an enquiry offer: a visit at the time the customer picked, or a quote invitation. */
export const ENQUIRY_OFFER_PURPOSES = ["m2.fixed_visit_offer.received", "m2.invitation.received"] as const;

/**
 * An enquiry offer's alert, tapped: the link screen that takes or passes the invitation when one of
 * the alert's buttons was pressed (`accept`, `decline`), else opens the enquiry. Null when the push
 * is not an enquiry offer or names no invitation.
 */
export function enquiryOfferHref(data: PushPayload, actionId: string | null): string | null {
  if (!ENQUIRY_OFFER_PURPOSES.some((purpose) => purpose === data.purpose)) return null;
  const offerId = typeof data.offer_id === "string" && data.offer_id !== "" ? data.offer_id : null;
  if (offerId === null) return null;
  const action = actionId === "accept" || actionId === "decline" ? `&action=${actionId}` : "";
  return `/enquiry-offer?invitation=${encodeURIComponent(offerId)}${action}`;
}

/** The `data.purpose` of a day-hire crew request (`m2.crew_offer.invited`). */
export const CREW_OFFER_PURPOSE = "m2.crew_offer.invited";

/**
 * A crew request's card answered (partner app 1.5.3 draws Decline and Accept on it): the crew offer
 * opened with that answer's dialog already up, so the lead still checks the roster and the mix, or
 * gives a reason, before it is sent. Null when the push is not a crew request, names no
 * invitation or carries no answer: then the notice's own target opens the same screen.
 */
export function crewOfferHref(data: PushPayload, actionId: string | null): string | null {
  if (data.purpose !== CREW_OFFER_PURPOSE) return null;
  if (actionId !== "accept" && actionId !== "decline") return null;
  const offerId = typeof data.offer_id === "string" && data.offer_id !== "" ? data.offer_id : null;
  if (offerId === null) return null;
  return `/work/offers/${encodeURIComponent(offerId)}?action=${actionId}`;
}

/** The instant job offer a push is about, from Django's OneSignal data or the old Expo data. */
function offerIdOf(data: PushPayload): string | null {
  const id = data.type === "DISPATCH_OFFER" ? data.offer_id : data.dispatch_offer_id;
  return typeof id === "string" && id !== "" ? id : null;
}

/**
 * Where a tapped OneSignal notification opens: the job offer, then the feed's own target, then the
 * web link's screen when the app has it, else the alerts panel.
 */
export function resolvePartnerPushData(data: PushPayload, actionId: string | null = null): PushDestination {
  // First: the Expo path labels any `offer_id` as an instant job offer, a ride offer's included.
  const ride = rideHref(data.target as PushTarget | undefined, actionId);
  if (ride !== null) return { type: "route", href: ride };
  const offerId = offerIdOf(data);
  if (offerId !== null) return { type: "route", href: `/dispatch/${offerId}` };
  const visitOffer = visitOfferHref(data, actionId);
  if (visitOffer !== null) return { type: "route", href: visitOffer };
  const enquiryOffer = enquiryOfferHref(data, actionId);
  if (enquiryOffer !== null) return { type: "route", href: enquiryOffer };
  const crewOffer = crewOfferHref(data, actionId);
  if (crewOffer !== null) return { type: "route", href: crewOffer };
  if (isJobAlertTestPush(data)) return { type: "route", href: "/job-alerts?heard=1" };
  const target = data.target as PushTarget | undefined;
  if (target) {
    const destination = resolvePartnerPush(target);
    if (destination.type === "route") return destination;
  }
  const path = pushedAppPath(data.url, PARTNER_APP_ROOTS);
  return path === null ? { type: "alerts" } : { type: "route", href: path };
}

/**
 * Where a tap on the phone's own job alert opens (`vsolvepartner://job-alert?data=…&action=…`,
 * partner app 1.5.2 and later). The alert hands over the push's `data` as it arrived, and it is
 * routed exactly like a tapped notification: the native alert keeps no list of job types, so a
 * new kind of offer opens its own screen with an over-the-air update. Home when nothing matches
 * (the release check's test rings).
 */
export function jobAlertHref(rawData: string | undefined, action: string | undefined): string {
  let data: PushPayload = {};
  try {
    const parsed: unknown = rawData ? JSON.parse(rawData) : null;
    if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) data = parsed as PushPayload;
  } catch {
    // A link whose data cannot be read still opens the app.
  }
  const answer = action === "accept" || action === "decline" ? action : null;
  const destination = resolvePartnerPushData(data, answer);
  return destination.type === "route" ? destination.href : "/home";
}

/** Whether a push is a new job offer, so the open offer lists refresh at once. */
export function isOfferPush(data: PushPayload): boolean {
  return isOfferCreatedPush(data) || offerIdOf(data) !== null || data.purpose === "partner.offer";
}
