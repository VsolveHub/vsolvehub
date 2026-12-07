// Ported from frontend/apps/customer/features/coins/model/coins-reward.ts
import type { Schemas } from "@vsolve/api-client";

import { formatBookingDate } from "@/features/bookings/view/booking-format";

export type CoinsReward = Schemas["CoinsReward"];

/**
 * The coins row on a finished visit (S5), from the server's `coins_reward`: what this visit earned,
 * and when it can be used. Null when the visit earned nothing, so no row is shown.
 */
export function coinsRewardLine(reward: CoinsReward | null): { text: string; earned: boolean } | null {
  if (reward === null) return null;
  const coins = reward.coins.toLocaleString("en-IN");
  switch (reward.status) {
    case "WAITING":
      return {
        text:
          reward.usable_from !== null
            ? `+${coins} V Coins earned · Usable from ${formatBookingDate(reward.usable_from)}`
            : `+${coins} V Coins earned`,
        earned: true,
      };
    case "READY":
      return { text: `+${coins} V Coins earned · Ready to use`, earned: true };
    case "EARNED":
      // Since spent or expired: earned, but never "ready to use".
      return { text: `+${coins} V Coins earned`, earned: true };
    case "CANCELLED":
      return { text: `${coins} V Coins cancelled (booking refunded)`, earned: false };
  }
}
