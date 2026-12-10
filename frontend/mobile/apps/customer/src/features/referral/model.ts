// Ported from frontend/apps/customer/features/referral/model.ts (the parts the share card uses)
import { formatMoney } from "@vsolve/mobile-ui";

/** "₹50 + 100 V Coins", or "" when there is nothing. */
export function rewardLabel(paise: number | null | undefined, coins: number | null | undefined): string {
  const parts: string[] = [];
  if (paise && paise > 0) parts.push(formatMoney(paise));
  if (coins && coins > 0) parts.push(`${coins} V Coins`);
  return parts.join(" + ");
}

/**
 * The link a referrer shares, on the site this build points at (`EXPO_PUBLIC_WEB_BASE_URL`).
 * The server's stored `share_url` carries one fixed domain, so a test build would otherwise
 * send friends to production. `/signup?ref=` is where the web credits the referral.
 */
export function referralLink(siteUrl: string, code: string): string {
  return `${siteUrl.replace(/\/$/, "")}/signup?ref=${encodeURIComponent(code)}`;
}

/** The server's share message, with its link swapped for `link`; the link is appended if absent. */
export function shareMessageWith(message: string, serverUrl: string, link: string): string {
  if (serverUrl && message.includes(serverUrl)) return message.split(serverUrl).join(link);
  return message.includes(link) ? message : `${message} ${link}`.trim();
}

/**
 * The share card's headline and sentence, from the published program's real amounts, word for
 * word the web's: the friend's reward and the top tier's reward for the referrer.
 */
export function referralOfferCopy(
  program:
    | {
        referee_wallet_paise?: number | null;
        referee_coins_amount?: number | null;
        tiers?: readonly { referrer_wallet_paise?: number | null; referrer_coins_amount?: number | null }[];
      }
    | null
    | undefined,
): { headline: string; sentence: string } {
  const refereeLabel = rewardLabel(program?.referee_wallet_paise ?? 0, program?.referee_coins_amount ?? 0);
  const topTier = program?.tiers?.at(-1);
  const referrerLabel = rewardLabel(topTier?.referrer_wallet_paise ?? 0, topTier?.referrer_coins_amount ?? 0);
  const headline =
    refereeLabel && referrerLabel
      ? `Give ${refereeLabel}, get up to ${referrerLabel}`
      : refereeLabel || referrerLabel
        ? `Invite friends and earn ${refereeLabel || referrerLabel}`
        : "Invite friends. Rewards show here when a program is published.";
  const sentence =
    refereeLabel || referrerLabel
      ? "Rewards are added a few days after your friend's first booking is completed."
      : "Share your code. A published program decides whether the reward is wallet balance, V Coins, or both.";
  return { headline, sentence };
}

const DATE_ONLY = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric" });

function shortDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : DATE_ONLY.format(date);
}

type RewardRow = {
  status?: string;
  reward_wallet_paise?: number | null;
  reward_coins?: number | null;
  reward_available_at?: string | null;
};

/** One line per referred friend saying what you get and when. Word for word the web's. */
export function referralRewardLine(row: RewardRow): string | null {
  const amount = rewardLabel(row.reward_wallet_paise, row.reward_coins);
  if (!amount) return null;
  switch (row.status) {
    case "REWARDED":
      return `${amount} added`;
    case "QUALIFIED":
      return row.reward_available_at ? `${amount} arrives ${shortDate(row.reward_available_at)}` : `${amount} on the way`;
    case "PENDING":
      return `${amount} after their first completed booking`;
    default:
      return null;
  }
}

type Welcome = {
  status: string;
  wallet_paise: number;
  coins: number;
  reward_available_at?: string | null;
};

/** The new customer's own welcome reward, in one sentence. */
export function welcomeRewardLine(welcome: Welcome | null | undefined): string | null {
  if (!welcome) return null;
  const amount = rewardLabel(welcome.wallet_paise, welcome.coins);
  if (!amount) return null;
  if (welcome.status === "QUALIFIED") {
    return welcome.reward_available_at
      ? `Your welcome reward of ${amount} arrives on ${shortDate(welcome.reward_available_at)}.`
      : `Your welcome reward of ${amount} is on its way.`;
  }
  return `Complete your first booking to get your welcome reward of ${amount}.`;
}

/** "Rewards are added 3 working days after your friend's booking, in case it is cancelled." */
export function holdExplanation(workingDays: number): string {
  if (workingDays <= 0) return "Rewards are added as soon as your friend completes their first booking.";
  return `Rewards are added ${workingDays} working day${workingDays === 1 ? "" : "s"} (Monday to Friday) after your friend's first completed booking, in case it is cancelled or refunded.`;
}
