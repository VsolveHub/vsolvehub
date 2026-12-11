import type { ReactNode } from "react";
import { View } from "react-native";
import Svg, { Path, Rect } from "react-native-svg";
import { Button, Text } from "@vsolve/mobile-ui";

import { welcomeRewardLine } from "@/features/referral/model";

import { useCustomerReferral } from "../queries";
import { SITE_COLORS } from "@/lib/site-colors";

/**
 * Shared furniture for the profile screens, mirroring the website's account screens
 * (`apps/customer/features/account/view/chrome.tsx` and the cards each screen draws).
 */

const DATE_ONLY = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric" });

/** "19 Oct 2026", the website's `formatDate`; empty for a missing or invalid value. */
export function formatDate(value: string | null | undefined): string {
  if (!value) return "";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? "" : DATE_ONLY.format(parsed);
}

const DATE_TIME = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

/** "19 Oct 2026, 3:05 pm", the website's `Moment`; empty for a missing or invalid value. */
export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? "" : DATE_TIME.format(parsed);
}

/** The website's `AccountNote`: a limit of the product, stated rather than hidden. */
export function AccountNote({ children }: { children: ReactNode }) {
  return (
    <Text className="rounded-control border border-info-line bg-info-surface px-3 py-2.5 text-sm text-info-text">
      {children}
    </Text>
  );
}

/** The white bordered card every account screen draws (`rounded-card border-line`). */
export function AccountCard({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <View className={`overflow-hidden rounded-card border border-line bg-white shadow-sm ${className}`}>
      {children}
    </View>
  );
}

/** Heading row of a card: icon, title, hairline under it. */
export function CardHeading({ icon, title, right }: { icon?: ReactNode; title: string; right?: ReactNode }) {
  return (
    <View className="flex-row items-center justify-between border-b border-site-edge pb-3.5">
      <View className="flex-row items-center gap-2">
        {icon}
        <Text className="text-base font-bold text-navy-900">{title}</Text>
      </View>
      {right}
    </View>
  );
}

/** The centred "nothing here yet" card. */
export function EmptyCard({ icon, title, message }: { icon: ReactNode; title: string; message: string }) {
  return (
    <AccountCard className="items-center p-8">
      <View className="size-12 items-center justify-center rounded-full bg-slate-100">{icon}</View>
      <Text className="mt-3 text-center text-sm font-bold text-navy-900">{title}</Text>
      <Text className="mt-1 max-w-sm text-center text-xs text-text-secondary">{message}</Text>
    </AccountCard>
  );
}

/** The website's `LoadMore`: nothing when there is no more, else an outline button. */
export function LoadMoreButton({
  hasMore,
  loading,
  onLoadMore,
  label,
}: {
  hasMore: boolean;
  loading: boolean;
  onLoadMore: () => void;
  label: string;
}) {
  if (!hasMore) return null;
  return (
    <View className="items-center py-2">
      <Button variant="outline" loading={loading} loadingLabel="Loading" onPress={onLoadMore}>
        {label}
      </Button>
    </View>
  );
}

/** For a customer who joined with a friend's code: their own reward, until it lands. */
export function WelcomeRewardBanner() {
  const referral = useCustomerReferral();
  const welcome = referral.data?.welcome_reward;
  const line = welcomeRewardLine(welcome);
  if (!line) return null;
  const booked = welcome?.status === "QUALIFIED";
  return (
    <View
      accessibilityRole="alert"
      className="flex-row items-start gap-3 rounded-card border border-orange-200 bg-orange-50 p-4"
    >
      <View className="mt-0.5">
        <GiftGlyph />
      </View>
      <View className="min-w-0 flex-1">
        <Text className="text-sm font-semibold text-navy-900">{line}</Text>
        <Text className="mt-0.5 text-xs text-text-secondary">
          {booked
            ? "It is held for a few days after your booking, in case it is cancelled."
            : "You joined with a friend's code. Your friend is rewarded at the same time."}
        </Text>
      </View>
    </View>
  );
}


function GiftGlyph() {
  return (
    <Svg viewBox="0 0 24 24" width={20} height={20} fill="none" stroke={SITE_COLORS.accent} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Rect x={3} y={8} width={18} height={4} rx={1} />
      <Path d="M12 8v13" />
      <Path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7" />
      <Path d="M7.5 8a2.5 2.5 0 0 1 0-5A4.8 8 0 0 1 12 8a4.8 8 0 0 1 4.5-5 2.5 2.5 0 0 1 0 5" />
    </Svg>
  );
}
