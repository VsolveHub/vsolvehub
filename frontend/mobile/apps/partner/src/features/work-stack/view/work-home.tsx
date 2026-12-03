// Ported from frontend/apps/partner/features/work-stack/view/work-home.tsx
import { ApiRequestError } from "@vsolve/api-client";
import { useServerCountdown, type Countdown } from "@vsolve/query/native";
import { Badge, ErrorState, Spinner, Text, cn, formatMoney, useT, useToast } from "@vsolve/mobile-ui";
import { Redirect, useRouter } from "expo-router";
import { useSyncExternalStore, type ReactNode } from "react";
import { Pressable, ScrollView, Vibration, View } from "react-native";

import { ApplicationOverview } from "@/features/application/view/application-overview";
import { usePartnerApplication } from "@/features/application/queries";
import { usePartnerPerformance, type PartnerPerformance } from "@/features/earnings/queries";
import { cancelJobAlert } from "@/features/job-alerts/native";
import { JobAlertsBanner } from "@/features/job-alerts/view/job-alerts-banner";
import { useOfferCommand } from "@/features/offers/queries";
import { describeOfferFailure } from "@/features/offers/view/offer-inbox";
import { readStoredSession, subscribeStoredSession } from "@/features/presence/model/stored-session";
import { PartnerPresence } from "@/features/presence/view/partner-presence";
import { shellForApplication } from "@/features/session/model/redirect";

import type { WorkItem } from "../model/work-item";
import { useWorkStack } from "../queries";
import { Pictogram, type PictogramName } from "./pictogram";
import { WaitingRadar } from "./waiting-radar";

function Home({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View className="mx-auto w-full max-w-2xl px-4 py-6">
      <Text className="text-2xl font-bold text-text">{title}</Text>
      <View className="mt-5 flex-col gap-5">{children}</View>
    </View>
  );
}

/** An applicant's Home: the application overview, which is taller than a phone screen, so it scrolls. */
function OverviewHome() {
  return (
    <ScrollView className="flex-1" contentContainerClassName="mx-auto w-full max-w-md px-4 py-6">
      <ApplicationOverview />
    </ScrollView>
  );
}

export function WorkHome() {
  const t = useT();
  const query = usePartnerApplication();
  const isMissing = query.error instanceof ApiRequestError && query.error.status === 404;

  if (query.isPending) {
    return (
      <View className="flex-1 items-center justify-center">
        <Spinner />
      </View>
    );
  }

  if (query.isError && !isMissing) {
    return (
      <Home title={t("home.workHome.title")}>
        <ErrorState
          title={t("home.workHome.accountError.title")}
          message={t("apply.editor.loadError.message")}
          actionLabel={t("common.tryAgain")}
          onAction={() => void query.refetch()}
        />
      </Home>
    );
  }

  if (isMissing || query.data === undefined || query.data.status !== "APPROVED") {
    // The workspace shell is for approved Partners. Anyone still applying belongs in the
    // onboarding shell, so a deep link or the Home button never shows the checklist inside the
    // workspace dock.
    const route = shellForApplication(isMissing ? null : (query.data?.status ?? null));
    if (route !== "/home") return <Redirect href={route} />;
    return <OverviewHome />;
  }

  return <WorkStack />;
}

function WorkStack() {
  const t = useT();
  const stack = useWorkStack();
  const performance = usePartnerPerformance();
  const needsYou = stack.items.filter(
    (item) =>
      item.urgency === "live" ||
      item.urgency === "late" ||
      item.urgency === "needs_price" ||
      item.urgency === "doing",
  );

  return (
    <ScrollView className="flex-1 bg-ink-900" contentContainerClassName="flex-grow">
      <Text className="sr-only">{t("home.workHome.title")}</Text>
      <View className="relative shrink-0 flex-col px-4 pb-12 pt-6">
        <TodayPlate
          netPaise={performance.data?.today_net_paise ?? null}
          jobs={performance.data?.today_jobs ?? null}
        />
        <MonthStrip performance={performance.data ?? null} />
      </View>
      <View className="relative -mt-6 flex-1 flex-col rounded-t-[1.75rem] bg-surface">
        <View className="mx-auto mt-3 h-1 w-10 rounded-full bg-line" />
        <View className="gap-2 px-4 pb-2 pt-4">
          <PartnerPresence variant="driver" />
          {/* The silent go-online check: nothing when the phone will ring, one line when not. */}
          <JobAlertsBanner />
        </View>
        <View className="flex-1 flex-col gap-3 px-4 pb-4 pt-2">
          <StackBody stack={stack} needsYou={needsYou} />
        </View>
      </View>
    </ScrollView>
  );
}

function MonthStrip({ performance }: { performance: PartnerPerformance | null }) {
  const t = useT();
  if (performance === null) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} className="relative z-10 mt-3" contentContainerClassName="flex-row gap-2 pb-1">
      <Metric label={t("home.workHome.monthStrip.thisMonth")} value={formatMoney(performance.month_net_paise)} />
      <Metric
        label={performance.month_jobs === 1 ? "Job done" : "Jobs done"}
        value={String(performance.month_jobs)}
      />
      <Metric label={t("home.workHome.monthStrip.usualMonth")} value={formatMoney(performance.average_monthly_net_paise)} />
    </ScrollView>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <View className="min-w-[7.5rem] shrink-0 flex-col gap-0.5 rounded-2xl border border-surface/10 bg-surface/8 px-3.5 py-2.5">
      <Text className="text-[1.0625rem] font-extrabold leading-none tracking-[-0.02em] text-surface">
        {value}
      </Text>
      <Text className="text-xs font-medium text-surface/55">
        {label}
      </Text>
    </View>
  );
}

function StackBody({
  stack,
  needsYou,
}: {
  stack: ReturnType<typeof useWorkStack>;
  needsYou: readonly WorkItem[];
}) {
  const t = useT();
  if (stack.isPending) {
    return (
      <View className="flex-1 flex-row items-center justify-center gap-2 py-16">
        <Spinner size="sm" />
        <Text className="text-text-secondary">{t("home.workHome.stack.loading")}</Text>
      </View>
    );
  }

  if (stack.error) {
    return (
      <ErrorState
        title={t("home.workHome.stack.error.title")}
        message={t("common.nothingChanged")}
        actionLabel={t("common.tryAgain")}
        onAction={() => stack.refetch()}
      />
    );
  }

  if (needsYou.length === 0) return <WaitingForWork />;

  return (
    <View className="flex-col gap-2.5">
      <View className="flex-row items-baseline justify-between gap-3 px-0.5">
        <Text className="text-xs font-bold uppercase tracking-[0.08em] text-text-muted">{t("home.workHome.stack.needsYou")}</Text>
        <Text className="rounded-full bg-surface-sunken px-2 py-0.5 text-xs font-bold text-text-muted">
          {needsYou.length}
        </Text>
      </View>
      {needsYou.map((item) => (
        <WorkCard key={item.key} item={item} />
      ))}
    </View>
  );
}

function WaitingForWork() {
  const storedSession = useSyncExternalStore(
    subscribeStoredSession,
    () => readStoredSession() !== null,
    () => false,
  );
  return <WaitingRadar isOnline={storedSession} />;
}

function TodayPlate({ netPaise, jobs }: { netPaise: number | null; jobs: number | null }) {
  const t = useT();
  return (
    <View className="relative z-10 flex-col gap-1 pt-2">
      <Text className="text-xs font-bold uppercase tracking-[0.1em] text-surface/50">{t("home.workHome.today.label")}</Text>
      <View className="min-w-0 flex-row items-end justify-between gap-3">
        <Text className="min-w-0 text-[1.875rem] font-extrabold leading-none tracking-[-0.03em] text-surface">
          {netPaise === null ? "—" : formatMoney(netPaise)}
        </Text>
        {jobs === null ? null : (
          <Text className="mb-1 shrink-0 text-right text-sm font-medium leading-snug text-surface/55">
            {jobs === 0 ? "No jobs\nyet today" : `${jobs} ${jobs === 1 ? "job" : "jobs"}\nfinished`}
          </Text>
        )}
      </View>
    </View>
  );
}

export function WorkCard({ item }: { item: WorkItem }) {
  switch (item.urgency) {
    case "live":
      return item.directOfferId ? (
        <DirectOfferCard item={item} offerId={item.directOfferId} />
      ) : (
        <LiveOfferCard item={item} />
      );
    case "needs_price":
      return <NeedsPriceCard item={item} />;
    case "settled":
      return <SettledCard item={item} />;
    case "answered":
      return <AnsweredCard item={item} />;
    case "not_chosen":
      return <OutcomeCard item={item} />;
    case "closed":
      return <OutcomeCard item={item} />;
    case "doing":
    case "late":
      return <DoingCard item={item} />;
  }
}

const CARD = "min-h-14 flex-col gap-2.75 rounded-card p-3.5";
const TILE = "h-13 w-13 shrink-0 items-center justify-center rounded-[0.9375rem]";
const BAR = "h-14 flex-row items-center justify-center gap-2 rounded-[0.8125rem]";

function Fact({ name, label, children }: { name: PictogramName; label?: string; children: ReactNode }) {
  return (
    <View className="flex-row items-center gap-1.5">
      <Pictogram name={name} size="sm" className="shrink-0" />
      <View className="min-w-0 flex-col">
        {label === undefined ? null : (
          <Text className="text-xs font-semibold uppercase tracking-[0.04em] opacity-70">{label}</Text>
        )}
        <Text className="text-[0.9375rem] font-bold">
          {children}
        </Text>
      </View>
    </View>
  );
}

function whenLabel(item: WorkItem): string | null {
  if (item.whenIso === null) return null;
  const at = new Date(item.whenIso);
  if (Number.isNaN(at.getTime())) return null;
  return new Intl.DateTimeFormat("en-IN", item.whenIsDay ? { day: "numeric", month: "short" } : { hour: "numeric", minute: "2-digit" }).format(at);
}

function dateLabel(item: WorkItem): string | null {
  if (item.whenIso === null) return null;
  const at = new Date(item.whenIso);
  if (Number.isNaN(at.getTime())) return null;
  return new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short" }).format(at);
}

function startTimeLabel(item: WorkItem): string | null {
  if (item.whenIso === null || item.whenIsDay) return null;
  const at = new Date(item.whenIso);
  if (Number.isNaN(at.getTime())) return null;
  return new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit" }).format(at);
}

function durationLabel(minutes: number | null): string | null {
  if (minutes === null) return null;
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return remainder === 0 ? `${hours} ${hours === 1 ? "hr" : "hrs"}` : `${hours} hr ${remainder} min`;
}

function money(amountPaise: number | null): string {
  return amountPaise === null ? "₹ ?" : formatMoney(amountPaise);
}

function spokenAmount(item: WorkItem): string | null {
  if (item.amountPaise === null) return null;
  const amount = formatMoney(item.amountPaise);
  return item.amountLabel === null ? amount : `${item.amountLabel.toLowerCase()} ${amount}`;
}

function cardLabel(item: WorkItem): string {
  const facts = [item.accessibleName];
  const amount = spokenAmount(item);
  if (amount !== null) facts.push(amount);
  const date = dateLabel(item);
  const starts = startTimeLabel(item);
  const duration = durationLabel(item.durationMinutes);
  if (date !== null) facts.push(`date ${date}`);
  if (starts !== null) facts.push(`starts ${starts}`);
  if (duration !== null) facts.push(`duration ${duration}`);
  if (item.areaLabel !== null && item.areaLabel !== item.stateLabel) facts.push(`area ${item.areaLabel}`);
  return facts.join(", ");
}

function ScheduleFacts({ item }: { readonly item: WorkItem }) {
  const t = useT();
  const date = dateLabel(item);
  const starts = startTimeLabel(item);
  const duration = durationLabel(item.durationMinutes);
  if (date === null && starts === null && duration === null && item.areaLabel === null) return null;
  return (
    <View className="flex-row flex-wrap gap-x-3 gap-y-2">
      {date === null ? null : (
        <View className="min-w-[45%] flex-1">
          <Fact name="date" label={t("home.workHome.fact.date")}>{date}</Fact>
        </View>
      )}
      {starts === null ? null : (
        <View className="min-w-[45%] flex-1">
          <Fact name="time" label={t("home.workHome.fact.starts")}>{starts}</Fact>
        </View>
      )}
      {duration === null ? null : (
        <View className="min-w-[45%] flex-1">
          <Fact name="time" label={t("home.workHome.fact.duration")}>{duration}</Fact>
        </View>
      )}
      {item.areaLabel === null ? null : (
        <View className="min-w-[45%] flex-1">
          <Fact name="distance" label={t("apply.employer.field.area.label")}>{item.areaLabel}</Fact>
        </View>
      )}
    </View>
  );
}

function CardLink({ item, className, children }: { item: WorkItem; className: string; children: ReactNode }) {
  const router = useRouter();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={cardLabel(item)}
      onPress={() => router.push(item.href as never)}
      className={className}
    >
      {children}
    </Pressable>
  );
}

/**
 * An A1 visit offer, answered on the card itself: one tap on "Take this job" accepts it.
 *
 * Owner report, 2 December 2026: the whole card was a link, so "Take this job" only opened the
 * offer list and the Partner had to press it a second time while the clock ran. Accepting has
 * been final since 5 November, and this sends the same command as the list's own button
 * (`useOfferCommand`, one stable idempotency key per offer), so a double tap cannot accept twice.
 * Crew offers never come here: they commit a crew for days and keep their confirmation.
 */
function DirectOfferCard({ item, offerId }: { item: WorkItem; offerId: string }) {
  const t = useT();
  const router = useRouter();
  const { notify } = useToast();
  const command = useOfferCommand();
  const countdown = useServerCountdown(item.respondsBy, 1000);
  if (countdown?.isExpired) return null;

  const busy = command.isPending;
  const failure = command.isError ? describeOfferFailure(command.error) : null;

  function answer(action: "accept" | "decline") {
    command.mutate(
      { offerId, action },
      {
        onSuccess: (offer) => {
          if (action !== "accept") return;
          Vibration.vibrate(60);
          // The answer is the alert's job now: stop any ring still going for this offer.
          cancelJobAlert(offerId);
          if (offer.booking_id) router.push(`/work/jobs/${offer.booking_id}` as never);
          else notify(t("home.workHome.liveOffer.yours"), "success");
        },
      },
    );
  }

  return (
    <View className={cn(CARD, "bg-action")}>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={cardLabel(item)}
        onPress={() => router.push(item.href as never)}
        className="flex-col gap-2.75"
      >
        <View className="flex-row items-center gap-2.75">
          <View className={cn(TILE, "bg-surface")}>
            <Pictogram name="now" size="lg" className="text-text" />
          </View>
          <View className="min-w-0 flex-1 flex-col gap-0.5">
            <CardTitle item={item} />
            <View className="flex-row items-baseline gap-2">
              <Text className="text-3xl font-extrabold leading-none tracking-[-0.02em] text-text">{money(item.amountPaise)}</Text>
              {item.amountLabel === null ? null : (
                <Text className="text-xs font-bold uppercase tracking-[0.04em] text-text opacity-70">{item.amountLabel}</Text>
              )}
            </View>
          </View>
          {countdown ? <CountdownDial countdown={countdown} /> : null}
        </View>
        <ScheduleFacts item={item} />
      </Pressable>

      {failure ? (
        <Text accessibilityLiveRegion="polite" className="rounded-[0.8125rem] bg-surface px-3 py-2 text-sm font-semibold text-danger-text">
          {failure}
        </Text>
      ) : null}

      <Pressable
        accessibilityRole="button"
        accessibilityState={{ busy, disabled: busy }}
        disabled={busy}
        onPress={() => answer("accept")}
        className={cn(BAR, "bg-surface active:opacity-80", busy && "opacity-80")}
      >
        {busy ? (
          <>
            <Spinner size="sm" />
            <Text className="text-base font-bold text-text">{t("home.workHome.liveOffer.taking")}</Text>
          </>
        ) : (
          <>
            <Pictogram name="yes" size="md" className="text-success-text" />
            <Text className="text-base font-bold text-text">{t("home.workHome.liveOffer.cta")}</Text>
          </>
        )}
      </Pressable>

      <View className="flex-row items-center justify-between px-1">
        <Pressable accessibilityRole="button" disabled={busy} onPress={() => answer("decline")} className="min-h-11 justify-center">
          <Text className="text-sm font-semibold text-text underline">{t("home.workHome.liveOffer.decline")}</Text>
        </Pressable>
        <Pressable accessibilityRole="link" onPress={() => router.push(item.href as never)} className="min-h-11 justify-center">
          <Text className="text-sm font-semibold text-text underline">{t("home.workHome.liveOffer.details")}</Text>
        </Pressable>
      </View>
    </View>
  );
}

function LiveOfferCard({ item }: { item: WorkItem }) {
  const t = useT();
  const countdown = useServerCountdown(item.respondsBy, 1000);
  if (countdown?.isExpired) return null;
  return (
    <CardLink item={item} className={cn(CARD, "bg-action")}>
      <View className="flex-row items-center gap-2.75">
        <View className={cn(TILE, "bg-surface")}>
          <Pictogram name="now" size="lg" className="text-text" />
        </View>
        <View className="min-w-0 flex-1 flex-col gap-0.5">
          <CardTitle item={item} />
          <View className="flex-row items-baseline gap-2">
            <Text className="text-[1.875rem] font-extrabold leading-none tracking-[-0.02em] text-text">{money(item.amountPaise)}</Text>
            {item.amountLabel === null ? null : (
              <Text className="text-xs font-bold uppercase tracking-[0.04em] text-text opacity-70">{item.amountLabel}</Text>
            )}
          </View>
        </View>
        {countdown ? <CountdownDial countdown={countdown} /> : null}
      </View>
      <ScheduleFacts item={item} />
      <View className={cn(BAR, "bg-surface")}>
        <Pictogram name="yes" size="md" className="text-success-text" />
        <Text className="text-base font-bold text-text">{t("home.workHome.liveOffer.cta")}</Text>
      </View>
    </CardLink>
  );
}

const STATE_TONE: Record<WorkItem["urgency"], "warning" | "action" | "info" | "neutral" | "success"> = {
  live: "warning",
  late: "warning",
  needs_price: "action",
  doing: "info",
  answered: "neutral",
  settled: "success",
  not_chosen: "neutral",
  closed: "neutral",
};

function CardTitle({ item }: { item: WorkItem }) {
  return (
    <View className="min-w-0 flex-col gap-1">
      <Text className="text-base font-semibold leading-snug text-text">{item.title}</Text>
      {item.stateLabel === null ? null : (
        <Badge tone={STATE_TONE[item.urgency]} className="w-fit">{item.stateLabel}</Badge>
      )}
    </View>
  );
}

function CountdownDial({ countdown }: { countdown: Countdown }) {
  return (
    <View className="h-13.5 w-13.5 shrink-0 items-center justify-center rounded-full bg-text/13" accessibilityLabel={countdown.announce}>
      <Text className="text-sm font-extrabold tracking-[-0.02em] text-text">{countdown.display}</Text>
    </View>
  );
}

function NeedsPriceCard({ item }: { item: WorkItem }) {
  const t = useT();
  const at = whenLabel(item);
  return (
    <CardLink item={item} className={cn(CARD, "border border-line bg-surface")}>
      <View className="flex-row items-center gap-2.75">
        <View className={cn(TILE, "bg-surface-sunken")}>
          <Pictogram name="new" size="lg" className="text-signal-700" />
        </View>
        <View className="min-w-0 flex-1 flex-col gap-0.75">
          <CardTitle item={item} />
          <View className="flex-col gap-1">
            {item.areaLabel ? <Fact name="distance" label={t("home.workHome.needsPrice.near")}>{item.areaLabel}</Fact> : null}
            {at ? <Fact name={item.whenIsDay ? "date" : "time"} label={t("home.workHome.needsPrice.requested")}>{at}</Fact> : null}
          </View>
        </View>
      </View>
      <View className={cn(BAR, "bg-action")}>
        <Pictogram name="go" size="md" className="text-action-text" />
        <Text className="text-base font-bold text-action-text">{item.actionLabel ?? "Review request"}</Text>
      </View>
    </CardLink>
  );
}

function DoingCard({ item }: { item: WorkItem }) {
  const t = useT();
  return (
    <CardLink item={item} className={cn(CARD, "border border-line border-l-[6px] border-l-action-secondary bg-surface")}>
      <View className="flex-row items-center gap-2.75">
        <View className={cn(TILE, "bg-navy-500")}>
          <Pictogram name="doing" size="lg" className="text-surface" />
        </View>
        <View className="min-w-0 flex-1 flex-col gap-1">
          <CardTitle item={item} />
          {item.amountPaise === null ? null : (
            <View className="flex-row items-baseline gap-2">
              <Text className="text-[1.5rem] font-extrabold leading-none tracking-[-0.02em] text-text">{money(item.amountPaise)}</Text>
              {item.amountLabel === null ? null : (
                <Text className="text-xs font-bold uppercase tracking-[0.04em] text-text-muted">{item.amountLabel}</Text>
              )}
            </View>
          )}
        </View>
      </View>
      {item.whenIso !== null || item.durationMinutes !== null || item.areaLabel !== null ? (
        <View className="rounded-xl bg-surface-sunken px-3 py-2.5">
          <ScheduleFacts item={item} />
        </View>
      ) : null}
      <View className={cn(BAR, "bg-action-secondary")}>
        <Pictogram name="go" size="md" className="text-action-secondary-text" />
        <Text className="text-base font-bold text-action-secondary-text">{t("home.workHome.doing.cta")}</Text>
      </View>
    </CardLink>
  );
}

function SettledCard({ item }: { item: WorkItem }) {
  const date = dateLabel(item);
  const starts = startTimeLabel(item);
  const settlementCopy =
    item.kind === "engagement"
      ? item.amountLabel === "Collected directly"
        ? "Paid directly by customer"
        : "Work completed"
      : "Held until payout";
  return (
    <CardLink item={item} className="min-h-14 flex-row items-center gap-3 rounded-card border border-success-line bg-success-surface px-3.5 py-2.75">
      <View className="h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-success-text">
        <Pictogram name="done" size="md" className="text-surface" />
      </View>
      <View className="min-w-0 flex-1 flex-col gap-px">
        <Text className="text-[0.9375rem] font-semibold leading-snug text-success-text">{item.title}</Text>
        {date === null ? null : (
          <View className="flex-row items-center gap-1">
            <Pictogram name="time" size="xs" className="shrink-0 text-success-text" />
            <Text className="text-xs font-semibold text-success-text opacity-75">
              {starts === null ? date : `${date} · ${starts}`}
            </Text>
          </View>
        )}
        <View className="flex-row items-center gap-1">
          <Pictogram name="held" size="xs" className="shrink-0 text-success-text" />
          <Text className="text-xs font-semibold text-success-text opacity-75">{settlementCopy}</Text>
        </View>
      </View>
      {item.amountPaise === null ? null : (
        <Text className="text-[1.375rem] font-extrabold leading-none tracking-[-0.02em] text-success-text">{money(item.amountPaise)}</Text>
      )}
    </CardLink>
  );
}

function AnsweredCard({ item }: { item: WorkItem }) {
  return (
    <CardLink item={item} className="min-h-14 flex-row items-center gap-3 rounded-card border border-info-line bg-info-surface px-3.5 py-2.75">
      <View className="h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-info-text">
        <Pictogram name="price" size="md" className="text-surface" />
      </View>
      <View className="min-w-0 flex-1 flex-col gap-px">
        <Text className="text-[0.9375rem] font-semibold leading-snug text-info-text">{item.title}</Text>
        <Text className="text-xs font-semibold text-info-text opacity-75">{item.stateLabel}</Text>
      </View>
      <Pictogram name="go" size="sm" className="shrink-0 text-info-text" />
    </CardLink>
  );
}

function OutcomeCard({ item }: { item: WorkItem }) {
  return (
    <CardLink item={item} className="min-h-14 flex-row items-center gap-3 rounded-card border border-line bg-surface px-3.5 py-2.75">
      <View className="h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-surface-sunken">
        <Pictogram name="no" size="md" className="text-text-muted" />
      </View>
      <View className="min-w-0 flex-1 flex-col gap-px">
        <Text className="text-[0.9375rem] font-semibold leading-snug text-text">{item.title}</Text>
        <Text className="text-xs font-semibold text-text-muted">{item.stateLabel}</Text>
      </View>
      <Pictogram name="go" size="sm" className="shrink-0 text-text-muted" />
    </CardLink>
  );
}
