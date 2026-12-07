// Ported from frontend/apps/customer/features/coins/view/coins-reward-row.tsx
import { COLOR_TOKENS, Text } from "@vsolve/mobile-ui";
import { Link } from "expo-router";
import { ChevronRight, Coins } from "lucide-react-native";
import { Pressable, View } from "react-native";

import type { Visit } from "@/features/visit/queries";

import { coinsRewardLine } from "../model/coins-reward";

/**
 * "+50 V Coins earned · Ready to use" on a finished visit, with the way to the coins screen.
 * Nothing at all when the visit earned no coins: no promise the server has not made.
 */
export function CoinsRewardRow({ visit, className }: { visit: Visit; className?: string }) {
  // `?? null`: an older server sends no `coins_reward` at all.
  const line = coinsRewardLine(visit.coins_reward ?? null);
  if (line === null) return null;

  const ink = line.earned ? COLOR_TOKENS.successText : COLOR_TOKENS.textSecondary;

  return (
    <View
      className={`rounded-control px-3 py-2 ${line.earned ? "bg-success-surface" : "bg-surface-sunken"} ${className ?? ""}`}
    >
      <View className="flex-row items-start gap-2">
        <Coins size={16} color={ink} style={{ marginTop: 2 }} />
        <Text className={`flex-1 text-sm font-semibold ${line.earned ? "text-success-text" : "text-text-secondary"}`}>
          {line.text}
        </Text>
      </View>
      <Link href={"/account/coins" as never} asChild>
        <Pressable accessibilityRole="link" className="min-h-11 flex-row items-center self-start">
          <Text className="text-sm font-semibold text-text-link">My coins</Text>
          <ChevronRight size={16} color={COLOR_TOKENS.textLink} />
        </Pressable>
      </Link>
    </View>
  );
}
