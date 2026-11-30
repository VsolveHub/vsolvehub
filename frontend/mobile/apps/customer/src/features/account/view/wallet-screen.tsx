import { useCompleteOrOpenCheckout } from "@vsolve/mobile-core";
import { describeError } from "@vsolve/query/native";
import { AppHeader, COLOR_TOKENS, Button, ErrorState, Input, Spinner, Text } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";

import { useInitiateWalletTopUp, useWallet, useWalletTransactions } from "../queries";

const QUICK_AMOUNTS = [100, 250, 500, 1000, 2000];

export function WalletScreen({ embedded = false }: { embedded?: boolean } = {}) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const walletQuery = useWallet();
  const txnsQuery = useWalletTransactions();
  const topUp = useInitiateWalletTopUp();
  const completeOrOpenCheckout = useCompleteOrOpenCheckout();

  const [customAmount, setCustomAmount] = useState("500");
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isHandingOff, setIsHandingOff] = useState(false);
  const [handoffError, setHandoffError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([walletQuery.refetch(), txnsQuery.refetch()]);
    setRefreshing(false);
  };

  /**
   * Same as the web: create the top-up, open Razorpay, and say what is true afterwards. The
   * wallet is credited only when Razorpay confirms the capture, so a closed checkout is never
   * reported as money added.
   */
  const handleTopUp = async (amountPaise: number) => {
    setSuccessMessage(null);
    setHandoffError(null);
    let attemptId: string;
    try {
      attemptId = (await topUp.mutateAsync({ amount_paise: amountPaise })).payment_attempt_id;
    } catch {
      return; // `topUp.error` is shown below.
    }
    setIsHandingOff(true);
    try {
      const result = await completeOrOpenCheckout(attemptId);
      setSuccessMessage(
        result.mode === "pending"
          ? "Top-up started. Payment is still preparing — try again in a moment."
          : "Payment submitted. Your wallet updates once Razorpay confirms it.",
      );
      await Promise.all([walletQuery.refetch(), txnsQuery.refetch()]);
    } catch (error) {
      setHandoffError(error instanceof Error ? error.message : "Could not open payment.");
    } finally {
      setIsHandingOff(false);
    }
  };

  const amountNumber = Math.max(0, parseInt(customAmount, 10) || 0);

  const content = walletQuery.isPending ? (
    <View className="py-12 items-center justify-center">
      <Spinner size="sm" />
      <Text className="mt-2 text-sm text-text-muted">Loading your wallet…</Text>
    </View>
  ) : walletQuery.isError ? (
    <ErrorState
      title="Could not load wallet"
      message={walletQuery.error ? describeError(walletQuery.error, "read").message : "Please try again"}
      actionLabel="Try again"
      onAction={() => void walletQuery.refetch()}
    />
  ) : (
    <>
          {/* Balance Hero Card */}
          <View className="overflow-hidden rounded-2xl bg-[#0B162C] p-5 shadow-sm">
            <View className="flex-row items-center justify-between">
              <View>
                <Text className="text-xs font-bold uppercase tracking-wider text-text-muted">
                  AVAILABLE BALANCE
                </Text>
                <Text className="mt-1 text-3xl font-extrabold text-white">
                  ₹{((walletQuery.data?.available_balance_paise ?? 0) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                </Text>
              </View>
              <View className="size-12 items-center justify-center rounded-xl bg-action/20 border border-action/40">
                <Svg viewBox="0 0 24 24" width={24} height={24} fill="none" stroke={COLOR_TOKENS.actionStrong} strokeWidth={2}>
                  <Path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1" />
                  <Path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4" />
                </Svg>
              </View>
            </View>

            <View className="mt-4 flex-row items-center justify-between border-t border-white/10 pt-3">
              <Text className="text-xs text-text-muted">
                Total balance: ₹{((walletQuery.data?.balance_paise ?? 0) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
              </Text>
              <Text className="text-xs text-text-muted">
                Reserved: ₹{((walletQuery.data?.reserved_paise ?? 0) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
              </Text>
            </View>
          </View>

          {/* Top Up Section */}
          <View className="rounded-2xl border border-line bg-white p-4 shadow-xs">
            <Text className="text-base font-bold text-navy-900">Top up wallet</Text>
            <Text className="mt-0.5 text-xs text-text-muted">Add funds for instant 1-click checkout and automated refunds.</Text>

            {/* Quick Chips */}
            <View className="mt-3 flex-row flex-wrap gap-2">
              {QUICK_AMOUNTS.map((amt) => (
                <Pressable
                  key={amt}
                  onPress={() => setCustomAmount(amt.toString())}
                  className={`rounded-xl border px-3.5 py-1.5 ${
                    amountNumber === amt
                      ? "border-action bg-action/10"
                      : "border-line bg-warm-50 active:bg-surface-sunken"
                  }`}
                >
                  <Text className={`text-xs font-bold ${amountNumber === amt ? "text-action-strong" : "text-navy-900"}`}>
                    +₹{amt}
                  </Text>
                </Pressable>
              ))}
            </View>

            <View className="mt-3.5 flex-row items-center gap-2">
              <View className="flex-1">
                <Input
                  value={customAmount}
                  onChangeText={setCustomAmount}
                  placeholder="Amount in ₹"
                  keyboardType="numeric"
                />
              </View>
              <Button
                loading={topUp.isPending || isHandingOff}
                loadingLabel="Opening payment"
                disabled={amountNumber <= 0 || topUp.isPending || isHandingOff}
                onPress={() => void handleTopUp(amountNumber * 100)}
                className="bg-action px-5"
              >
                Top up
              </Button>
            </View>

            {successMessage ? (
              <View className="mt-3 rounded-xl bg-success-surface border border-success-line p-2.5">
                <Text className="text-xs font-semibold text-success-text">{successMessage}</Text>
              </View>
            ) : null}

            {handoffError ? (
              <View className="mt-3 rounded-xl bg-danger-surface border border-danger-line p-2.5">
                <Text className="text-xs font-semibold text-danger-text">{handoffError}</Text>
              </View>
            ) : null}

            {topUp.isError ? (
              <View className="mt-3 rounded-xl bg-danger-surface border border-danger-line p-2.5">
                <Text className="text-xs font-semibold text-danger-text">{describeError(topUp.error, "mutation").message}</Text>
              </View>
            ) : null}
          </View>

          {/* Transactions List */}
          <View className="rounded-2xl border border-line bg-white p-4 shadow-xs">
            <Text className="text-base font-bold text-navy-900">Recent transactions</Text>
            {txnsQuery.isPending ? (
              <View className="py-6 items-center">
                <Spinner size="sm" />
              </View>
            ) : txnsQuery.data && txnsQuery.data.length > 0 ? (
              <View className="mt-3 divide-y divide-surface-sunken">
                {txnsQuery.data.map((txn) => {
                  const isCredit = txn.kind === "TOP_UP" || txn.kind === "REFUND" || txn.kind === "CASHBACK";
                  const formattedDate = new Date(txn.created_at).toLocaleDateString("en-IN", {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  });
                  return (
                    <View key={txn.id} className="flex-row items-center justify-between py-3">
                      <View className="flex-1 min-w-0 pr-2">
                        <Text className="text-sm font-semibold text-navy-900">{txn.kind.replace("_", " ")}</Text>
                        <Text className="text-xs text-text-muted mt-0.5">{formattedDate}</Text>
                        {txn.idempotency_key ? (
                          <Text className="text-xs text-text-muted font-mono mt-0.5">
                            Ref: {txn.idempotency_key}
                          </Text>
                        ) : null}
                      </View>
                      <Text className={`text-base font-bold ${isCredit ? "text-success-text" : "text-navy-900"}`}>
                        {isCredit ? "+" : "-"}₹{(txn.amount_paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                      </Text>
                    </View>
                  );
                })}
              </View>
            ) : (
              <View className="py-8 items-center justify-center">
                <Svg viewBox="0 0 24 24" width={32} height={32} fill="none" stroke={COLOR_TOKENS.textMuted} strokeWidth={1.5}>
                  <Path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                </Svg>
                <Text className="mt-2 text-sm text-text-muted">No transactions yet</Text>
                <Text className="text-xs text-text-muted">Your top-ups and payments will appear here.</Text>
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
        title="Wallet"
        subtitle="Transactions & top-ups"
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
