// Ported from frontend/apps/customer/features/referral/view/welcome-reward-strip.tsx
import { useAuthStore } from "@vsolve/mobile-core";
import { sessionGet, sessionSet } from "@vsolve/mobile-core/storage";
import { COLOR_TOKENS, Text } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, useWindowDimensions, View } from "react-native";
import Svg, { Path, Rect } from "react-native-svg";

import { useCustomerReferral } from "@/features/account/queries";
import { SITE_COLORS } from "@/lib/site-colors";

import { rewardLabel } from "../model";

const DISMISS_KEY = "vsolve.welcome-reward-strip.dismissed";

/** Where somebody is choosing what to book: home, the catalogue and a service's booking page. */
export function isBrowsingPath(pathname: string): boolean {
  return pathname === "/" || pathname.startsWith("/catalog") || pathname.startsWith("/book/");
}

/**
 * The welcome reward a new customer is still owed, kept in view while they browse, because the
 * reward is the reason to make that first booking. Only while it waits on a booking (`PENDING`);
 * once booked, the wallet and referral screens say when it lands. Dismissed for the app session.
 */
export function WelcomeRewardStrip() {
  const signedIn = useAuthStore((state) => state.status) === "signedIn";
  const [dismissed, setDismissed] = useState(() => sessionGet(DISMISS_KEY) === "1");

  if (!signedIn || dismissed) return null;
  return (
    <PendingRewardStrip
      onDismiss={() => {
        setDismissed(true);
        sessionSet(DISMISS_KEY, "1");
      }}
    />
  );
}

// Split out so the referral summary is only requested for a signed-in customer.
function PendingRewardStrip({ onDismiss }: { onDismiss: () => void }) {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const referral = useCustomerReferral();
  const welcome = referral.data?.welcome_reward;
  const amount = welcome?.status === "PENDING" ? rewardLabel(welcome.wallet_paise, welcome.coins) : "";
  if (!amount) return null;

  return (
    <View
      accessibilityRole="summary"
      className="mx-4 mt-3 flex-row items-center gap-3 rounded-card border border-action-line bg-action-surface px-4 py-2.5 md:w-full md:max-w-6xl md:self-center"
    >
      <Svg viewBox="0 0 24 24" width={20} height={20} fill="none" stroke={SITE_COLORS.accent} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        <Rect x={3} y={8} width={18} height={4} rx={1} />
        <Path d="M12 8v13" />
        <Path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7" />
        <Path d="M7.5 8a2.5 2.5 0 0 1 0-5A4.8 8 0 0 1 12 8a4.8 8 0 0 1 4.5-5 2.5 2.5 0 0 1 0 5" />
      </Svg>
      <Text className="min-w-0 flex-1 text-sm text-navy-900">
        <Text className="text-sm font-semibold text-navy-900">Your {amount} welcome reward is waiting.</Text>{" "}
        <Text className="text-sm text-text-secondary">Complete your first booking to get it.</Text>
      </Text>
      {width >= 640 ? (
        <Pressable
          accessibilityRole="link"
          onPress={() => router.push("/catalog" as never)}
          className="shrink-0 rounded-control bg-site-accent px-3 py-1.5"
        >
          <Text className="text-xs font-bold text-white">Book a service</Text>
        </Pressable>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Hide welcome reward"
        hitSlop={8}
        onPress={onDismiss}
        className="size-8 shrink-0 items-center justify-center rounded-full active:bg-action-line"
      >
        <Svg viewBox="0 0 24 24" width={16} height={16} fill="none" stroke={COLOR_TOKENS.textSecondary} strokeWidth={2} strokeLinecap="round">
          <Path d="M18 6 6 18M6 6l12 12" />
        </Svg>
      </Pressable>
    </View>
  );
}
