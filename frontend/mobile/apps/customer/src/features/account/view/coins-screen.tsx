import { describeError } from "@vsolve/query/native";
import { AppHeader, COLOR_TOKENS, ErrorState, Spinner, Text } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { useState } from "react";
import { RefreshControl, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle, Path } from "react-native-svg";

import { useCoinTransactions, useCustomerCoins } from "../queries";

export function CoinsScreen({ embedded = false }: { embedded?: boolean } = {}) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const coinsQuery = useCustomerCoins();
  const txnsQuery = useCoinTransactions();
  const [refreshing, setRefreshing] = useState(false);

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([coinsQuery.refetch(), txnsQuery.refetch()]);
    setRefreshing(false);
  };

  const summary = coinsQuery.data;

  const content = coinsQuery.isPending ? (
    <View className="py-12 items-center justify-center">
      <Spinner size="sm" />
      <Text className="mt-2 text-sm text-text-muted">Loading your V Coins…</Text>
    </View>
  ) : coinsQuery.isError ? (
    <ErrorState
      title="Could not load V Coins"
      message={coinsQuery.error ? describeError(coinsQuery.error, "read").message : "Please try again"}
      actionLabel="Try again"
      onAction={() => void coinsQuery.refetch()}
    />
  ) : (
    <>
          {/* Balance Hero Card */}
          <View className="overflow-hidden rounded-2xl bg-[#0B162C] p-5 shadow-sm">
            <View className="flex-row items-center justify-between">
              <View>
                <Text className="text-xs font-bold uppercase tracking-wider text-text-muted">
                  SPENDABLE V COINS
                </Text>
                <Text className="mt-1 text-3xl font-extrabold text-white">
                  {(summary?.spendable_coins ?? 0).toLocaleString("en-IN")} <Text className="text-lg font-bold text-action-strong">Coins</Text>
                </Text>
              </View>
              <View className="size-12 items-center justify-center rounded-xl bg-action/20 border border-action/40">
                <Svg viewBox="0 0 24 24" width={24} height={24} fill="none" stroke={COLOR_TOKENS.actionStrong} strokeWidth={2}>
                  <Circle cx={12} cy={12} r={9} />
                  <Path d="m8.5 8.5 3.5 7 3.5-7" />
                </Svg>
              </View>
            </View>

            <View className="mt-4 grid grid-cols-2 flex-row gap-2 border-t border-white/10 pt-3">
              <View className="flex-1">
                <Text className="text-xs text-text-muted">Pending</Text>
                <Text className="text-sm font-bold text-action-text">
                  {(summary?.pending_coins ?? 0).toLocaleString("en-IN")}
                </Text>
              </View>
              <View className="flex-1">
                <Text className="text-xs text-text-muted">Expiring soon</Text>
                <Text className="text-sm font-bold text-action-strong">
                  {(summary?.expiring_soon_coins ?? 0).toLocaleString("en-IN")}
                </Text>
              </View>
              <View className="flex-1">
                <Text className="text-xs text-text-muted">Locked</Text>
                <Text className="text-sm font-bold text-text-muted">
                  {(summary?.locked_coins ?? 0).toLocaleString("en-IN")}
                </Text>
              </View>
            </View>
          </View>

          {/* How V Coins Work */}
          <View className="rounded-2xl border border-line bg-white p-4 shadow-xs gap-3">
            <Text className="text-base font-bold text-navy-900">How V Coins work</Text>

            <View className="flex-row items-start gap-3">
              <View className="size-8 items-center justify-center rounded-lg bg-action-surface shrink-0 mt-0.5">
                <Text className="text-xs font-bold text-action-strong">1</Text>
              </View>
              <View className="flex-1">
                <Text className="text-sm font-semibold text-navy-900">Earn on completed bookings</Text>
                <Text className="text-xs text-text-muted mt-0.5">Get 5% back in V Coins automatically whenever your booking is finished.</Text>
              </View>
            </View>

            <View className="flex-row items-start gap-3">
              <View className="size-8 items-center justify-center rounded-lg bg-action-surface shrink-0 mt-0.5">
                <Text className="text-xs font-bold text-action-strong">2</Text>
              </View>
              <View className="flex-1">
                <Text className="text-sm font-semibold text-navy-900">Redeem 1:1 for instant discounts</Text>
                <Text className="text-xs text-text-muted mt-0.5">1 V Coin = ₹1 discount. Use coins right at the checkout screen.</Text>
              </View>
            </View>

            <View className="flex-row items-start gap-3">
              <View className="size-8 items-center justify-center rounded-lg bg-action-surface shrink-0 mt-0.5">
                <Text className="text-xs font-bold text-action-strong">3</Text>
              </View>
              <View className="flex-1">
                <Text className="text-sm font-semibold text-navy-900">Never expire while active</Text>
                <Text className="text-xs text-text-muted mt-0.5">Keep your account active with at least one booking every 180 days.</Text>
              </View>
            </View>
          </View>

          {/* Coins Transactions */}
          <View className="rounded-2xl border border-line bg-white p-4 shadow-xs">
            <Text className="text-base font-bold text-navy-900">Coin activity</Text>
            {txnsQuery.isPending ? (
              <View className="py-6 items-center">
                <Spinner size="sm" />
              </View>
            ) : txnsQuery.data && txnsQuery.data.length > 0 ? (
              <View className="mt-3 divide-y divide-surface-sunken">
                {txnsQuery.data.map((txn) => {
                  // The server signs every amount (spent, expired, removed are negative).
                  const isEarned = txn.amount > 0;
                  // A hold that was given back keeps its negative amount but took nothing: no sign.
                  const returned = txn.kind === "RESERVE" && txn.status === "RELEASED";
                  const formattedDate = new Date(txn.created_at).toLocaleDateString("en-IN", {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                  });
                  return (
                    <View key={txn.id} className="flex-row items-center justify-between py-3">
                      <View className="flex-1 min-w-0 pr-2">
                        {/* `description` is written for the customer; `notes` is for Operations. */}
                        <Text className="text-sm font-semibold text-navy-900">{txn.description}</Text>
                        <Text className="text-xs text-text-muted mt-0.5">{formattedDate}</Text>
                      </View>
                      <Text
                        className={`text-base font-bold ${
                          returned ? "text-text-secondary" : isEarned ? "text-success-text" : "text-action-strong"
                        }`}
                      >
                        {returned ? "" : isEarned ? "+" : "-"}{Math.abs(txn.amount).toLocaleString("en-IN")} Coins
                      </Text>
                    </View>
                  );
                })}
              </View>
            ) : (
              <View className="py-8 items-center justify-center">
                <Svg viewBox="0 0 24 24" width={32} height={32} fill="none" stroke={COLOR_TOKENS.textMuted} strokeWidth={1.5}>
                  <Circle cx={12} cy={12} r={9} />
                </Svg>
                <Text className="mt-2 text-sm text-text-muted">No coin transactions yet</Text>
                <Text className="text-xs text-text-muted">Complete a service booking to start earning V Coins.</Text>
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
        title="V Coins"
        subtitle="Earn, redeem & gifting"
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
