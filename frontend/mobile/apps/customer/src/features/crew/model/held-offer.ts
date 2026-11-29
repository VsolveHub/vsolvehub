// Ported from frontend/apps/customer/features/crew/model/held-offer.ts
import type { BookingFeePhase } from "@vsolve/query/native";

/**
 * What a held crew offer may show, decided in one place.
 *
 * A supervisor who accepts holds the job for a while; the Customer pays the booking fee inside
 * that hold or it lapses and the search goes on. Three screens draw the held offer — the request
 * page's panel, the phone's full-screen "pay to confirm", and the booking-fee route — and they
 * used to decide this separately. The booking-fee route drew "A supervisor accepted · Holding it
 * for you" in every state, so a hold that had lapsed showed a held offer above "No one is
 * holding this job right now". One function, so the three cannot disagree again.
 *
 * | Moment | When | What the screen offers |
 * |---|---|---|
 * | `confirming` | A charge is in flight | Nothing to pay again; resume the open checkout if there is one |
 * | `ended` | The hold ran out on our clock, or the server will not take the fee now | No Pay; the search goes on, ₹0 charged |
 * | `retry` | The last attempt failed and the hold is live | Pay again |
 * | `payable` | The hold is live and nothing has been tried | Pay |
 *
 * **A charge in flight outranks an expired hold.** A UPI collect can land after the hold's
 * minute, and telling somebody whose money may be moving that "the hold ended" invites them to
 * pay twice; the verified callback, not this screen, settles it.
 *
 * `canCheckOut` is the server's own answer (`checkout_available`), which already refuses an
 * expired hold; the local clock only gets there first, so the Pay button goes the moment the
 * countdown reaches zero rather than up to a minute later.
 */
export type HeldOfferMoment = "confirming" | "ended" | "retry" | "payable";

export function heldOfferMoment({
  feePhase,
  canCheckOut,
  holdExpired,
}: {
  feePhase: BookingFeePhase;
  canCheckOut: boolean;
  holdExpired: boolean;
}): HeldOfferMoment {
  if (feePhase === "pending") return "confirming";
  if (holdExpired || !canCheckOut) return "ended";
  return feePhase === "failed" ? "retry" : "payable";
}

/** The pay button's words, the same on every screen that draws one. */
export function payLabel(moment: HeldOfferMoment, feeLabel: string): string {
  return moment === "retry" ? `Try again — Pay ${feeLabel} & confirm` : `Pay ${feeLabel} & confirm`;
}
