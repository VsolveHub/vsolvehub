import {
  enquiryOfferHref,
  isOfferCreatedPush,
  isOfferPush,
  jobAlertHref,
  resolvePartnerPush,
  resolvePartnerPushData,
} from "./push-routing";

describe("resolvePartnerPush", () => {
  it("sends an offer notice to the offers list", () => {
    expect(resolvePartnerPush({ kind: "PARTNER_OFFERS" })).toEqual({
      type: "route",
      href: "/work/offers",
    });
  });

  it("sends a work notice to all work", () => {
    expect(resolvePartnerPush({ kind: "PARTNER_WORK" })).toEqual({
      type: "route",
      href: "/work/all",
    });
  });

  it("prefers the notification target when it has a screen", () => {
    expect(resolvePartnerPush({ kind: "CREW_OFFER", id: "inv-9" })).toEqual({
      type: "route",
      href: "/work/offers/inv-9",
    });
  });

  it("opens alerts when the notice has nowhere to go", () => {
    expect(resolvePartnerPush(null)).toEqual({ type: "alerts" });
    expect(resolvePartnerPush({ kind: "PAYOUT", id: "pay-1" })).toEqual({ type: "alerts" });
  });
});

describe("isOfferCreatedPush", () => {
  it("matches the offer-created purpose", () => {
    expect(isOfferCreatedPush({ purpose: "partner.offer_created" })).toBe(true);
    expect(isOfferCreatedPush({ purpose: "partner.job_assigned" })).toBe(false);
  });
});

describe("resolvePartnerPushData (OneSignal)", () => {
  it("opens the instant job offer, in Django's OneSignal shape and the old Expo shape", () => {
    expect(
      resolvePartnerPushData({ type: "DISPATCH_OFFER", offer_id: "o-1", url: "https://partner.vsolvehub.com/dispatch/o-1" }),
    ).toEqual({ type: "route", href: "/dispatch/o-1" });
    expect(resolvePartnerPushData({ dispatch_offer_id: "o-2" })).toEqual({ type: "route", href: "/dispatch/o-2" });
  });

  it("opens the app screen a web link points at, when the app has it", () => {
    expect(resolvePartnerPushData({ url: "https://partner.vsolvehub.com/work/offers?tab=new" })).toEqual({
      type: "route",
      href: "/work/offers?tab=new",
    });
  });

  it("opens the alerts panel for a page the app does not have, or no link at all", () => {
    expect(resolvePartnerPushData({ url: "https://partner.vsolvehub.com/pricing" })).toEqual({ type: "alerts" });
    expect(resolvePartnerPushData({})).toEqual({ type: "alerts" });
  });

  it("opens a visit offer's own card, not the whole list", () => {
    const push = { purpose: "partner.offer_created", offer_id: "o-7", target: { kind: "PARTNER_OFFERS", id: "o-7" } };

    expect(resolvePartnerPushData(push)).toEqual({ type: "route", href: "/work/offers?offer=o-7" });
  });

  it("carries the answer pressed on the alert's own buttons, and nothing else", () => {
    const push = { purpose: "partner.offer_created", offer_id: "o-7" };

    expect(resolvePartnerPushData(push, "accept")).toEqual({
      type: "route",
      href: "/work/offers?offer=o-7&action=accept",
    });
    expect(resolvePartnerPushData(push, "decline")).toEqual({
      type: "route",
      href: "/work/offers?offer=o-7&action=decline",
    });
    expect(resolvePartnerPushData(push, "undo")).toEqual({ type: "route", href: "/work/offers?offer=o-7" });
  });

  it.each(["m2.fixed_visit_offer.received", "m2.invitation.received"])(
    "opens the enquiry offer link for %s, carrying the pressed button",
    (purpose) => {
      const push = { purpose, offer_id: "inv-1", target: { kind: "PROJECT_INVITATION", id: "inv-1" } };

      expect(resolvePartnerPushData(push)).toEqual({ type: "route", href: "/enquiry-offer?invitation=inv-1" });
      expect(resolvePartnerPushData(push, "accept")).toEqual({
        type: "route",
        href: "/enquiry-offer?invitation=inv-1&action=accept",
      });
      expect(resolvePartnerPushData(push, "decline")).toEqual({
        type: "route",
        href: "/enquiry-offer?invitation=inv-1&action=decline",
      });
      expect(resolvePartnerPushData(push, "undo")).toEqual({ type: "route", href: "/enquiry-offer?invitation=inv-1" });
    },
  );

  it("leaves an enquiry push with no offer id, or another purpose, to the feed target", () => {
    expect(enquiryOfferHref({ purpose: "m2.invitation.received" }, null)).toBeNull();
    expect(enquiryOfferHref({ purpose: "m2.invitation.expired", offer_id: "inv-1" }, null)).toBeNull();
    expect(
      resolvePartnerPushData({ purpose: "m2.invitation.received", target: { kind: "PROJECT_INVITATION", id: "inv-1" } }),
    ).not.toEqual({ type: "route", href: "/enquiry-offer?invitation=inv-1" });
  });

  it("opens the job alerts setup on the test alert", () => {
    expect(resolvePartnerPushData({ purpose: "partner.job_alert_test", test_id: "t-1" })).toEqual({
      type: "route",
      href: "/job-alerts?heard=1",
    });
  });

  it("opens a ride offer, not the instant job screen the Expo data would name", () => {
    const push = { dispatch_offer_id: "o-9", target: { kind: "RIDE_OFFER", id: "o-9" } };

    expect(resolvePartnerPushData(push)).toEqual({ type: "route", href: "/rides/offer/o-9" });
  });

  it("carries the answer pressed on a ride offer's buttons", () => {
    const push = { target: { kind: "RIDE_OFFER", id: "o-9" } };

    expect(resolvePartnerPushData(push, "accept")).toEqual({ type: "route", href: "/rides/offer/o-9?action=accept" });
    expect(resolvePartnerPushData(push, "decline")).toEqual({ type: "route", href: "/rides/offer/o-9?action=decline" });
  });

  it("opens the trip on a cancelled ride", () => {
    expect(resolvePartnerPushData({ target: { kind: "CAPTAIN_TRIP", id: "ride-1" } })).toEqual({
      type: "route",
      href: "/rides/trip",
    });
  });

  it("opens Wallet when a daily fee ended duty", () => {
    expect(resolvePartnerPushData({ target: { kind: "CAPTAIN_WALLET", id: "duty-1" } })).toEqual({
      type: "route",
      href: "/rides/wallet",
    });
  });

  it("treats every kind of new-offer push as an offer", () => {
    expect(isOfferPush({ type: "DISPATCH_OFFER", offer_id: "o-1" })).toBe(true);
    expect(isOfferPush({ purpose: "partner.offer" })).toBe(true);
    expect(isOfferPush({ purpose: "partner.offer_created" })).toBe(true);
    expect(isOfferPush({ purpose: "partner.payout_sent" })).toBe(false);
  });
});

// The phone's own job alert (1.5.2) keeps no list of job types: it hands the push's data back,
// and the app routes it exactly as it routes a tapped notification.
describe("jobAlertHref", () => {
  const visit = JSON.stringify({ purpose: "partner.offer_created", offer_id: "off-1", ring: true });

  it("opens a visit offer, carrying the button the partner pressed", () => {
    expect(jobAlertHref(visit, undefined)).toBe("/work/offers?offer=off-1");
    expect(jobAlertHref(visit, "accept")).toBe("/work/offers?offer=off-1&action=accept");
    expect(jobAlertHref(visit, "decline")).toBe("/work/offers?offer=off-1&action=decline");
  });

  it("opens an enquiry offer on its link screen", () => {
    const enquiry = JSON.stringify({ purpose: "m2.invitation.received", offer_id: "inv-1", ring: true });
    expect(jobAlertHref(enquiry, "accept")).toBe("/enquiry-offer?invitation=inv-1&action=accept");
  });

  it("opens a ride offer on its own screen", () => {
    const ride = JSON.stringify({
      purpose: "rides.rides_offer_new",
      offer_id: "ro-1",
      target: { kind: "RIDE_OFFER", id: "ro-1" },
      ring: true,
    });
    expect(jobAlertHref(ride, "accept")).toBe("/rides/offer/ro-1?action=accept");
  });

  it("opens a crew offer, which is answered on its own screen", () => {
    const crew = JSON.stringify({
      purpose: "m2.crew_offer.invited",
      offer_id: "inv-9",
      target: { kind: "CREW_OFFER", id: "inv-9" },
      ring: true,
    });
    expect(jobAlertHref(crew, undefined)).toBe("/work/offers/inv-9");
  });

  // 1.5.3's crew card has Decline and Accept: each opens the crew offer with that dialog up.
  it("opens a crew offer with the answer the card's button gave", () => {
    const crew = JSON.stringify({
      purpose: "m2.crew_offer.invited",
      offer_id: "inv-9",
      target: { kind: "CREW_OFFER", id: "inv-9" },
      ring: true,
    });
    expect(jobAlertHref(crew, "accept")).toBe("/work/offers/inv-9?action=accept");
    expect(jobAlertHref(crew, "decline")).toBe("/work/offers/inv-9?action=decline");
  });

  it("ignores an answer that is not accept or decline", () => {
    expect(jobAlertHref(visit, "delete")).toBe("/work/offers?offer=off-1");
  });

  it("opens home for the release check, or data it cannot read", () => {
    expect(jobAlertHref(JSON.stringify({ purpose: "partner.ring_check", ring: true }), undefined)).toBe("/home");
    expect(jobAlertHref("{not json", "accept")).toBe("/home");
    expect(jobAlertHref(undefined, undefined)).toBe("/home");
    expect(jobAlertHref("[1,2]", undefined)).toBe("/home");
  });
});
