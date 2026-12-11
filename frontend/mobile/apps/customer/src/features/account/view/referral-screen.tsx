import { webBaseUrl } from "@vsolve/mobile-core";
import { describeError } from "@vsolve/query/native";
import { COLOR_TOKENS, Badge, Button, ErrorState, Spinner, Text, formatMoney } from "@vsolve/mobile-ui";
import * as Clipboard from "expo-clipboard";
import {
  Award,
  Check,
  CheckCircle,
  Copy,
  Gift,
  MessageCircle,
  Share2,
  Users,
} from "lucide-react-native";
import { useState } from "react";
import { Linking, Pressable, Share, View } from "react-native";

import {
  holdExplanation,
  referralLink,
  referralOfferCopy,
  referralRewardLine,
  rewardLabel,
  shareMessageWith,
} from "@/features/referral/model";

import {
  useCustomerReferral,
  useReferralAttributions,
  type CustomerReferralSummary,
  type ReferralAttribution,
} from "../queries";
import {
  AccountCard,
  EmptyCard,
  LoadMoreButton,
  WelcomeRewardBanner,
  formatDate,
} from "./account-kit";
import { AccountPageShell, AccountSection } from "./account-page-shell";
import { SITE_COLORS } from "@/lib/site-colors";

/**
 * Refer & Earn, the website's screen (`features/referral/view/*`): the share card with the
 * rewards summary, the milestone tiers, and the referred-friends history.
 */
export function ReferralScreen({ embedded = false }: { embedded?: boolean } = {}) {
  const referralQuery = useCustomerReferral();
  const attributionsQuery = useReferralAttributions();
  const [refreshing, setRefreshing] = useState(false);

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([referralQuery.refetch(), attributionsQuery.refetch()]);
    setRefreshing(false);
  };

  const content = referralQuery.isLoading ? (
    <View className="min-h-[300px] flex-row items-center justify-center gap-2">
      <Spinner size="md" />
      <Text className="text-sm text-text-secondary">Loading your referral rewards…</Text>
    </View>
  ) : referralQuery.isError || !referralQuery.data ? (
    <ErrorState
      title="Could not load referral details"
      message={
        referralQuery.error
          ? describeError(referralQuery.error, "read").message
          : "We encountered an issue checking your referral code. Please try again."
      }
      actionLabel="Retry"
      onAction={() => void referralQuery.refetch()}
    />
  ) : (
    <View className="gap-6">
      <WelcomeRewardBanner />
      <ReferralShareCard summary={referralQuery.data} />
      <ReferralTiersStepper summary={referralQuery.data} />
      <ReferralAttributionsList
        attributions={attributionsQuery.items}
        holdDays={referralQuery.data.referral_hold_working_days}
      />
      <LoadMoreButton
        hasMore={attributionsQuery.hasMore}
        loading={attributionsQuery.loadingMore}
        onLoadMore={attributionsQuery.loadMore}
        label="Show more referrals"
      />
    </View>
  );

  const section = (
    <AccountSection
      title="Refer Friends & Earn"
      description="Invite friends to Vsolve. Rewards follow the published program: wallet balance, V Coins, or both."
      collapseHeaderOnMobile
    >
      {content}
    </AccountSection>
  );

  if (embedded) return section;
  return (
    <AccountPageShell activeTab="referrals" onRefresh={onRefresh} refreshing={refreshing}>
      {section}
    </AccountPageShell>
  );
}

function ReferralShareCard({ summary }: { summary: CustomerReferralSummary }) {
  const [copied, setCopied] = useState(false);
  const shareLink = referralLink(webBaseUrl(), summary.code);
  const shareMessage = shareMessageWith(summary.share_message, summary.share_url, shareLink);
  const offer = referralOfferCopy(summary.active_program);

  const handleCopy = async () => {
    try {
      await Clipboard.setStringAsync(shareLink);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard denied; the share buttons remain.
    }
  };
  const handleShare = async () => {
    try {
      await Share.share({ message: shareMessage, url: shareLink, title: "Join V Solve Hub" });
    } catch {
      // Dismissed or unsupported; the copy and WhatsApp buttons remain.
    }
  };
  const whatsappUrl = `https://api.whatsapp.com/send?text=${encodeURIComponent(shareMessage)}`;

  return (
    <AccountCard className="p-6 md:p-8">
      <View className="gap-6 lg:flex-row lg:items-center lg:justify-between">
        <View className="min-w-0 flex-1">
          <View className="flex-row items-center gap-2">
            <View className="size-9 items-center justify-center rounded-xl bg-orange-50">
              <Gift size={20} color={SITE_COLORS.accent} />
            </View>
            <Text className="text-xs font-bold uppercase tracking-wider text-text-muted">Invite Friends &amp; Earn</Text>
          </View>

          <Text className="mt-3 text-2xl font-extrabold tracking-tight text-navy-900 md:text-3xl">{offer.headline}</Text>
          <Text className="mt-1.5 max-w-prose text-xs leading-relaxed text-text-secondary">
            {offer.sentence} A code applies only when a new customer signs up — it cannot be attached later.
          </Text>

          <View className="mt-5 flex-row flex-wrap items-center gap-3">
            <View className="flex-row items-center rounded-xl border border-dashed border-site-accent/40 bg-orange-50/40 px-3.5 py-2">
              <Text className="mr-2 text-xs font-medium text-text-muted">Your Code:</Text>
              <Text selectable className="font-mono text-base font-extrabold tracking-wider text-site-accent">
                {summary.code}
              </Text>
            </View>

            <Button variant="outline" className="h-10 px-4" onPress={() => void handleCopy()}>
              <View className="flex-row items-center gap-1.5">
                {copied ? <Check size={16} color={COLOR_TOKENS.settingsDocuments} /> : <Copy size={16} color={SITE_COLORS.night} />}
                <Text className="text-xs font-semibold text-text">{copied ? "Copied!" : "Copy Link"}</Text>
              </View>
            </Button>

            <Pressable
              accessibilityRole="link"
              onPress={() => void Linking.openURL(whatsappUrl)}
              className="h-10 flex-row items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 shadow-xs active:bg-emerald-700"
            >
              <MessageCircle size={16} color={COLOR_TOKENS.white} />
              <Text className="text-xs font-bold text-white">Share on WhatsApp</Text>
            </Pressable>

            <Button variant="outline" className="h-10 px-4" onPress={() => void handleShare()}>
              <View className="flex-row items-center gap-1.5">
                <Share2 size={16} color={SITE_COLORS.night} />
                <Text className="text-xs font-semibold text-text">Share</Text>
              </View>
            </Button>
          </View>
        </View>

        <ReferralStats summary={summary} />
      </View>
    </AccountCard>
  );
}

function ReferralStats({ summary }: { summary: CustomerReferralSummary }) {
  const earned = rewardLabel(summary.total_earned_paise, summary.total_earned_coins) || "0 V Coins";
  const onTheWay = rewardLabel(summary.on_the_way_paise, summary.on_the_way_coins);
  const rows: Array<[string, number]> = [
    ["Friends invited", summary.invited_count],
    ["Successful referrals", summary.successful_referral_count],
    ["Reward on the way", summary.reward_on_the_way_count],
    ["Waiting for first booking", summary.waiting_booking_count],
  ];
  const nextTierCopy =
    summary.next_tier_min != null && summary.referrals_to_next_tier != null
      ? `${summary.referrals_to_next_tier} more successful referral${
          summary.referrals_to_next_tier === 1 ? "" : "s"
        } to reach the next tier`
      : "You are on the top tier";

  return (
    <View className="gap-3 rounded-2xl border border-site-edge bg-site-page p-5 lg:min-w-[260px]">
      <View>
        <Text className="text-[11px] font-bold uppercase tracking-wider text-text-muted">Rewards earned</Text>
        <Text className="mt-1 text-2xl font-extrabold text-emerald-700">{earned}</Text>
        {onTheWay ? <Text className="mt-1 text-xs font-semibold text-navy-900">On the way: {onTheWay}</Text> : null}
      </View>

      <View className="gap-1.5 border-t border-site-edge pt-2.5">
        {rows.map(([label, value]) => (
          <View key={label} className="flex-row items-center justify-between gap-3">
            <Text className="flex-1 text-xs text-text-secondary">{label}</Text>
            <Text className="text-xs font-bold text-navy-900">{value}</Text>
          </View>
        ))}
      </View>

      <View className="border-t border-site-edge pt-2.5">
        {summary.current_tier_min != null ? (
          <Text className="text-[11px] font-semibold text-navy-900">Current tier: from referral #{summary.current_tier_min}</Text>
        ) : null}
        <Text className="text-[11px] text-text-secondary">{nextTierCopy}</Text>
      </View>
    </View>
  );
}

function ReferralTiersStepper({ summary }: { summary: CustomerReferralSummary }) {
  const tiers = summary.active_program?.tiers || [];
  const currentCount = summary.successful_referral_count;
  if (tiers.length === 0) return null;

  return (
    <AccountCard className="p-6 md:p-8">
      <View className="flex-row flex-wrap items-center justify-between gap-2 border-b border-site-edge pb-4">
        <View className="flex-row items-center gap-2">
          <Award size={20} color={SITE_COLORS.accent} />
          <Text className="text-base font-bold text-navy-900">Milestone Reward Tiers</Text>
        </View>
        <Text className="text-xs text-text-muted">
          Current: <Text className="text-xs font-bold text-navy-900">{currentCount} completed referrals</Text>
        </Text>
      </View>

      <View className="mt-6 gap-4 sm:flex-row sm:flex-wrap">
        {tiers.map((tier, idx) => {
          const minCount = tier.min_qualified_referrals ?? idx + 1;
          const isReached = currentCount >= minCount;
          const referrerRewardPaise = tier.referrer_wallet_paise ?? 0;
          const referrerCoins = tier.referrer_coins_amount ?? 0;
          return (
            <View
              key={idx}
              className={`rounded-xl border p-4 sm:min-w-[200px] sm:flex-1 ${
                isReached ? "border-emerald-300 bg-emerald-50/40 shadow-xs" : "border-line bg-site-page/70"
              }`}
            >
              <View className="flex-row items-center justify-between">
                <Text className="text-xs font-bold uppercase tracking-wider text-text-muted">Tier {idx + 1}</Text>
                {isReached ? (
                  <Badge tone="success">
                    <View className="flex-row items-center gap-1">
                      <CheckCircle size={12} color={COLOR_TOKENS.successActive} />
                      <Text className="text-xs font-semibold text-success-text">Unlocked</Text>
                    </View>
                  </Badge>
                ) : (
                  <Badge tone="neutral">At {minCount}+ Friends</Badge>
                )}
              </View>

              <View className="mt-3">
                {referrerRewardPaise > 0 ? (
                  <Text>
                    <Text className="text-xl font-extrabold text-navy-900">{formatMoney(referrerRewardPaise)}</Text>
                    <Text className="text-xs font-medium text-text-secondary"> wallet per friend</Text>
                  </Text>
                ) : null}
                {referrerCoins > 0 ? (
                  <Text className={referrerRewardPaise > 0 ? "mt-1" : ""}>
                    <Text className="text-xl font-extrabold text-navy-900">{referrerCoins}</Text>
                    <Text className="text-xs font-medium text-text-secondary"> V Coins per friend</Text>
                  </Text>
                ) : null}
              </View>

              <Text className="mt-2 text-[11px] leading-tight text-text-secondary">
                Applies once you reach {minCount} successfully verified friends.
              </Text>
            </View>
          );
        })}
      </View>
    </AccountCard>
  );
}

function statusMeta(attr: ReferralAttribution) {
  switch (attr.status) {
    case "REWARDED":
      return { label: "Reward added", tone: "success" as const, description: "Your reward has been added" };
    case "QUALIFIED":
      return {
        label: "Reward on the way",
        tone: "info" as const,
        description: attr.reward_available_at
          ? `Booked · reward on ${formatDate(attr.reward_available_at)}`
          : "Booked · reward coming soon",
      };
    case "INELIGIBLE":
      return { label: "Not eligible", tone: "neutral" as const, description: "This referral did not qualify" };
    case "REVERSED":
      return { label: "Reversed", tone: "neutral" as const, description: "This reward was withdrawn" };
    case "PENDING":
    default:
      return { label: "Waiting for booking", tone: "warning" as const, description: "Joined · no completed booking yet" };
  }
}

function ReferralAttributionsList({ attributions, holdDays }: { attributions: ReferralAttribution[]; holdDays: number }) {
  if (attributions.length === 0) {
    return (
      <EmptyCard
        icon={<Users size={24} color={SITE_COLORS.icon} />}
        title="No invited friends yet"
        message="Share your referral link on WhatsApp or social media. When friends sign up, they will appear here."
      />
    );
  }

  return (
    <AccountCard>
      <View className="border-b border-site-edge px-6 py-4">
        <Text className="text-base font-bold text-navy-900">Referred Friends History</Text>
      </View>
      <View>
        {attributions.map((attr, index) => {
          const meta = statusMeta(attr);
          const reward = referralRewardLine(attr);
          return (
            <View key={attr.id} className={`px-6 py-4 ${index > 0 ? "border-t border-site-edge" : ""}`}>
              <View className="flex-row items-center gap-3.5">
                <View className="size-9 shrink-0 items-center justify-center rounded-xl bg-orange-50">
                  <Gift size={18} color={SITE_COLORS.accent} />
                </View>
                <View className="min-w-0 flex-1">
                  <View className="flex-row flex-wrap items-center gap-2">
                    <Text className="text-sm font-bold text-navy-900">{attr.referee_display || "Friend"}</Text>
                    <Badge tone={meta.tone}>{meta.label}</Badge>
                  </View>
                  <Text className="mt-0.5 text-xs text-text-muted">
                    Invited on {formatDate(attr.attributed_at)} • {meta.description}
                  </Text>
                  {reward ? (
                    <Text
                      className={`mt-1 text-xs font-semibold ${
                        attr.status === "REWARDED" ? "text-emerald-700" : "text-navy-900"
                      }`}
                    >
                      {attr.status === "REWARDED" ? "You got " : "You get "}
                      {reward}
                      {attr.reward_is_estimate && attr.status !== "REWARDED"
                        ? " *"
                        : ""}
                    </Text>
                  ) : null}
                </View>
              </View>
            </View>
          );
        })}
      </View>
      <Text className="border-t border-site-edge px-6 py-3 text-[11px] text-text-secondary">
        {holdExplanation(holdDays)} * Amounts on the way follow your reward tier when they are paid.
      </Text>
    </AccountCard>
  );
}
