import { useCompleteOrOpenCheckout } from "@vsolve/mobile-core";
import { Button, ErrorState, PALETTE, Text, cn, formatMoney, useT, useTranslator } from "@vsolve/mobile-ui";
import { describeError } from "@vsolve/query/native";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { Banknote, CalendarClock, CloudOff, Route, Ticket } from "lucide-react-native";
import { useState, type ReactNode } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, View } from "react-native";

import {
  buyPass,
  captainStatusKey,
  passesKey,
  useCaptainStatus,
  useEarnings,
  useMyPasses,
  usePassPlans,
  type CaptainPass,
  type EarningsPeriod,
  type PassPlan,
} from "../queries";
import { whenText } from "../when";
import { Disk, FailLine, NightPanel, Note, Panel, Tag, type Tone } from "./captain-kit";

type Outcome = "active" | "submitted" | "preparing";

const OUTCOME: Record<Outcome, { key: string; tone: Tone; action: string }> = {
  active: { key: "rides.wallet.outcome.active", tone: "positive", action: "rides.wallet.backHome" },
  submitted: { key: "rides.wallet.outcome.submitted", tone: "info", action: "rides.wallet.checkPayment" },
  preparing: { key: "rides.wallet.outcome.preparing", tone: "info", action: "common.tryAgain" },
};

const STATUS: Record<string, { key: string; tone: Tone }> = {
  PENDING_ACTIVATION: { key: "rides.pass.PENDING_ACTIVATION", tone: "warning" },
  QUEUED: { key: "rides.pass.QUEUED", tone: "info" },
  ACTIVE: { key: "rides.pass.ACTIVE", tone: "positive" },
  EXPIRED: { key: "rides.pass.EXPIRED", tone: "muted" },
  CANCELLED: { key: "rides.pass.CANCELLED", tone: "negative" },
};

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

function usePrice() {
  const t = useT();
  return (paise: number) => (paise === 0 ? t("rides.wallet.free") : formatMoney(paise));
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

function PassLine({ lead, title, subtitle, end }: { lead: ReactNode; title: string; subtitle: string; end?: ReactNode }) {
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

function HistoryRow({ pass, last }: { pass: CaptainPass; last: boolean }) {
  const t = useT();
  const { locale } = useTranslator();
  const price = usePrice();
  const now = new Date();
  const status = STATUS[pass.status];
  const span =
    pass.starts_at && pass.ends_at
      ? `${whenText(pass.starts_at, now, t, locale)} – ${whenText(pass.ends_at, now, t, locale)}`
      : t("rides.wallet.bought", { when: whenText(pass.created_at, now, t, locale) });
  return (
    <View className={cn("gap-1.5 py-3.5", !last && "border-b border-line")}>
      <View className="flex-row items-center justify-between gap-3">
        <Text className="min-w-0 flex-1 text-base font-bold text-text">{pass.plan.name}</Text>
        <Text className="text-base font-extrabold text-text">{price(pass.plan.price_paise)}</Text>
      </View>
      <Text className="text-sm text-text-muted">{span}</Text>
      <Tag label={status ? t(status.key) : pass.status} tone={status?.tone ?? "muted"} />
    </View>
  );
}

/** The captain's Wallet: earnings, the pass that lets them drive, buying the next one, and past passes. */
export function CaptainWallet() {
  const t = useT();
  const { locale } = useTranslator();
  const router = useRouter();
  const price = usePrice();
  const status = useCaptainStatus();
  const plans = usePassPlans();
  const passes = useMyPasses();
  const queryClient = useQueryClient();
  const completeOrOpenCheckout = useCompleteOrOpenCheckout();
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  const refreshPasses = () => {
    void queryClient.invalidateQueries({ queryKey: captainStatusKey });
    void queryClient.invalidateQueries({ queryKey: passesKey });
  };
  const buy = useMutation({
    mutationFn: async (plan: PassPlan): Promise<Outcome> => {
      const bought = await buyPass(plan.id);
      if (!bought.payment_attempt_id) return "active";
      const result = await completeOrOpenCheckout(String(bought.payment_attempt_id));
      return result.mode === "pending" ? "preparing" : "submitted";
    },
    onMutate: () => setOutcome(null),
    onSuccess: (result) => setOutcome(result),
    onSettled: refreshPasses,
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

  const { active_pass: active, queued_pass: queued } = status.data;
  const now = status.data.server_now ? new Date(status.data.server_now) : new Date();
  const result = outcome ? OUTCOME[outcome] : null;
  const onOutcome = () => {
    if (outcome === "active") router.push("/rides");
    else if (outcome === "submitted") refreshPasses();
    else if (buy.variables) buy.mutate(buy.variables);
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
            void plans.refetch();
            void passes.refetch();
            void queryClient.invalidateQueries({ queryKey: ["rides", "earnings"] });
          }}
        />
      }
    >
      <Earnings />

      {result ? (
        <Note tone={result.tone} action={t(result.action)} onAction={onOutcome}>
          {t(result.key)}
        </Note>
      ) : null}
      {buy.isError ? <FailLine>{describeError(buy.error, "mutation").message}</FailLine> : null}

      <Heading>{t("rides.wallet.yourPass")}</Heading>
      <Panel className="gap-3.5">
        <PassLine
          lead={<Disk icon={Ticket} tone="warning" />}
          title={active ? active.plan.name : t("rides.wallet.noPass")}
          subtitle={
            active?.ends_at
              ? t("rides.wallet.ends", { when: whenText(active.ends_at, now, t, locale) })
              : t("rides.wallet.needPass")
          }
          end={active ? <Tag label={t("rides.pass.ACTIVE")} tone="positive" /> : undefined}
        />
        {queued ? (
          <>
            <Divider />
            <PassLine
              lead={<Disk icon={CalendarClock} />}
              title={t("rides.home.nextPass", { plan: queued.plan.name })}
              subtitle={t("rides.wallet.startsAfter")}
            />
          </>
        ) : null}
      </Panel>

      <Heading>{t("rides.wallet.buy")}</Heading>
      {active ? (
        <Panel>
          <PassLine
            lead={<Disk icon={CalendarClock} />}
            title={t("rides.wallet.oneAtATime")}
            subtitle={t("rides.wallet.buyLater")}
          />
        </Panel>
      ) : plans.isPending ? (
        <ActivityIndicator color={PALETTE.navy[700]} className="py-4" />
      ) : plans.isError ? (
        <FailLine>{t("rides.wallet.plansFailed")}</FailLine>
      ) : plans.data.length === 0 ? (
        <Note>{t("rides.wallet.noneOnSale")}</Note>
      ) : (
        plans.data.map((plan) => (
          <Panel key={plan.id} className="flex-row items-center gap-3">
            <View className="min-w-0 flex-1 gap-1">
              <View className="flex-row items-center justify-between gap-3">
                <Text className="min-w-0 flex-1 text-base font-extrabold text-text">{plan.name}</Text>
                <Text className="text-lg font-extrabold text-text">{price(plan.price_paise)}</Text>
              </View>
              <Text className="text-sm text-text-muted">
                {plan.max_trips != null
                  ? t("rides.wallet.limits", { hours: plan.duration_hours, trips: plan.max_trips })
                  : t("rides.wallet.hours", { hours: plan.duration_hours })}
              </Text>
            </View>
            <Button
              size="lg"
              accessibilityLabel={buy.isPending ? undefined : t("rides.wallet.buyNamed", { plan: plan.name })}
              loading={buy.isPending && buy.variables?.id === plan.id}
              loadingLabel={t("rides.wallet.buying")}
              disabled={buy.isPending}
              onPress={() => buy.mutate(plan)}
            >
              {t("rides.wallet.buyShort")}
            </Button>
          </Panel>
        ))
      )}

      <Heading>{t("rides.wallet.history")}</Heading>
      <Panel className="py-0">
        {passes.data && passes.data.length > 0 ? (
          passes.data.map((pass, index) => (
            <HistoryRow key={pass.id} pass={pass} last={index === passes.data.length - 1} />
          ))
        ) : passes.isError ? (
          <View className="py-4">
            <FailLine>{t("rides.wallet.passesFailed")}</FailLine>
          </View>
        ) : passes.data ? (
          <Text className="py-5 text-center text-sm text-text-muted">{t("rides.wallet.noPasses")}</Text>
        ) : (
          <ActivityIndicator color={PALETTE.navy[700]} className="py-5" />
        )}
      </Panel>
    </ScrollView>
  );
}
