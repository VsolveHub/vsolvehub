import { useCompleteOrOpenCheckout } from "@vsolve/mobile-core";
import { describeError } from "@vsolve/query/native";
import {
  Badge,
  COLOR_TOKENS,
  Button,
  ErrorState,
  Spinner,
  Text,
  formatMoney,
  useToast,
} from "@vsolve/mobile-ui";
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Gift,
  Lock,
  RefreshCcw,
  ShieldCheck,
  Wallet as WalletIcon,
} from "lucide-react-native";
import { useState } from "react";
import { TextInput, View } from "react-native";

import {
  useInitiateWalletTopUp,
  useWallet,
  useWalletTransactions,
  type WalletAccount,
  type WalletTransaction,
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
 * The wallet, the website's screen (`features/wallet/view/*`): the balance card, "Add money",
 * and the transaction history, in the website's words and with its top-up limits and checks.
 */
export function WalletScreen({ embedded = false }: { embedded?: boolean } = {}) {
  const walletQuery = useWallet();
  const txnsQuery = useWalletTransactions();
  const [refreshing, setRefreshing] = useState(false);

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([walletQuery.refetch(), txnsQuery.refetch()]);
    setRefreshing(false);
  };

  const content = walletQuery.isLoading ? (
    <View className="min-h-[300px] flex-row items-center justify-center gap-2">
      <Spinner size="md" />
      <Text className="text-sm text-text-secondary">Loading your wallet…</Text>
    </View>
  ) : walletQuery.isError || !walletQuery.data ? (
    <ErrorState
      title="Could not load wallet"
      message={
        walletQuery.error
          ? describeError(walletQuery.error, "read").message
          : "We encountered an issue checking your prepaid balance. Please try again."
      }
      actionLabel="Retry"
      onAction={() => void walletQuery.refetch()}
    />
  ) : (
    <View className="gap-6">
      <WelcomeRewardBanner />
      <WalletHeroCard wallet={walletQuery.data} />
      <WalletTopUpForm wallet={walletQuery.data} onToppedUp={() => void onRefresh()} />
      <WalletTransactionList transactions={txnsQuery.items} />
      <LoadMoreButton
        hasMore={txnsQuery.hasMore}
        loading={txnsQuery.loadingMore}
        onLoadMore={txnsQuery.loadMore}
        label="Show older transactions"
      />
    </View>
  );

  const section = (
    <AccountSection
      title="Vsolve Wallet"
      description="Prepaid balance for instant, 1-click booking checkouts and automated refunds."
      collapseHeaderOnMobile
    >
      {content}
    </AccountSection>
  );

  if (embedded) return section;
  return (
    <AccountPageShell activeTab="wallet" onRefresh={onRefresh} refreshing={refreshing}>
      {section}
    </AccountPageShell>
  );
}

function WalletHeroCard({ wallet }: { wallet: WalletAccount }) {
  const hasReserved = wallet.reserved_paise > 0;
  return (
    <AccountCard className="p-6 md:p-8">
      <View className="gap-6 sm:flex-row sm:items-center sm:justify-between">
        <View>
          <View className="flex-row items-center gap-2">
            <View className="size-9 items-center justify-center rounded-xl bg-orange-50">
              <WalletIcon size={20} color={SITE_COLORS.accent} />
            </View>
            <Text className="text-xs font-bold uppercase tracking-wider text-text-muted">Prepaid Vsolve Balance</Text>
          </View>

          <View className="mt-3 flex-row flex-wrap items-baseline gap-2">
            <Text className="text-3xl font-extrabold tracking-tight text-navy-900 md:text-4xl">
              {formatMoney(wallet.available_balance_paise)}
            </Text>
            <Text className="text-xs font-medium text-text-secondary">Available to spend</Text>
          </View>

          {hasReserved ? (
            <View className="mt-2.5 flex-row items-center gap-1.5">
              <Lock size={14} color={SITE_COLORS.coin} />
              <Text className="flex-1 text-xs text-text-muted">
                {formatMoney(wallet.reserved_paise)} temporarily held for in-progress orders
              </Text>
            </View>
          ) : null}
        </View>

        <View className="gap-2 rounded-xl border border-site-edge bg-site-page p-3.5 sm:max-w-xs">
          <View className="flex-row items-center gap-1.5">
            <ShieldCheck size={16} color={COLOR_TOKENS.settingsDocuments} />
            <Text className="text-xs font-semibold text-navy-900">1-Click Fast Checkout</Text>
          </View>
          <Text className="text-xs leading-relaxed text-text-secondary">
            Spend this prepaid balance on bookings. It cannot be withdrawn as cash.
          </Text>
          <View className="flex-row items-center gap-2 pt-1">
            <Badge tone="neutral">Spend only</Badge>
            <Badge tone="neutral">No cash-out</Badge>
          </View>
        </View>
      </View>
    </AccountCard>
  );
}

function policyLimit(policy: Record<string, number> | undefined, key: string): number | null {
  const value = policy?.[key];
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

function WalletTopUpForm({ wallet, onToppedUp }: { wallet: WalletAccount; onToppedUp: () => void }) {
  const policy = wallet.top_up_policy as Record<string, number> | undefined;
  const minPaise = policyLimit(policy, "min_top_up_paise");
  const maxPaise = policyLimit(policy, "max_top_up_paise");
  const limitsPublished = minPaise != null && maxPaise != null && minPaise <= maxPaise;

  const toast = useToast();
  const completeOrOpenCheckout = useCompleteOrOpenCheckout();
  const topUpMutation = useInitiateWalletTopUp();
  const [amountPaise, setAmountPaise] = useState<number | null>(null);
  const [customInput, setCustomInput] = useState("");
  const [createdAttempt, setCreatedAttempt] = useState<{ id: string; amountPaise: number } | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isHandingOff, setIsHandingOff] = useState(false);

  const handleCustomChange = (val: string) => {
    setCustomInput(val);
    const num = Number(val);
    if (Number.isFinite(num) && num > 0) {
      setAmountPaise(Math.round(num * 100));
      setErrorMessage(null);
      return;
    }
    setAmountPaise(null);
  };

  const finishCheckout = async (attempt: { id: string; amountPaise: number }) => {
    setIsHandingOff(true);
    setErrorMessage(null);
    try {
      const result = await completeOrOpenCheckout(attempt.id);
      setCreatedAttempt(attempt);
      if (result.mode === "pending") {
        toast.notify("Top-up started. Payment is still preparing — try again in a moment.");
      } else {
        toast.notify("Payment submitted. Waiting for Razorpay capture to credit your wallet.");
        onToppedUp();
      }
    } catch (err) {
      setCreatedAttempt(attempt);
      setErrorMessage(err instanceof Error ? err.message : "Could not open payment");
    } finally {
      setIsHandingOff(false);
    }
  };

  const handleSubmit = () => {
    setErrorMessage(null);
    if (!limitsPublished || minPaise == null || maxPaise == null) {
      setErrorMessage("Top-up limits are not published yet.");
      return;
    }
    if (amountPaise == null) {
      setErrorMessage("Enter an amount to add.");
      return;
    }
    if (amountPaise < minPaise) {
      setErrorMessage(`Minimum top-up amount is ${formatMoney(minPaise)}`);
      return;
    }
    if (amountPaise > maxPaise) {
      setErrorMessage(`Maximum top-up limit is ${formatMoney(maxPaise)}`);
      return;
    }
    topUpMutation.mutate(
      { amount_paise: amountPaise },
      {
        onSuccess: (data) => void finishCheckout({ id: data.payment_attempt_id, amountPaise: data.amount_paise }),
        onError: (err: unknown) => setErrorMessage(err instanceof Error ? err.message : "Failed to initiate top-up"),
      },
    );
  };

  return (
    <AccountCard className="p-6 md:p-8">
      <View className="border-b border-site-edge pb-4">
        <Text className="text-lg font-bold text-navy-900">Add money</Text>
        <Text className="text-xs text-text-secondary">Prepaid balance for bookings only. It cannot be withdrawn.</Text>
        {limitsPublished ? (
          <Text className="mt-1 text-xs text-text-secondary">
            Min {formatMoney(minPaise)} • Max {formatMoney(maxPaise)} per add
          </Text>
        ) : (
          <Text className="mt-1 text-xs text-amber-800">
            Top-up limits are not published yet. Add money once Operations publishes them.
          </Text>
        )}
      </View>

      {createdAttempt ? (
        <View className="mt-6 rounded-xl border border-emerald-200 bg-emerald-50/50 p-5">
          <View className="flex-row items-start gap-3">
            <View className="mt-0.5">
              <CheckCircle2 size={20} color={COLOR_TOKENS.settingsDocuments} />
            </View>
            <View className="min-w-0 flex-1">
              <Text className="text-sm font-bold text-emerald-900">
                Razorpay checkout: {formatMoney(createdAttempt.amountPaise)}
              </Text>
              <Text className="mt-1 text-xs text-emerald-800">
                Finish this top-up in Razorpay. The balance updates when the payment is captured.
              </Text>
              {errorMessage ? <Text className="mt-2 text-xs font-medium text-rose-600">{errorMessage}</Text> : null}
              <View className="mt-4 flex-row flex-wrap gap-2">
                <Button
                  variant="primary"
                  size="sm"
                  className="h-9"
                  disabled={isHandingOff}
                  loading={isHandingOff}
                  loadingLabel="Opening…"
                  onPress={() => void finishCheckout(createdAttempt)}
                >
                  Open Razorpay again
                </Button>
                <Button variant="outline" size="sm" className="h-9" onPress={() => setCreatedAttempt(null)}>
                  Close
                </Button>
              </View>
            </View>
          </View>
        </View>
      ) : (
        <View className="mt-6 gap-5">
          <View>
            <Text className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-text-muted">Amount (₹)</Text>
            <View className="justify-center">
              <Text className="absolute left-3.5 z-10 text-base font-bold text-navy-900">₹</Text>
              <TextInput
                value={customInput}
                onChangeText={handleCustomChange}
                keyboardType="numeric"
                editable={limitsPublished}
                accessibilityLabel="Amount in rupees"
                placeholder={limitsPublished && minPaise != null ? String(minPaise / 100) : ""}
                placeholderTextColor={COLOR_TOKENS.textMuted}
                className={`min-h-11 rounded-xl border border-line py-2.5 pl-8 pr-4 text-sm font-bold text-navy-900 ${
                  limitsPublished ? "bg-white" : "bg-site-page"
                }`}
              />
            </View>
          </View>

          {errorMessage ? <Text className="text-xs font-medium text-rose-600">{errorMessage}</Text> : null}

          <View className="pt-2">
            <Button
              variant="primary"
              className="w-full rounded-xl bg-site-accent py-3"
              disabled={!limitsPublished || amountPaise == null || topUpMutation.isPending || isHandingOff}
              onPress={handleSubmit}
            >
              {topUpMutation.isPending || isHandingOff
                ? "Opening payment…"
                : amountPaise != null
                  ? `Add ${formatMoney(amountPaise)}`
                  : "Add money"}
            </Button>
          </View>
        </View>
      )}
    </AccountCard>
  );
}

function txnMeta(kind: WalletTransaction["kind"]) {
  switch (kind) {
    case "TOP_UP":
      return { label: "Wallet Top-Up", Icon: ArrowDownLeft, isCredit: true };
    case "CHECKOUT_DEBIT":
      return { label: "Booking Payment", Icon: ArrowUpRight, isCredit: false };
    case "CHECKOUT_RELEASE":
      return { label: "Hold Released", Icon: RefreshCcw, isCredit: true };
    case "REFUND_CREDIT":
      return { label: "Booking Refund", Icon: ArrowDownLeft, isCredit: true };
    case "REFERRAL_CREDIT":
      return { label: "Referral Reward", Icon: Gift, isCredit: true };
    case "ADJUSTMENT":
    default:
      return { label: "Adjustment", Icon: WalletIcon, isCredit: true };
  }
}

function WalletTransactionList({ transactions }: { transactions: WalletTransaction[] }) {
  if (transactions.length === 0) {
    return (
      <EmptyCard
        icon={<Clock size={24} color={SITE_COLORS.icon} />}
        title="No transactions yet"
        message="Your wallet top-ups, referral bonuses, and booking payments will be tracked here."
      />
    );
  }

  return (
    <AccountCard>
      <View className="border-b border-site-edge px-6 py-4">
        <Text className="text-base font-bold text-navy-900">Transaction History</Text>
      </View>
      <View>
        {transactions.map((txn, index) => {
          const meta = txnMeta(txn.kind);
          return (
            <View
              key={txn.id}
              className={`flex-row items-center justify-between gap-3 px-6 py-4 ${
                index > 0 ? "border-t border-site-edge" : ""
              }`}
            >
              <View className="min-w-0 flex-1 flex-row items-center gap-3.5">
                <View
                  className={`size-9 shrink-0 items-center justify-center rounded-xl ${
                    meta.isCredit ? "bg-emerald-50" : "bg-slate-100"
                  }`}
                >
                  <meta.Icon size={18} color={meta.isCredit ? COLOR_TOKENS.settingsDocuments : SITE_COLORS["icon-strong"]} />
                </View>
                <View className="min-w-0 flex-1">
                  <View className="flex-row flex-wrap items-center gap-2">
                    <Text className="text-sm font-semibold text-navy-900">{meta.label}</Text>
                    {txn.status ? (
                      <Badge tone={txn.status === "CAPTURED" ? "success" : txn.status === "RESERVED" ? "warning" : "neutral"}>
                        {txn.status === "CAPTURED" ? "Captured" : txn.status}
                      </Badge>
                    ) : null}
                  </View>
                  <Text className="mt-0.5 text-xs text-text-muted">{formatDate(txn.created_at)}</Text>
                </View>
              </View>
              <View className="max-w-[140px] items-end">
                <Text className={`text-sm font-bold ${meta.isCredit ? "text-emerald-700" : "text-navy-900"}`}>
                  {meta.isCredit ? "+" : "-"}
                  {formatMoney(txn.amount_paise)}
                </Text>
                {txn.notes ? (
                  <Text numberOfLines={1} className="text-[11px] text-text-muted">
                    {txn.notes}
                  </Text>
                ) : null}
              </View>
            </View>
          );
        })}
      </View>
      <Text className="border-t border-line bg-surface px-6 py-3 text-xs text-text-secondary">
        Wallet share refunds return here. Burned coins do not.
      </Text>
    </AccountCard>
  );
}
