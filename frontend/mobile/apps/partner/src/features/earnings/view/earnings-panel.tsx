// Ported from frontend/apps/partner/features/earnings/view/earnings-panel.tsx
import { COLOR_TOKENS, ErrorState, Spinner, Text, cn, formatMoney, useT } from "@vsolve/mobile-ui";
import { Badge, Button, Card } from "@/features/stays/view/stays-controls";
import { useRouter } from "expo-router";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";

import { Pictogram, type PictogramName } from "@/features/work-stack/view/pictogram";
import { EarningsChart, toDailyEarnings } from "./earnings-chart";
import { PayoutAccountCard } from "./payout-account-card";
import { WithdrawCard } from "./withdraw-card";
import {
  usePartnerBalance,
  usePartnerLedger,
  usePartnerPerformance,
  type LedgerEntry,
} from "../queries";

const STATUS_TONE: Record<string, "neutral" | "info" | "success" | "warning"> = {
  PENDING: "warning",
  AVAILABLE: "info",
  RESERVED: "info",
  PAID: "success",
  RELEASED: "neutral",
};

const BALANCE_TONE = {
  info: "border-info-line bg-info-surface text-info-text",
  warning: "border-warning-line bg-warning-surface text-warning-text",
  success: "border-success-line bg-success-surface text-success-text",
} as const;

function BalanceTile({
  label,
  amountPaise,
  tone,
  icon,
}: {
  label: string;
  amountPaise: number;
  tone: keyof typeof BALANCE_TONE;
  icon: PictogramName;
}) {
  return (
    <View className={cn("flex-1 rounded-plate border p-2.5 sm:p-3", BALANCE_TONE[tone])}>
      <View className="flex-row items-center gap-1">
        <Pictogram name={icon} size="xs" color={tone === "warning" ? COLOR_TOKENS.warningText : tone === "success" ? COLOR_TOKENS.successText : COLOR_TOKENS.infoText} />
        <Text className={cn("text-xs font-semibold uppercase tracking-wide", BALANCE_TONE[tone])}>
          {label}
        </Text>
      </View>
      <Text className={cn("mt-1 text-base font-bold sm:text-lg", BALANCE_TONE[tone])}>
        {formatMoney(amountPaise)}
      </Text>
    </View>
  );
}

/** The rate TDS was held at (0.1 or 5), read from the line's own snapshot; null if it has none. */
function tdsRatePercent(entry: LedgerEntry): string | null {
  const basisPoints = (entry.calculation_snapshot as { rate_basis_points?: unknown } | null)?.rate_basis_points;
  return typeof basisPoints === "number" ? String(basisPoints / 100) : null;
}

function EntryOrigin({ entry }: { entry: LedgerEntry }) {
  const t = useT(); const router = useRouter(); const origin = entry.origin;
  const tdsRate = origin.type === "TDS" ? tdsRatePercent(entry) : null;
  const typeLabel = tdsRate !== null ? t("money.earnings.origin.TDSRate", { rate: tdsRate }) : t(`money.earnings.origin.${origin.type}`); const title = origin.title || typeLabel;
  const date = (value: string) => new Date(`${value}T12:00:00`).toLocaleDateString("en-IN", { day: "2-digit", month: "2-digit", year: "numeric" });
  const dates = origin.starts_on ? `${date(origin.starts_on)}${origin.ends_on && origin.ends_on !== origin.starts_on ? ` \u2013 ${date(origin.ends_on)}` : ""}` : "";
  const href = origin.type === "RENTAL" && origin.rental_booking_id ? `/rentals/bookings?booking=${origin.rental_booking_id}` : origin.engagement_id ? `/work/jobs/${origin.engagement_id}` : null;
  const meta = [origin.title ? typeLabel : "", origin.stage_position != null ? t("money.earnings.origin.stage", { position: origin.stage_position, label: origin.stage_label }) : "", dates, entry.kind === "REVERSAL" ? t("money.earnings.origin.refund") : ""].filter(Boolean);
  return <View>{href ? <Pressable accessibilityRole="link" accessibilityLabel={t("money.earnings.origin.open", { title })} onPress={() => router.push(href as never)}><Text numberOfLines={1} className="font-semibold text-text">{title}</Text></Pressable> : <Text numberOfLines={1} className="font-semibold text-text">{title}</Text>}{meta.length > 0 && <Text className="text-xs text-text-muted">{meta.join(" \u00b7 ")}</Text>}</View>;
}

export function EarningsPanel() {
  const t = useT();
  const balance = usePartnerBalance();
  const ledger = usePartnerLedger();
  const performance = usePartnerPerformance();

  const isRefreshing =
    balance.isRefetching || ledger.isRefetching || performance.isRefetching;

  const handleRefresh = () => {
    void balance.refetch();
    void ledger.refetch();
    void performance.refetch();
  };

  const getStatusLabel = (status: string) => {
    switch (status) {
      case "PENDING":
        return t("money.earnings.status.pending");
      case "AVAILABLE":
        return t("money.earnings.status.available");
      case "RESERVED":
        return t("money.earnings.status.reserved");
      case "PAID":
        return t("money.earnings.status.paid");
      case "RELEASED":
        return t("money.earnings.status.released");
      default:
        return status;
    }
  };

  if (balance.isPending) {
    return (
      <Card className="m-4 flex-row items-center gap-2 p-6">
        <Spinner size="sm" />
        <Text className="text-text-secondary">{t("money.earnings.loading.ariaLabel")}…</Text>
      </Card>
    );
  }
  if (balance.isError || !balance.data) {
    return (
      <ErrorState
        title={t("money.earnings.error.title")}
        message={t("common.nothingChanged")}
        actionLabel={t("common.tryAgain")}
        onAction={() => void balance.refetch()}
      />
    );
  }

  const data = balance.data;
  const entries = ledger.data?.pages.flatMap((page) => page.results) ?? [];
  const vsolveOutstanding = data.available_paise + data.reserved_paise + data.pending_paise;
  const monthDirect = performance.data?.month_direct_paise ?? 0;

  return (
    <ScrollView
      className="flex-1 bg-canvas"
      contentContainerClassName="mx-auto w-full max-w-5xl gap-5 px-4 py-6"
      refreshControl={
        <RefreshControl
          refreshing={isRefreshing}
          onRefresh={handleRefresh}
          colors={[COLOR_TOKENS.action]}
          tintColor={COLOR_TOKENS.action}
        />
      }
    >
      {/* Warning banner */}
      {data.held_paise > 0 ? (
        <View className="flex-row gap-3 rounded-card border border-warning-line bg-warning-surface p-4">
          <Pictogram name="later" size="sm" className="mt-0.5 shrink-0 text-warning-text" />
          <View className="min-w-0 flex-1">
            <Text className="text-sm font-semibold text-warning-text">
              {t("money.earnings.onHold.title")}
            </Text>
            <Text className="mt-0.5 text-sm text-warning-text/80">
              {t("money.earnings.onHold.body")}
            </Text>
          </View>
        </View>
      ) : null}

      {/* Total earned this month */}
      <Card padding="none" className="p-5">
        <Text className="text-sm font-semibold text-text-secondary">
          {t("money.earnings.totalThisMonth.title")}
        </Text>
        {performance.isPending ? (
          <View className="mt-3 flex-row items-center gap-2">
            <Spinner size="sm" />
            <Text className="text-sm text-text-secondary">
              {t("money.earnings.totalThisMonth.loading")}
            </Text>
          </View>
        ) : performance.isError || !performance.data ? (
          <Text className="mt-2 text-sm text-text-secondary">
            {t("money.earnings.totalThisMonth.unavailable")}
          </Text>
        ) : (
          <>
            <Text className="mt-1 text-4xl font-bold leading-tight text-text">
              {formatMoney(performance.data.month_net_paise)}
            </Text>
            <Text className="mt-2 text-sm text-text-secondary">
              {monthDirect > 0
                ? t("money.earnings.totalThisMonth.directNote", {
                    amount: formatMoney(monthDirect),
                  })
                : t("money.earnings.totalThisMonth.genericNote")}
            </Text>
          </>
        )}
      </Card>

      {/* Vsolve payout balance */}
      <Card padding="none" className="p-5">
        <View className="flex-row items-start justify-between gap-4">
          <View className="min-w-0 flex-1">
            <Text className="text-sm font-semibold text-text-secondary">
              {t("money.earnings.vsolveBalance.title")}
            </Text>
            <Text className="mt-1 text-xs leading-5 text-text-secondary">
              {t("money.earnings.vsolveBalance.subtitle")}
            </Text>
          </View>
          <Text className="shrink-0 text-2xl font-bold text-text">
            {formatMoney(vsolveOutstanding)}
          </Text>
        </View>

        {vsolveOutstanding === 0 && monthDirect > 0 ? (
          <Text className="mt-3 rounded-plate bg-info-surface px-3 py-2 text-xs leading-5 text-info-text">
            {t("money.earnings.vsolveBalance.nothingDue", { amount: formatMoney(monthDirect) })}
          </Text>
        ) : null}

        <View className="mt-4 gap-2 sm:flex-row sm:gap-3">
          <View className="flex-row gap-2 sm:flex-1"><BalanceTile label={t("money.earnings.tile.ready")} amountPaise={data.available_paise} tone="info" icon="money" /><BalanceTile label={t("money.earnings.tile.clearing")} amountPaise={data.clearing_paise} tone="info" icon="time" /></View>
          <View className="flex-row gap-2 sm:flex-1"><BalanceTile label={t("money.earnings.tile.onHold")} amountPaise={data.held_paise} tone="warning" icon="held" /><BalanceTile label={t("money.earnings.tile.onTheWay")} amountPaise={data.reserved_paise} tone="success" icon="go" /></View>
        </View>
        <Text className="mt-3 text-xs leading-5 text-text-secondary">{data.clearing_paise > 0 ? `${t("money.earnings.clearingNote")} ` : ""}{t("money.earnings.paidSoFar")} <Text className="font-semibold text-text">{formatMoney(data.paid_paise)}</Text></Text>
      </Card>

      {/* Immediate Withdrawal Action Card */}
      <WithdrawCard />


      {/* How you are doing */}
      <Card padding="none" className="p-5">
        <Text className="text-base font-bold text-text">
          {t("money.earnings.howYouAreDoing")}
        </Text>
        <View className="mt-3">
          {performance.isError ? (
            <View className="rounded-card border border-line bg-surface-sunken p-4">
              <Text className="text-sm text-text-secondary">
                {t("money.earnings.trend.error")}
              </Text>
            </View>
          ) : performance.isPending || !performance.data ? (
            <View className="flex-row items-center gap-2 p-4">
              <Spinner size="sm" />
              <Text className="text-sm text-text-secondary">
                {t("money.earnings.trend.loading")}
              </Text>
            </View>
          ) : (
            <View><View className="mb-4 flex-row gap-3">{[{ label: t("money.earnings.earnedToday"), value: formatMoney(performance.data.today_net_paise) }, { label: t("money.earnings.jobsDoneThisMonth"), value: String(performance.data.month_jobs) }].map(item => <View key={item.label} className="flex-1 rounded-plate border border-line bg-surface-sunken p-3"><Text className="text-xs font-semibold text-text-secondary">{item.label}</Text><Text className="mt-1 text-xl font-bold text-text">{item.value}</Text></View>)}</View><EarningsChart days={toDailyEarnings(performance.data.daily)} /></View>
          )}
        </View>
      </Card>

      <PayoutAccountCard />

      {/* Recent Activity */}
      <View className="gap-2">
        <Text className="text-base font-bold text-text">
          {t("money.earnings.recentActivity")}
        </Text>
        {ledger.isPending ? (
          <View className="flex-row items-center gap-2 py-4">
            <Spinner size="sm" />
            <Text className="text-sm text-text-secondary">
              {t("money.earnings.loading")}
            </Text>
          </View>
        ) : null}
        {!ledger.isPending && entries.length === 0 ? (
          <Text className="text-sm text-text-secondary">
            {t("money.earnings.noActivity")}
          </Text>
        ) : null}

        {entries.length > 0 ? (
          <View className="overflow-hidden rounded-card border border-line">
            {/* Table header */}
            <View className="flex-row items-center justify-between bg-surface-sunken px-4 py-2">
              <Text className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                {t("money.earnings.table.status")}
              </Text>
              <Text className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                {t("money.earnings.table.amount")}
              </Text>
            </View>

            {/* Entries */}
            <View className="divide-y divide-line">
              {entries.map((entry) => (
                <View key={entry.id} className="flex-row items-center justify-between gap-3 bg-surface px-4 py-3">
                  <View className="min-w-0 flex-1">
                    {entry.kind !== "FEE" && !entry.reason.startsWith("withdrawal_fee_refund") && <EntryOrigin entry={entry} />}
                    <View className="mt-1 self-start">
                      <Badge tone={STATUS_TONE[entry.status] ?? "neutral"}>
                        {getStatusLabel(entry.status)}
                      </Badge>
                    </View>
                    {entry.origin.type !== "TDS" && <Text className="mt-1 text-sm text-text-secondary">
                      <Text>{t(entry.kind === "FEE" ? "money.earnings.entry.withdrawalFee" : entry.reason.startsWith("withdrawal_fee_refund") ? "money.earnings.entry.withdrawalFeeRefund" : entry.origin.type === "CANCELLATION_FEE_SHARE" ? "money.earnings.entry.cancellationFee" : "money.earnings.entry.forTheWork", { amount: formatMoney(entry.gross_paise) })}</Text>
                      {" "}
                      {entry.commission_paise > 0
                        ? t("money.earnings.entry.lessCommission", {
                            amount: formatMoney(entry.commission_paise),
                          })
                        : ""}
                    </Text>}
                    {entry.reason && entry.origin.type !== "TDS" ? <Text className="mt-0.5 text-xs text-text-muted">{entry.reason}</Text> : null}
                  </View>
                  <Text className="text-base font-bold text-text">{formatMoney(entry.net_paise)}</Text>
                </View>
              ))}
            </View>
          </View>
        ) : null}

        {ledger.hasNextPage ? (
          <Button variant="outline" loading={ledger.isFetchingNextPage} loadingLabel={t("money.earnings.loading")} onPress={() => void ledger.fetchNextPage()}>
            {t("money.earnings.loadMore")}
          </Button>
        ) : null}
      </View>
    </ScrollView>
  );
}
