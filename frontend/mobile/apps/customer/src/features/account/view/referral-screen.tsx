import { webBaseUrl } from "@vsolve/mobile-core";
import { describeError } from "@vsolve/query/native";
import { AppHeader, COLOR_TOKENS, Button, ErrorState, Spinner, Text, formatMoney } from "@vsolve/mobile-ui";
import * as Clipboard from "expo-clipboard";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, RefreshControl, ScrollView, Share, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle, Path } from "react-native-svg";

import { referralLink, referralOfferCopy, shareMessageWith } from "@/features/referral/model";

import { useCustomerReferral, useReferralAttributions } from "../queries";

export function ReferralScreen({ embedded = false }: { embedded?: boolean } = {}) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const referralQuery = useCustomerReferral();
  const attributionsQuery = useReferralAttributions();

  const [copied, setCopied] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([referralQuery.refetch(), attributionsQuery.refetch()]);
    setRefreshing(false);
  };

  // Everything on the share card is the server's: the customer's own code, the link the web
  // credits (`/signup?ref=`), the server's share message, and the published program's amounts.
  const summary = referralQuery.data;
  const referralCode = summary?.code ?? "";
  const shareLink = referralCode ? referralLink(webBaseUrl(), referralCode) : "";
  const shareMessage = summary ? shareMessageWith(summary.share_message, summary.share_url, shareLink) : "";
  const offer = referralOfferCopy(summary?.active_program);

  const copyToClipboard = async () => {
    await Clipboard.setStringAsync(shareLink);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const handleShare = async () => {
    try {
      await Share.share({
        message: shareMessage,
        url: shareLink,
        title: "Join V Solve Hub",
      });
    } catch {
      // User cancelled or share failed
    }
  };

  const content = referralQuery.isPending ? (
    <View className="py-12 items-center justify-center">
      <Spinner size="sm" />
      <Text className="mt-2 text-sm text-text-muted">Loading your referral program…</Text>
    </View>
  ) : referralQuery.isError ? (
    <ErrorState
      title="Could not load referral details"
      message={referralQuery.error ? describeError(referralQuery.error, "read").message : "Please try again"}
      actionLabel="Try again"
      onAction={() => void referralQuery.refetch()}
    />
  ) : (
    <>
          {/* Share Hero Card */}
          <View className="overflow-hidden rounded-2xl bg-[#0B162C] p-5 shadow-sm">
            <Text className="text-xs font-bold uppercase tracking-wider text-text-muted">
              Invite Friends & Earn
            </Text>
            <Text className="mt-1 text-2xl font-extrabold text-white">{offer.headline}</Text>
            <Text className="mt-1 text-xs text-text-muted leading-relaxed">{offer.sentence}</Text>

            {/* Code Box */}
            <View className="mt-4 flex-row items-center justify-between rounded-xl border border-white/20 bg-white/10 px-4 py-3">
              <View>
                <Text className="text-xs font-medium text-text-muted">YOUR REFERRAL CODE</Text>
                <Text className="text-lg font-mono font-bold tracking-widest text-action-strong">
                  {referralCode}
                </Text>
              </View>
              <Pressable
                onPress={copyToClipboard}
                className="rounded-lg bg-white px-3 py-1.5 active:bg-surface-sunken"
              >
                <Text className="text-xs font-bold text-[#0B162C]">
                  {copied ? "Copied! ✓" : "Copy"}
                </Text>
              </Pressable>
            </View>

            {/* Share CTA */}
            <Button
              onPress={handleShare}
              className="mt-4 bg-action"
            >
              Share with friends
            </Button>
          </View>

          {/* Program Stats */}
          <View className="flex-row gap-3">
            <View className="flex-1 rounded-2xl border border-line bg-white p-4 shadow-xs">
              <Text className="text-xs text-text-muted">Friends Invited</Text>
              <Text className="mt-1 text-2xl font-extrabold text-navy-900">
                {summary?.invited_count ?? 0}
              </Text>
            </View>
            <View className="flex-1 rounded-2xl border border-line bg-white p-4 shadow-xs">
              <Text className="text-xs text-text-muted">Earned Rewards</Text>
              <Text className="mt-1 text-2xl font-extrabold text-success-text">
                {formatMoney(summary?.total_earned_paise ?? 0)}
              </Text>
            </View>
          </View>

          {/* Invited Friends / Attributions */}
          <View className="rounded-2xl border border-line bg-white p-4 shadow-xs">
            <Text className="text-base font-bold text-navy-900">Friends invited</Text>
            {attributionsQuery.isPending ? (
              <View className="py-6 items-center">
                <Spinner size="sm" />
              </View>
            ) : attributionsQuery.data && attributionsQuery.data.length > 0 ? (
              <View className="mt-3 divide-y divide-surface-sunken">
                {attributionsQuery.data.map((item) => (
                  <View key={item.id} className="flex-row items-center justify-between py-3">
                    <View className="flex-1 min-w-0 pr-2">
                      <Text className="text-sm font-semibold text-navy-900">
                        {item.referee_display || "Invited friend"}
                      </Text>
                      <Text className="text-xs text-text-muted mt-0.5">
                        {new Date(item.attributed_at).toLocaleDateString("en-IN", {
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                        })}
                      </Text>
                    </View>
                    <View className="rounded-full bg-success-surface px-2.5 py-0.5 border border-success-line">
                      <Text className="text-xs font-bold text-success-text">
                        {item.status.replace("_", " ")}
                      </Text>
                    </View>
                  </View>
                ))}
              </View>
            ) : (
              <View className="py-8 items-center justify-center">
                <Svg viewBox="0 0 24 24" width={32} height={32} fill="none" stroke={COLOR_TOKENS.textMuted} strokeWidth={1.5}>
                  <Path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                  <Circle cx={9} cy={7} r={4} />
                  <Path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                  <Path d="M16 3.13a4 4 0 0 1 0 7.75" />
                </Svg>
                <Text className="mt-2 text-sm text-text-muted">No referrals yet</Text>
                <Text className="text-xs text-text-muted">Share your code to earn wallet cash and coins!</Text>
              </View>
            )}
          </View>
        </>
      );

  if (embedded) {
    return <View className="gap-5">{content}</View>;
  }

  return (
    <View className="flex-1 bg-warm-50" style={{ paddingTop: Math.max(insets.top, 20) }}>
      <AppHeader
        title="Refer & Earn"
        subtitle="Invite friends to earn rewards"
        backLabel="Back to Profile"
        onBack={() => {
          if (router.canGoBack()) {
            router.back();
          } else {
            router.push("/account");
          }
        }}
      />
      <ScrollView
        className="flex-1 bg-warm-50"
        contentContainerClassName="px-4 pb-24 pt-2 gap-4"
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[COLOR_TOKENS.action]} tintColor={COLOR_TOKENS.action} />
        }
      >
        {content}
      </ScrollView>
    </View>
  );
}
