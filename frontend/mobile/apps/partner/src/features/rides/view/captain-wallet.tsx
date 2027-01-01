import { useCompleteOrOpenCheckout } from "@vsolve/mobile-core";
import { Button, ErrorState, PALETTE, Text, cn, formatMoney, useT, useTranslator } from "@vsolve/mobile-ui";
import { describeError } from "@vsolve/query/native";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { Banknote, CalendarClock, CloudOff, Route, Ticket } from "lucide-react-native";
import { useState, type ReactNode } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, View } from "react-native";

import {
  captainStatusKey,
  feesKey,
  payFees,
  useCaptainStatus,
  useEarnings,
  useMyFees,
  type DailyFee,
  type EarningsPeriod,
} from "../queries";
import { dayText, whenText } from "../when";
import { Disk, FailLine, NightPanel, Note, Panel, Tag, type Tone } from "./captain-kit";

type Outcome = "submitted" | "closed" | "preparing";

const OUTCOME: Record<Outcome, { key: string; action: string }> = {
  submitted: { key: "rides.wallet.outcome.submitted", action: "rides.wallet.checkPayment" },
  closed: { key: "rides.wallet.outcome.closed", action: "rides.wallet.checkPayment" },
  preparing: { key: "rides.wallet.outcome.preparing", action: "common.tryAgain" },
};

function feeStatus(fee: DailyFee): { key: string; tone: Tone } {
  if (fee.fee_paise === 0) return { key: "rides.wallet.feeNone", tone: "muted" };
  return fee.paid_at
    ? { key: "rides.wallet.feePaid", tone: "positive" }
    : { key: "rides.wallet.feeDue", tone: "warning" };
}

function Heading({ children }: { children: string }) {
  return (
    <Text accessibilityRole="header" className="mt-2 text-lg font-extrabold text-text">
      {children}
    </Text>
  );
}

function Divider({ night = false }: { night?: boolean }) {
  return <View className={cn("h-px", night ? "bg-white/20" : "bg-line")} />;
}

/** Today's or this week's money on the navy card, with the switch above it. */
function Earnings() {
  const t = useT();
  const [period, setPeriod] = useState<EarningsPeriod>("today");
  const earnings = useEarnings(period);
  const data = earnings.data;
  return (
    <View className="gap-3">
      <Text accessibilityRole="header" className="text-xl font-extrabold text-text">
        {t("rides.wallet.earnings")}
      </Text>
      <View accessibilityRole="tablist" className="flex-row gap-1 rounded-2xl bg-surface-sunken p-1">
        {(["today", "week"] as const).map((option) => {
          const on = period === option;
          return (
            <Pressable
              key={option}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              onPress={() => setPeriod(option)}
              className={cn("min-h-touch flex-1 items-center justify-center rounded-xl", on && "bg-surface shadow-sm")}
            >
              <Text className={cn("text-sm", on ? "font-extrabold text-text" : "font-bold text-text-muted")}>
                {option === "today" ? t("rides.home.today") : t("rides.history.week")}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <NightPanel className="gap-3">
        <Text className="text-sm text-navy-100">{t("rides.wallet.totalEarned")}</Text>
        {data || earnings.isError ? (
          <Text className="text-3xl font-extrabold text-white">{data ? formatMoney(data.earned_paise) : "—"}</Text>
        ) : (
          <ActivityIndicator color={PALETTE.warm[0]} className="self-start py-2" />
        )}
        <Divider night />
        {earnings.isError ? (
          <View accessibilityRole="alert" className="flex-row items-center gap-2">
            <CloudOff size={16} color={PALETTE.navy[100]} />
            <Text className="min-w-0 flex-1 text-sm text-navy-100">{t("rides.home.earningsFailed")}</Text>
          </View>
        ) : (
          <View className="flex-row flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <View className="flex-row items-center gap-2">
              <Route size={17} color={PALETTE.signal[300]} />
              <Text className="text-sm font-semibold text-white">{t("rides.wallet.rides", { count: data?.rides ?? 0 })}</Text>
            </View>
            <View className="flex-row items-center gap-2">
              <Banknote size={17} color={PALETTE.signal[300]} />
              <Text className="text-sm font-semibold text-white">
                {t("rides.wallet.cash", { amount: formatMoney(data?.cash_collected_paise ?? 0) })}
              </Text>
            </View>
          </View>
        )}
      </NightPanel>
    </View>
  );
}

function Line({ lead, title, subtitle, end }: { lead?: ReactNode; title: string; subtitle: string; end?: ReactNode }) {
  return (
    <View className="flex-row items-center gap-3">
      {lead}
      <View className="min-w-0 flex-1 gap-0.5">
        <Text className="text-base font-bold text-text">{title}</Text>
        <Text className="text-sm text-text-muted">{subtitle}</Text>
      </View>
      {end}
    </View>
  );
}

function HistoryRow({ fee, last }: { fee: DailyFee; last: boolean }) {
  const t = useT();
  const { locale } = useTranslator();
  const status = feeStatus(fee);
  return (
    <View className={cn("gap-1.5 py-3.5", !last && "border-b border-line")}>
      <Line
        title={dayText(fee.day, locale)}
        subtitle={t("rides.wallet.earnedThatDay", { amount: formatMoney(fee.earned_paise) })}
        end={<Text className="text-base font-extrabold text-text">{formatMoney(fee.fee_paise)}</Text>}
      />
      <Tag label={t(status.key)} tone={status.tone} />
    </View>
  );
}

/** The captain's Wallet: earnings, the daily fee to pay, a pass still running, and past fees. */
export function CaptainWallet() {
  const t = useT();
  const { locale } = useTranslator();
  const router = useRouter();
  const status = useCaptainStatus();
  const fees = useMyFees();
  const queryClient = useQueryClient();
  const completeOrOpenCheckout = useCompleteOrOpenCheckout();
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  const refreshFees = () => {
    void queryClient.invalidateQueries({ queryKey: captainStatusKey });
    void queryClient.invalidateQueries({ queryKey: feesKey });
  };
  const pay = useMutation({
    mutationFn: async (newestDay: string): Promise<Outcome> => {
      const payment = await payFees(newestDay);
      const result = await completeOrOpenCheckout(payment.payment_attempt_id);
      if (result.mode === "pending") return "preparing";
      return result.ended === "paid" ? "submitted" : "closed";
    },
    onMutate: () => setOutcome(null),
    onSuccess: (result) => setOutcome(result),
    onSettled: refreshFees,
  });

  if (status.isPending) {
    return (
      <View className="flex-1 items-center justify-center gap-3 bg-canvas">
        <ActivityIndicator color={PALETTE.navy[700]} />
        <Text className="text-sm font-semibold text-text-muted">{t("rides.wallet.loading")}</Text>
      </View>
    );
  }
  if (status.isError) {
    return (
      <ErrorState
        title={t("rides.wallet.loadFailed")}
        message={describeError(status.error).message}
        actionLabel={t("common.tryAgain")}
        onAction={() => void status.refetch()}
      />
    );
  }

  const { active_pass: active, queued_pass: queued, fee_due: due } = status.data;
  const now = status.data.server_now ? new Date(status.data.server_now) : new Date();
  const newestDay = due?.days.at(-1)?.day;
  // What a payment said belongs to the days it covered, not to a fee that fell due after it.
  const aboutThisFee = !due || pay.variables === newestDay;
  const shown = aboutThisFee ? outcome : null;
  const payDue = () => {
    if (newestDay) pay.mutate(newestDay);
  };
  return (
    <ScrollView
      className="flex-1 bg-canvas"
      contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 28 }}
      refreshControl={
        <RefreshControl
          refreshing={status.isRefetching}
          onRefresh={() => {
            void status.refetch();
            void fees.refetch();
            void queryClient.invalidateQueries({ queryKey: ["rides", "earnings"] });
          }}
        />
      }
    >
      <Earnings />

      {/* Only the server says a fee is paid: after a payment, that is when nothing is due any more. */}
      {shown && !due ? (
        <Note tone="positive" action={t("rides.wallet.backHome")} onAction={() => router.push("/rides")}>
          {t("rides.wallet.outcome.paid")}
        </Note>
      ) : shown ? (
        <Note action={t(OUTCOME[shown].action)} onAction={shown === "preparing" ? payDue : refreshFees}>
          {t(OUTCOME[shown].key)}
        </Note>
      ) : null}
      {pay.isError && aboutThisFee ? <FailLine>{describeError(pay.error, "mutation").message}</FailLine> : null}

      <Heading>{t("rides.home.fee")}</Heading>
      <Panel className="gap-3.5">
        {due ? (
          <>
            {due.days.map((fee) => (
              <Line
                key={fee.id}
                lead={<Disk icon={CalendarClock} tone="warning" />}
                title={dayText(fee.day, locale)}
                subtitle={t("rides.wallet.earnedThatDay", { amount: formatMoney(fee.earned_paise) })}
                end={<Text className="text-lg font-extrabold text-text">{formatMoney(fee.fee_paise)}</Text>}
              />
            ))}
            <Button size="lg" block loading={pay.isPending} loadingLabel={t("rides.wallet.paying")} onPress={payDue}>
              {t("rides.wallet.pay", { amount: formatMoney(due.total_paise) })}
            </Button>
          </>
        ) : (
          <Line
            lead={<Disk icon={Banknote} tone="positive" />}
            title={t("rides.wallet.noFee")}
            subtitle={active ? t("rides.wallet.passCovers") : t("rides.wallet.feeHint")}
          />
        )}
      </Panel>

      {active || queued ? (
        <>
          <Heading>{t("rides.wallet.yourPass")}</Heading>
          <Panel className="gap-3.5">
            {active?.ends_at ? (
              <Line
                lead={<Disk icon={Ticket} tone="warning" />}
                title={active.plan.name}
                subtitle={t("rides.wallet.ends", { when: whenText(active.ends_at, now, t, locale) })}
                end={<Tag label={t("rides.pass.ACTIVE")} tone="positive" />}
              />
            ) : null}
            {active && queued ? <Divider /> : null}
            {queued ? (
              <Line
                lead={<Disk icon={CalendarClock} />}
                title={t("rides.home.nextPass", { plan: queued.plan.name })}
                subtitle={t("rides.wallet.startsAfter")}
              />
            ) : null}
          </Panel>
        </>
      ) : null}

      <Heading>{t("rides.wallet.history")}</Heading>
      <Panel className="py-0">
        {fees.data && fees.data.results.length > 0 ? (
          fees.data.results.map((fee, index) => (
            <HistoryRow key={fee.id} fee={fee} last={index === fees.data.results.length - 1} />
          ))
        ) : fees.isError ? (
          <View className="py-4">
            <FailLine>{t("rides.wallet.feesFailed")}</FailLine>
          </View>
        ) : fees.data ? (
          <Text className="py-5 text-center text-sm text-text-muted">{t("rides.wallet.noFees")}</Text>
        ) : (
          <ActivityIndicator color={PALETTE.navy[700]} className="py-5" />
        )}
      </Panel>
    </ScrollView>
  );
}
