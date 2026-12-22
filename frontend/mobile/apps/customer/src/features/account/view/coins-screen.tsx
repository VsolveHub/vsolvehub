import { describeError } from "@vsolve/query/native";
import { Button, COLOR_TOKENS, ErrorState, FluidTextInput, formatMoney, Spinner, Text } from "@vsolve/mobile-ui";
import {
  AlertCircle,
  ArrowUpRight,
  Clock,
  Coins as CoinsIcon,
  HelpCircle,
  Lock,
  Sparkles,
} from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";

import {
  useCoinBurnPreview,
  useCoinTransactions,
  useCustomerCoins,
  type CoinTransaction,
  type CustomerCoinsSummary,
} from "../queries";
import {
  AccountCard,
  CardHeading,
  EmptyCard,
  LoadMoreButton,
  WelcomeRewardBanner,
  formatDate,
} from "./account-kit";
import { AccountPageShell, AccountSection } from "./account-page-shell";
import { SITE_COLORS } from "@/lib/site-colors";

/**
 * V Coins, the website's screen (`features/coins/view/*`): the buckets card, "How V Coins Work",
 * the checkout savings preview, and the activity list. Every figure and sentence is the
 * website's, taken from the live burn policy rather than written into the app.
 */
export function CoinsScreen({ embedded = false }: { embedded?: boolean } = {}) {
  const coinsQuery = useCustomerCoins();
  const txnsQuery = useCoinTransactions();
  const [refreshing, setRefreshing] = useState(false);

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([coinsQuery.refetch(), txnsQuery.refetch()]);
    setRefreshing(false);
  };

  const content = coinsQuery.isLoading ? (
    <View className="min-h-[300px] flex-row items-center justify-center gap-2">
      <Spinner size="md" />
      <Text className="text-sm text-text-secondary">Loading your V Coins…</Text>
    </View>
  ) : coinsQuery.isError || !coinsQuery.data ? (
    <ErrorState
      title="Could not load V Coins"
      message={
        coinsQuery.error
          ? describeError(coinsQuery.error, "read").message
          : "We had trouble loading your coins balances. Please try again."
      }
      actionLabel="Retry"
      onAction={() => void coinsQuery.refetch()}
    />
  ) : (
    <View className="gap-6">
      <WelcomeRewardBanner />
      <CoinsBucketsCard summary={coinsQuery.data} />
      <CoinsBurnExplainer summary={coinsQuery.data} />
      <CoinsTransactionList transactions={txnsQuery.items} />
      <LoadMoreButton
        hasMore={txnsQuery.hasMore}
        loading={txnsQuery.loadingMore}
        onLoadMore={txnsQuery.loadMore}
        label="Show older activity"
      />
    </View>
  );

  const section = (
    <AccountSection
      title="V Coins Rewards"
      description="Loyalty coins earned on completed bookings. Use V Coins on any payment for a discount."
      collapseHeaderOnMobile
    >
      {content}
    </AccountSection>
  );

  if (embedded) return section;
  return (
    <AccountPageShell activeTab="coins" onRefresh={onRefresh} refreshing={refreshing}>
      {section}
    </AccountPageShell>
  );
}

function unlockDate(value: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    timeZone: "Asia/Kolkata",
  }).format(new Date(value));
}

function BucketStat({
  icon,
  iconBg,
  count,
  label,
  description,
}: {
  icon: React.ReactNode;
  iconBg: string;
  count: number;
  label: string;
  description: string;
}) {
  return (
    <View className="flex-1 flex-row items-start gap-3 rounded-xl border border-site-edge bg-site-page p-3.5">
      <View className={`size-8 shrink-0 items-center justify-center rounded-lg ${iconBg}`}>{icon}</View>
      <View className="min-w-0 flex-1">
        <View className="flex-row items-center gap-1.5">
          <Text className="text-base font-bold text-navy-900">{count.toLocaleString("en-IN")}</Text>
          <Text className="text-xs font-medium text-text-muted">{label}</Text>
        </View>
        <Text className="mt-0.5 text-[11px] leading-tight text-text-secondary">{description}</Text>
      </View>
    </View>
  );
}

function CoinsBucketsCard({ summary }: { summary: CustomerCoinsSummary }) {
  const policy = summary.active_burn_policy;
  const coinValuePaise = policy?.coin_value_paise;
  const maxBurnPercent = policy?.max_burn_percent;
  const spendableRupeeValuePaise =
    typeof coinValuePaise === "number" ? summary.spendable_coins * coinValuePaise : null;

  return (
    <AccountCard className="p-6 md:p-8">
      <View className="gap-6 lg:flex-row lg:items-center lg:justify-between">
        <View>
          <View className="flex-row items-center gap-2">
            <View className="size-9 items-center justify-center rounded-xl bg-amber-50">
              <CoinsIcon size={20} color={SITE_COLORS.coin} />
            </View>
            <Text className="text-xs font-bold uppercase tracking-wider text-text-muted">Spendable V Coins</Text>
          </View>

          <View className="mt-3 flex-row flex-wrap items-baseline gap-x-2.5">
            <Text className="text-3xl font-extrabold tracking-tight text-navy-900 md:text-4xl">
              {summary.spendable_coins.toLocaleString("en-IN")}
            </Text>
            {spendableRupeeValuePaise != null ? (
              <Text className="text-sm font-semibold text-emerald-700">
                ≈ {formatMoney(spendableRupeeValuePaise)} discount
              </Text>
            ) : null}
          </View>
          <Text className="mt-1.5 text-xs text-text-secondary">
            {typeof maxBurnPercent === "number"
              ? `Use V Coins on any payment, up to ${maxBurnPercent}% of the amount.`
              : "Use V Coins on any payment."}
          </Text>
          {summary.spendable_coins === 0 &&
          summary.next_pending_coins > 0 &&
          summary.next_pending_available_at ? (
            <Text className="mt-1 text-xs text-text-muted">
              {summary.next_pending_coins.toLocaleString("en-IN")} V Coins unlock on{" "}
              {unlockDate(summary.next_pending_available_at)}
            </Text>
          ) : null}
        </View>

        <View className="gap-3 sm:flex-row lg:w-auto">
          <BucketStat
            icon={<Sparkles size={16} color={SITE_COLORS["coin-deep"]} />}
            iconBg="bg-amber-100/70"
            count={summary.pending_coins}
            label="Pending"
            description={
              summary.next_pending_available_at
                ? `Earned from a completed booking. Next coins usable on ${formatDate(summary.next_pending_available_at)}.`
                : "Coins from a completed booking become usable after a short waiting period."
            }
          />
          <BucketStat
            icon={<Lock size={16} color={SITE_COLORS.accent} />}
            iconBg="bg-orange-100/70"
            count={summary.locked_coins}
            label="Locked"
            description="Welcome or campaign coins. They unlock when you complete a booking."
          />
          <BucketStat
            icon={<AlertCircle size={16} color={SITE_COLORS["coin-deep"]} />}
            iconBg="bg-amber-100/70"
            count={summary.expiring_soon_coins}
            label="Expiring Soon"
            description="Expires within the next 30 days if unused."
          />
        </View>
      </View>
    </AccountCard>
  );
}

function RuleRow({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <View className="flex-row items-start gap-2.5">
      <View className="size-5 shrink-0 items-center justify-center rounded-full bg-orange-100">
        <Text className="text-[11px] font-bold text-site-accent">{n}</Text>
      </View>
      <Text className="min-w-0 flex-1 text-xs leading-relaxed text-text-secondary">{children}</Text>
    </View>
  );
}

function CoinsBurnExplainer({ summary }: { summary: CustomerCoinsSummary }) {
  const policy = summary.active_burn_policy;
  const [orderAmountRupees, setOrderAmountRupees] = useState("1000");
  const [previewResult, setPreviewResult] = useState<{
    applied_burn_coins: number;
    discount_paise: number;
    remaining_payable_paise: number;
  } | null>(null);
  const burnMutation = useCoinBurnPreview();

  const handleCalculatePreview = () => {
    const rupees = parseInt(orderAmountRupees, 10);
    if (isNaN(rupees) || rupees <= 0) return;
    burnMutation.mutate(
      { order_payable_paise: rupees * 100, requested_coins: summary.spendable_coins },
      { onSuccess: (data) => setPreviewResult(data) },
    );
  };

  return (
    <View className="gap-6 lg:flex-row">
      <AccountCard className="p-6 lg:flex-1">
        <CardHeading icon={<HelpCircle size={18} color={SITE_COLORS.accent} />} title="How V Coins Work" />
        <View className="mt-4 gap-3.5">
          <RuleRow n={1}>
            <Text className="text-xs font-bold text-navy-900">Earn with every booking:</Text> Earn coins on verified
            bookings and special seasonal promotions.
          </RuleRow>
          <RuleRow n={2}>
            <Text className="text-xs font-bold text-navy-900">Locked until completion:</Text> Granted coins become
            unlocked as soon as your booking is marked completed.
          </RuleRow>
          <RuleRow n={3}>
            <Text className="text-xs font-bold text-navy-900">Use on any payment:</Text>{" "}
            {typeof policy?.coin_value_paise === "number" && typeof policy?.max_burn_percent === "number"
              ? `1 V Coin = ₹${(policy.coin_value_paise / 100).toFixed(2)}. Up to ${policy.max_burn_percent}% of the amount, never on a deposit.`
              : "The published burn policy sets the coin value and the maximum share of a bill you can pay with coins."}
          </RuleRow>
        </View>
      </AccountCard>

      <AccountCard className="p-6 lg:flex-1">
        <CardHeading icon={<Sparkles size={18} color={SITE_COLORS["coin-bright"]} />} title="Checkout Savings Preview" />
        <View className="mt-4 gap-4">
          <View>
            <Text className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-text-muted">
              Enter Sample Booking Total (₹)
            </Text>
            <View className="justify-center">
              <Text className="absolute left-3 z-10 text-sm font-bold text-navy-900">₹</Text>
              <FluidTextInput
                value={orderAmountRupees}
                onChangeText={setOrderAmountRupees}
                keyboardType="numeric"
                accessibilityLabel="Enter sample booking total in rupees"
                className="min-h-10 rounded-xl border border-line bg-white py-2 pl-7 pr-3 text-sm font-bold text-navy-900"
                placeholderTextColor={COLOR_TOKENS.textMuted}
              />
            </View>
          </View>

          <Button
            variant="outline"
            className="h-9 w-full"
            loading={burnMutation.isPending}
            loadingLabel="Calculating..."
            disabled={summary.spendable_coins <= 0}
            onPress={handleCalculatePreview}
          >
            Preview My Coin Savings
          </Button>

          {burnMutation.isError ? (
            <Text className="text-xs text-danger-text">{describeError(burnMutation.error, "mutation").message}</Text>
          ) : null}

          {previewResult ? (
            <View className="rounded-xl border border-amber-200 bg-amber-50/50 p-3.5">
              <View className="flex-row items-center justify-between">
                <Text className="text-xs font-semibold text-amber-950">Coins applied:</Text>
                <Text className="text-xs font-bold text-amber-950">
                  {previewResult.applied_burn_coins.toLocaleString("en-IN")} coins
                </Text>
              </View>
              <View className="mt-1 flex-row items-center justify-between">
                <Text className="text-xs font-semibold text-emerald-700">You save:</Text>
                <Text className="text-xs font-bold text-emerald-700">-{formatMoney(previewResult.discount_paise)}</Text>
              </View>
              <View className="mt-2 flex-row items-center justify-between border-t border-amber-200/70 pt-2">
                <Text className="text-xs font-bold text-navy-900">Final payable:</Text>
                <Text className="text-xs font-bold text-navy-900">
                  {formatMoney(previewResult.remaining_payable_paise)}
                </Text>
              </View>
            </View>
          ) : null}
        </View>
      </AccountCard>
    </View>
  );
}

function txnMeta(kind: CoinTransaction["kind"]) {
  switch (kind) {
    case "EARN_PROMISE":
      return { label: "Coins Promised", Icon: Sparkles };
    case "UNLOCK":
      return { label: "Coins Unlocked", Icon: CoinsIcon };
    case "BURN":
      return { label: "Redeemed at Checkout", Icon: ArrowUpRight };
    case "RESERVE":
      return { label: "Held for Checkout", Icon: Clock };
    case "RELEASE":
      return { label: "Hold Released", Icon: CoinsIcon };
    case "RETURN":
      return { label: "Coins Returned", Icon: CoinsIcon };
    case "EXPIRE":
      return { label: "Expired", Icon: Clock };
    case "CANCEL":
      return { label: "Cancelled (booking refunded)", Icon: Clock };
    case "REVERSE":
      return { label: "Reward withdrawn", Icon: Clock };
    case "ADJUSTMENT":
    default:
      return { label: "Adjustment", Icon: Sparkles };
  }
}

function CoinsTransactionList({ transactions }: { transactions: CoinTransaction[] }) {
  if (transactions.length === 0) {
    return (
      <EmptyCard
        icon={<Clock size={24} color={SITE_COLORS.icon} />}
        title="No coins activity yet"
        message="Complete bookings and refer friends to earn V Coins. Your coin activity will appear here."
      />
    );
  }

  return (
    <AccountCard>
      <View className="border-b border-site-edge px-6 py-4">
        <Text className="text-base font-bold text-navy-900">Coins Activity History</Text>
      </View>
      <View>
        {transactions.map((txn, index) => {
          const meta = txnMeta(txn.kind);
          // The server signs every amount, so the sign and colour come from it, never the kind.
          const isCredit = txn.amount > 0;
          // A hold that was given back keeps its negative amount but took nothing: no sign.
          const returned = txn.kind === "RESERVE" && txn.status === "RELEASED";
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
                    isCredit ? "bg-amber-50" : "bg-slate-100"
                  }`}
                >
                  <meta.Icon size={18} color={isCredit ? SITE_COLORS.coin : SITE_COLORS["icon-strong"]} />
                </View>
                <View className="min-w-0 flex-1">
                  <Text className="text-sm font-semibold text-navy-900">{meta.label}</Text>
                  <Text className="mt-0.5 text-xs text-text-muted">
                    {txn.description !== meta.label ? `${txn.description} · ` : ""}
                    {formatDate(txn.created_at)}
                  </Text>
                </View>
              </View>
              <Text className={`text-sm font-bold ${isCredit ? "text-emerald-700" : "text-slate-700"}`}>
                {returned ? "" : isCredit ? "+" : "-"}
                {Math.abs(txn.amount).toLocaleString("en-IN")} coins
              </Text>
            </View>
          );
        })}
      </View>
    </AccountCard>
  );
}
