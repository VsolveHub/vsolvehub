import { serverClock } from "@vsolve/api-client";
import { describeError } from "@vsolve/query/native";
import { Badge, Button, COLOR_TOKENS, Sheet, Text, cn, useT } from "@vsolve/mobile-ui";
import { ChevronRight } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { useRequestMoreTime, type PartnerVisit } from "@/features/work/queries";

import { moreTimeView, type MoreTimeOption } from "../model/more-time";
import { Pictogram } from "./pictogram";
import { ReleaseAction } from "./release-action";

function clock(iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  return new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit" }).format(at);
}

/**
 * Running late, on the job screen (owner decision, 1 December 2026).
 *
 * Before: a partner whose "On my way" had closed saw a red English sentence and support's phone
 * number. Now the screen always has a way forward — say how late you will be (the customer is told,
 * or asked to wait), see their answer, or hand the job back — and the server decides each state.
 */
export function RunningLateCard({ visit }: { readonly visit: PartnerVisit }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const view = moreTimeView(visit, serverClock.now());

  if (view.kind === "hidden") return null;

  const options = "options" in view ? view.options : [];
  const sheet =
    options.length > 0 ? (
      <MoreTimeSheet visit={visit} options={options} open={open} onOpenChange={setOpen} beforeStart={view.kind === "offer" && view.beforeStart} />
    ) : null;

  if (view.kind === "offer" && !view.closed) {
    return (
      <>
        <View className="overflow-hidden rounded-card border border-line bg-surface">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("work.moreTime.runningLate")}
            onPress={() => setOpen(true)}
            className="min-h-16 flex-row items-center gap-3 px-4 py-3 active:bg-surface-sunken"
          >
            <View className="h-10 w-10 items-center justify-center rounded-full bg-warning-surface">
              <Pictogram name="time" size="sm" className="text-warning-text" />
            </View>
            <View className="min-w-0 flex-1">
              <Text className="font-semibold text-text">{t("work.moreTime.runningLate")}</Text>
              <Text className="text-xs leading-5 text-text-secondary">{t("work.moreTime.runningLateHint")}</Text>
            </View>
            <ChevronRight size={20} color={COLOR_TOKENS.textMuted} />
          </Pressable>
        </View>
        {sheet}
      </>
    );
  }

  if (view.kind === "offer") {
    return (
      <>
        <View className="gap-3 rounded-card border border-warning-line bg-warning-surface p-4">
          <Text className="text-base font-extrabold text-text">{t("work.moreTime.askTitle")}</Text>
          <Text className="text-sm leading-relaxed text-text-secondary">{t("work.moreTime.askHint")}</Text>
          <Button variant="primary" size="lg" block onPress={() => setOpen(true)}>
            {t("work.moreTime.askButton")}
          </Button>
          <View className="overflow-hidden rounded-xl border border-line bg-surface">
            <ReleaseAction visit={visit} />
          </View>
        </View>
        {sheet}
      </>
    );
  }

  if (view.kind === "waiting") {
    return (
      <View accessibilityLiveRegion="polite" className="gap-1 rounded-card border border-info-line bg-info-surface p-4">
        <View className="flex-row items-center gap-2">
          <Pictogram name="time" size="sm" className="shrink-0 text-info-text" />
          <Text className="min-w-0 flex-1 text-sm font-bold text-info-text">{t("work.moreTime.waiting", { time: clock(view.arriveBy) })}</Text>
        </View>
        {view.answerBy ? <Text className="text-sm leading-5 text-text-secondary">{t("work.moreTime.waitingUntil", { time: clock(view.answerBy) })}</Text> : null}
      </View>
    );
  }

  if (view.kind === "allowed") {
    return (
      <View className="flex-row items-center gap-2 rounded-card bg-success-surface px-4 py-3">
        <Pictogram name="done" size="sm" className="shrink-0 text-success-text" />
        <Text className="min-w-0 flex-1 text-sm font-semibold text-success-text">{t("work.moreTime.allowed", { time: clock(view.arriveBy) })}</Text>
      </View>
    );
  }

  if (view.kind === "told") {
    return (
      <>
        <View className="gap-2 rounded-card border border-line bg-surface p-4">
          <Text className="text-sm font-semibold text-text">{t("work.moreTime.told", { time: clock(view.arriveBy) })}</Text>
          {options.length > 0 ? (
            <Button variant="outline" onPress={() => setOpen(true)}>
              {t("work.moreTime.runningLate")}
            </Button>
          ) : null}
        </View>
        {sheet}
      </>
    );
  }

  if (view.kind === "expired") {
    return (
      <>
        <View className="gap-3 rounded-card border border-warning-line bg-warning-surface p-4">
          <Text className="text-sm font-semibold leading-5 text-text">{t("work.moreTime.expired")}</Text>
          {options.length > 0 ? (
            <Button variant="outline" onPress={() => setOpen(true)}>
              {t("work.moreTime.askButton")}
            </Button>
          ) : null}
        </View>
        {sheet}
      </>
    );
  }

  return (
    <View className="gap-3 rounded-card border border-warning-line bg-warning-surface p-4">
      <Text className="text-sm font-semibold leading-5 text-text">
        {view.reason === "NO_ASKS_LEFT" ? t("work.moreTime.noAsksLeft") : t("work.moreTime.tooLate")}
      </Text>
      <View className="overflow-hidden rounded-xl border border-line bg-surface">
        <ReleaseAction visit={visit} />
      </View>
    </View>
  );
}

function MoreTimeSheet({
  visit,
  options,
  open,
  onOpenChange,
  beforeStart,
}: {
  readonly visit: PartnerVisit;
  readonly options: readonly MoreTimeOption[];
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly beforeStart: boolean;
}) {
  const t = useT();
  const ask = useRequestMoreTime();
  const [picked, setPicked] = useState<number | null>(null);

  const close = () => {
    onOpenChange(false);
    setPicked(null);
    ask.reset();
  };

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => (next ? onOpenChange(true) : close())}
      title={t("work.moreTime.sheetTitle")}
      description={beforeStart ? t("work.moreTime.tellEarly") : t("work.moreTime.runningLateHint")}
      footer={
        <Button
          variant="primary"
          size="lg"
          block
          disabled={picked === null}
          loading={ask.isPending}
          loadingLabel={t("proposal.tap.sending")}
          onPress={() => {
            if (picked === null) return;
            ask.mutate({ bookingId: visit.id, expectedVersion: visit.version, minutes: picked }, { onSuccess: close });
          }}
        >
          {t("work.moreTime.send")}
        </Button>
      }
    >
      <View className="gap-2">
        {options.map((option) => {
          const selected = picked === option.minutes;
          return (
            <Pressable
              key={option.minutes}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              accessibilityLabel={t("work.moreTime.option", { time: clock(option.arrive_by) })}
              onPress={() => setPicked(option.minutes)}
              className={cn(
                "min-h-14 flex-row items-center gap-3 rounded-2xl border px-4 py-3",
                selected ? "border-action bg-action-soft" : "border-line bg-surface active:bg-surface-sunken",
              )}
            >
              <View className="min-w-0 flex-1">
                <Text className="text-base font-bold text-text">{t("work.moreTime.option", { time: clock(option.arrive_by) })}</Text>
                <Text className="text-xs text-text-secondary">{t("work.moreTime.optionPlus", { minutes: String(option.minutes) })}</Text>
              </View>
              {option.needs_customer_ok ? <Badge tone="warning">{t("work.moreTime.needsOk")}</Badge> : null}
            </Pressable>
          );
        })}
        {ask.error ? <Text className="text-sm text-danger-text">{describeError(ask.error, "mutation").message}</Text> : null}
      </View>
    </Sheet>
  );
}
