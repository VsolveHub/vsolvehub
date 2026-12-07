// Ported from frontend/apps/customer/features/coins/view/coins-earned.tsx
import { Button, COLOR_TOKENS, Dialog, Text, formatMoney } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import LottieView from "lottie-react-native";
import { Coins } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, View } from "react-native";

import { formatBookingDate } from "@/features/bookings/view/booking-format";
import type { Visit } from "@/features/visit/queries";

import {
  coinsWorthPaise,
  markCoinsCelebrated,
  readCoinsCelebrated,
  shouldCelebrateCoins,
} from "../model/coins-celebration";
import type { CoinsReward } from "../model/coins-reward";
import { useCustomerCoins } from "../queries";
import coinBurstAnimation from "./coin-burst-lottie.json";

export const COINS_EARNED_TITLE = "V Coins earned";
const COUNT_UP_MS = 1_000;

export async function reduceMotionEnabled(): Promise<boolean> {
  try {
    return await AccessibilityInfo.isReduceMotionEnabled();
  } catch {
    return false;
  }
}

/**
 * 0 → `target` over about a second; the end value at once when `animate` is false.
 * requestAnimationFrame, as on the website: one number for one second needs no UI-thread worklet.
 */
function useCountUp(target: number, animate: boolean): number {
  const [value, setValue] = useState(0);

  useEffect(() => {
    if (!animate) return;
    let frame = 0;
    let startedAt: number | null = null;
    const step = (now: number) => {
      startedAt ??= now;
      const progress = Math.min(1, (now - startedAt) / COUNT_UP_MS);
      setValue(Math.round(target * progress));
      if (progress < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target, animate]);

  return animate ? value : target;
}

/**
 * The body of "V Coins earned" (S9b), inside a dialog titled `COINS_EARNED_TITLE`: the burst, the
 * count-up, what the coins are worth and when they can be used. Every value is the server's.
 */
export function CoinsEarnedBody({
  reward,
  reducedMotion,
  onDone,
}: {
  reward: CoinsReward;
  reducedMotion: boolean;
  onDone: () => void;
}) {
  const router = useRouter();
  const shown = useCountUp(reward.coins, !reducedMotion);
  const summary = useCustomerCoins();
  const worth = coinsWorthPaise(reward.coins, summary.data?.active_burn_policy.coin_value_paise);

  return (
    <View className="items-center gap-2">
      <View className="size-28" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {reducedMotion ? (
          <View testID="coin-burst-static" className="size-full items-center justify-center">
            <View className="size-16 items-center justify-center rounded-full bg-signal-500">
              <Coins size={32} color={COLOR_TOKENS.textInverse} />
            </View>
          </View>
        ) : (
          <LottieView source={coinBurstAnimation} autoPlay loop={false} style={{ width: 112, height: 112 }} />
        )}
      </View>

      {/* The moving number is for the eye; a screen reader hears the total once. */}
      <Text
        testID="coins-count"
        className="text-4xl font-bold text-text"
        accessibilityLabel={`+${reward.coins.toLocaleString("en-IN")} V Coins`}
      >
        +{shown.toLocaleString("en-IN")}
      </Text>

      {worth !== null ? (
        <Text className="text-center text-sm font-semibold text-text">Worth up to {formatMoney(worth)} on a booking</Text>
      ) : null}
      {reward.status === "READY" ? (
        <Text className="text-center text-sm text-text-secondary">Ready to use on your next booking</Text>
      ) : reward.usable_from !== null ? (
        <Text className="text-center text-sm text-text-secondary">Usable from {formatBookingDate(reward.usable_from)}</Text>
      ) : null}

      <View className="mt-3 w-full gap-2">
        <Button
          size="xl"
          className="w-full"
          onPress={() => {
            onDone();
            router.push("/account/coins" as never);
          }}
        >
          See my coins
        </Button>
        <Button size="xl" variant="ghost" className="w-full" onPress={onDone}>
          Done
        </Button>
      </View>
    </View>
  );
}

/**
 * "V Coins earned" on opening a screen (S9b): once per visit on this phone, for the first of
 * `visits` that `shouldCelebrateCoins`. After it closes, the next one (if any) gets its turn.
 * `paused` while the thanks sheet is open, which shows the same celebration itself.
 */
export function CoinsCelebration({
  visits,
  paused = false,
}: {
  visits: readonly (Visit | undefined)[];
  paused?: boolean;
}) {
  const [showing, setShowing] = useState<{ id: string; reward: CoinsReward } | null>(null);
  const [reducedMotion, setReducedMotion] = useState(false);
  // The "shown" read is async; this keeps a re-render from starting a second check meanwhile.
  const checking = useRef(false);

  useEffect(() => {
    if (showing !== null || paused || checking.current) return;
    checking.current = true;
    void (async () => {
      for (const visit of visits) {
        if (visit?.coins_reward == null) continue;
        const celebrated = await readCoinsCelebrated(visit.id);
        if (!shouldCelebrateCoins({ visit, celebrated })) continue;
        void markCoinsCelebrated(visit.id);
        setReducedMotion(await reduceMotionEnabled());
        setShowing({ id: visit.id, reward: visit.coins_reward });
        // The app's dialog title is not a heading, so say it.
        AccessibilityInfo.announceForAccessibility(COINS_EARNED_TITLE);
        break;
      }
      checking.current = false;
    })();
  }, [visits, paused, showing]);

  if (showing === null) return null;

  return (
    <Dialog open onOpenChange={(open) => !open && setShowing(null)} title={COINS_EARNED_TITLE}>
      <CoinsEarnedBody reward={showing.reward} reducedMotion={reducedMotion} onDone={() => setShowing(null)} />
    </Dialog>
  );
}
