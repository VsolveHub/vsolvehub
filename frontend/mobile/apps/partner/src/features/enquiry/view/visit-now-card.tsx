// Ported from frontend/apps/partner/features/visit/view/visit-now-card.tsx
import { Badge, Card, ErrorState, FactTile, Readout, Spinner, Text, formatMoney, useT, useTranslator } from "@vsolve/mobile-ui";
import { Pressable, View } from "react-native";

import type { EnquiryRecord } from "@/features/enquiry/model/wire";
import { timeOnlyInZone } from "@/features/visit/model/visit-clock";
import type { SiteVisitStatus } from "@/features/visit/model/visit-state";
import { Pictogram, type PictogramName } from "@/features/work-stack/view/pictogram";

import type { VisitDayControls } from "./use-visit-day";

// Same wording as the website's lib/format timeAgo: "Today, 8:00 am" or "02 Sept 2026, 8:00 am".
function timeAgo(value: string, t: ReturnType<typeof useT>): string {
  const date = new Date(value);
  const today = new Date();
  const time = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit" }).format(date);
  return date.toDateString() === today.toDateString()
    ? t("common.format.todayAt", { time })
    : `${new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric" }).format(date)}, ${time}`;
}

export function VisitNowCard({
  controls,
  enquiry,
  estimateSubmitted = false,
  isRefreshing = false,
}: {
  readonly controls: VisitDayControls;
  readonly enquiry: EnquiryRecord;
  readonly estimateSubmitted?: boolean;
  readonly isRefreshing?: boolean;
}) {
  const t = useT();
  const { locale } = useTranslator();
  const { visit, status, timing } = controls;
  return (
    <Card className="flex-col gap-4 p-4">
      <View className="flex-row flex-wrap items-center justify-between gap-2">
        <Text className="text-lg font-bold text-text">{t("visit.nowCard.title")}</Text>
        <Badge tone={TONE[status.tone]} dot>{status.label}</Badge>
      </View>
      <VisitProgress status={visit.status} />
      {visit.status === "REQUESTED" ? <HeldVisit approximateArea={enquiry.approximateArea} isRefreshing={isRefreshing} /> : null}
      {visit.status === "SCHEDULED" && timing ? (
        <View className="gap-3">
          <WhenBlock
            headline={t("visit.nowCard.whenHeadline", { day: timing.dayLabel, time: timing.timeLabel })}
            detail={[timing.fullLabel, timing.durationLabel].filter(Boolean).join(" · ")}
            note={timing.relative}
            tone={timing.isVisitDay ? "action" : "neutral"}
          />
          {timing.leaveBy ? <SetOffBy leaveBy={timing.leaveBy} /> : null}
          {controls.canStartArrival ? null : (
            <View className="flex-row flex-wrap items-center justify-between gap-2 rounded-card border border-line bg-surface-sunken px-3 py-2.5">
              <Text className="text-xs leading-5 text-text-secondary">{t("visit.nowCard.arrivalOpensOnDay")}</Text>
              {controls.overrideArrivalGate === null ? null : (
                <Pressable accessibilityRole="button" onPress={controls.overrideArrivalGate} className="rounded-control border border-dashed border-line px-2.5 py-1">
                  <Text className="text-xs font-bold uppercase tracking-wide text-text-muted">{t("visit.nowCard.openAnywayDev")}</Text>
                </Pressable>
              )}
            </View>
          )}
        </View>
      ) : null}
      {visit.status === "IN_PROGRESS" ? (
        <View className="gap-3">
          <WhenBlock
            headline={
              visit.arrival_confirmed_at
                ? t("visit.nowCard.onSiteSince", { time: timeOnlyInZone(visit.arrival_confirmed_at, visit.timezone, locale) })
                : t("visit.nowCard.onSite")
            }
            detail={timing?.durationLabel ?? null}
            note={null}
            tone="action"
          />
          <Text className="text-sm leading-5 text-text-secondary">{t("visit.nowCard.estimateTimerStarts")}</Text>
        </View>
      ) : null}
      {visit.status === "COMPLETED" ? <CompletedVisit controls={controls} enquiry={enquiry} estimateSubmitted={estimateSubmitted} /> : null}
      {timing?.zoneUnsupported ? (
        <Text className="text-xs leading-5 text-text-muted">{t("visit.nowCard.checkTimezone", { timezone: visit.timezone })}</Text>
      ) : null}
      {visit.cancellation_reason_code ? (
        <Text className="text-sm leading-6 text-text-secondary">{t("visit.nowCard.recordedReason", { reason: visit.cancellation_reason_code.replace(/[_-]+/g, " ") })}</Text>
      ) : null}
      {controls.failure ? (
        <ErrorState
          inline
          title={controls.failure.title}
          message={controls.failure.message}
          severity={controls.failure.severity}
          actionLabel={t("common.tryAgain")}
          onAction={controls.resetFailure}
          reference={controls.failure.reference}
        />
      ) : null}
    </Card>
  );
}

const TONE = { action: "action", progress: "info", settled: "neutral", gone: "neutral" } as const;

// The leave-by time is bold inside one translated sentence, so the sentence is split around it.
function SetOffBy({ leaveBy }: { readonly leaveBy: string }) {
  const t = useT();
  const [before, after = ""] = t("visit.nowCard.setOffBy", { time: "\u0000" }).split("\u0000");
  return (
    <Text className="text-sm leading-5 text-text-secondary">
      {before}
      <Text className="font-bold text-text">{leaveBy}</Text>
      {after}
    </Text>
  );
}

function WhenBlock({ headline, detail, note, tone }: { readonly headline: string; readonly detail: string | null; readonly note: string | null; readonly tone: "action" | "neutral" }) {
  return (
    <View className={tone === "action" ? "items-center gap-1 rounded-card border border-action-line bg-action-surface px-4 py-4" : "items-center gap-1 rounded-card border border-line bg-surface-sunken px-4 py-4"}>
      <Text className="text-center text-xl font-extrabold tracking-[-0.02em] text-text">{headline}</Text>
      {detail === null || detail === "" ? null : <Text className="text-center text-sm font-semibold text-text-secondary">{detail}</Text>}
      {note === null ? null : <Text className="text-center text-sm font-bold text-action-secondary">{note}</Text>}
    </View>
  );
}

function CompletedVisit({ controls, enquiry, estimateSubmitted }: { readonly controls: VisitDayControls; readonly enquiry: EnquiryRecord; readonly estimateSubmitted: boolean }) {
  const t = useT();
  const { visit, estimateCountdown } = controls;
  return (
    <View className="flex-col gap-3">
      {estimateSubmitted ? (
        <Text className="text-sm font-semibold leading-5 text-success-text">{t("visit.nowCard.estimateSubmitted")}</Text>
      ) : visit.estimate_due_at && estimateCountdown ? (
        <Readout
          label={t("visit.nowCard.estimateDueIn")}
          value={estimateCountdown.isExpired ? t("visit.nowCard.pastDue") : estimateCountdown.display}
          announce={estimateCountdown.isExpired ? t("visit.nowCard.estimateWindowPassed") : estimateCountdown.announce}
          tone={estimateCountdown.isExpired ? "danger" : "warning"}
          size="sm"
          caption={t("visit.nowCard.dueAt", { when: timeAgo(visit.estimate_due_at, t) })}
        />
      ) : null}
      <Text className="text-sm leading-5 text-text-secondary">
        {visit.completed_at ? t("visit.nowCard.visitClosedAt", { when: timeAgo(visit.completed_at, t) }) : ""}
        {estimateSubmitted ? t("visit.nowCard.canRevise") : t("visit.nowCard.sendBeforeTimerEnds")}
      </Text>
      {enquiry.fixedVisitEarningPaise === null ? null : (
        <Text className="text-sm font-semibold text-text">{t("visit.nowCard.visitFeeEarned", { amount: formatMoney(enquiry.fixedVisitEarningPaise) })}</Text>
      )}
    </View>
  );
}

function HeldVisit({ approximateArea, isRefreshing }: { readonly approximateArea: string; readonly isRefreshing: boolean }) {
  const t = useT();
  return (
    <View accessibilityLiveRegion="polite" className="flex-col gap-3">
      <View className="items-center gap-1.5">
        <View className="h-14 w-14 items-center justify-center rounded-full bg-success-surface">
          <Pictogram name="yes" size="lg" className="text-success-text" />
        </View>
        <Text className="text-lg font-extrabold tracking-[-0.02em] text-text">{t("visit.nowCard.held.visitIsYours")}</Text>
      </View>
      <View className="flex-row gap-3 rounded-card border border-warning-line bg-warning-surface p-3.5">
        <Pictogram name="later" size="md" className="text-warning-text" />
        <View className="min-w-0 flex-1">
          <Text className="text-[15px] font-extrabold tracking-[-0.015em] text-warning-text">{t("visit.nowCard.held.doNotTravel")}</Text>
          <Text className="mt-1 text-[12.5px] leading-[18px] text-warning-text">{t("visit.nowCard.held.waitingForPayment")}</Text>
        </View>
        {isRefreshing ? <Spinner size="sm" /> : null}
      </View>
      <FactTile locked icon={<Pictogram name="site" size="sm" className="text-text-muted" />} label={t("visit.nowCard.held.exactAddress")} value={approximateArea.trim() === "" ? t("visit.nowCard.held.afterPayment") : t("visit.nowCard.held.areaAfterPayment", { area: approximateArea })} />
      <FactTile locked icon={<Pictogram name="call" size="sm" className="text-text-muted" />} label={t("visit.nowCard.held.customerPhone")} value={t("visit.nowCard.held.afterPayment")} />
    </View>
  );
}

const PROGRESS_STEPS: readonly { readonly label: string; readonly icon: PictogramName }[] = [
  { label: "visit.progress.visit", icon: "date" },
  { label: "visit.progress.onSite", icon: "site" },
  { label: "visit.progress.estimate", icon: "price" },
];

// Same rule as the website: no steps once the visit was cancelled or somebody did not show up.
export function VisitProgress({ status }: { readonly status: SiteVisitStatus }) {
  const t = useT();
  if (status === "CANCELLED" || status === "VENDOR_NO_SHOW" || status === "CUSTOMER_NO_SHOW") {
    return null;
  }
  const current = status === "COMPLETED" ? 2 : status === "IN_PROGRESS" ? 1 : 0;
  return (
    <View accessibilityLabel={t("visit.progress.ariaLabel")} className="flex-row gap-2">
      {PROGRESS_STEPS.map((step, index) => {
        const complete = index < current;
        const active = index === current;
        return (
          <View key={step.label} accessibilityState={{ selected: active }} className="min-w-0 flex-1 items-center gap-1.5">
            <View
              className={
                complete
                  ? "h-11 w-11 items-center justify-center rounded-2xl border border-success-line bg-success-surface"
                  : active
                    ? "h-11 w-11 items-center justify-center rounded-2xl border border-action-line bg-action-surface"
                    : "h-11 w-11 items-center justify-center rounded-2xl border border-line bg-surface-sunken"
              }
            >
              <Pictogram
                name={complete ? "done" : step.icon}
                size="md"
                className={complete ? "text-success-text" : active ? "text-action-secondary" : "text-text-muted"}
              />
            </View>
            <Text className={active ? "text-center text-xs font-bold text-text" : "text-center text-xs font-bold text-text-muted"}>
              {t(step.label)}
            </Text>
          </View>
        );
      })}
    </View>
  );
}
