import { coinCount, rupees, type ReferralProgramVersion } from "./queries";

/** What one referral offer pays, in plain words. */

type Offer = Pick<
  ReferralProgramVersion,
  "reward_sides" | "referee_coins_amount" | "referee_wallet_paise" | "tiers"
>;

export interface OfferLine {
  who: string;
  gets: string;
}

export function rewardText(coins?: number | null, walletPaise?: number | null): string {
  const parts = [
    ...(coins ? [coinCount(coins)] : []),
    ...(walletPaise ? [`${rupees(walletPaise)} in the wallet`] : []),
  ];
  return parts.join(" + ") || "nothing";
}

/** "friends 1 to 3", "friend 4", "friend 50 onwards". */
function friends(from: number, next: number | undefined): string {
  if (next === undefined) return `friend ${from} onwards`;
  return next - 1 === from ? `friend ${from}` : `friends ${from} to ${next - 1}`;
}

/** One line for the friend, then one per step for the person who invited them. */
export function offerLines(offer: Offer): OfferLine[] {
  const sides = offer.reward_sides ?? "BOTH";
  const friend: OfferLine = {
    who: "The friend who joins",
    gets:
      sides === "REFERRER_ONLY"
        ? "nothing"
        : rewardText(offer.referee_coins_amount, offer.referee_wallet_paise),
  };
  if (sides === "REFEREE_ONLY") return [friend, { who: "The person who invited them", gets: "nothing" }];

  const tiers = [...offer.tiers].sort(
    (a, b) => (a.min_qualified_referrals ?? 1) - (b.min_qualified_referrals ?? 1),
  );
  return [
    friend,
    ...tiers.map((tier, index) => ({
      who: `The inviter, for ${friends(
        tier.min_qualified_referrals ?? 1,
        tiers[index + 1]?.min_qualified_referrals,
      )}`,
      gets: rewardText(tier.referrer_coins_amount, tier.referrer_wallet_paise),
    })),
  ];
}
