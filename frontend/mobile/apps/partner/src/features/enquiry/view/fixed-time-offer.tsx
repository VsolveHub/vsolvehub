// Ported from frontend/apps/partner/features/visit/view/fixed-time-offer.tsx
// Phone layout (owner decision): one screen, no scrolling to decide, same pattern as the Technician offer.
import { describeError, useServerCountdown } from "@vsolve/query/native";
import { Button, COLOR_TOKENS, ErrorState, Sheet, Text, formatMoney, useT } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { BellOff, MessageCircle } from "lucide-react-native";
import { useEffect, useState, type ReactNode } from "react";
import { Pressable, ScrollView, View } from "react-native";
import Svg, { Circle } from "react-native-svg";

import { cancelJobAlert, ringsEveryJobOffer } from "@/features/job-alerts/native";
import { useOfferRingtone } from "@/features/notifications/use-offer-ringtone";
import type { DeclineReasonCode } from "@/features/enquiry/model/decline-reasons";
import type { EnquiryRecord } from "@/features/enquiry/model/wire";
import {
  isEnquiryExpired,
  isKycRequired,
  isSlotsExhausted,
  useAcceptEnquiry,
  useDeclineEnquiry,
} from "@/features/enquiry/queries";
import { describeVisitDuration } from "@/features/visit/model/slot-grid";
import { Pictogram } from "@/features/work-stack/view/pictogram";

const WORK_HOME = "/work/all";
/** How long "Another professional took this visit" stays before the screen closes. */
const TAKEN_CLOSE_MS = 3500;
/** More than this many characters of "what the customer needs" gets a "More" link. */
const NEEDS_PREVIEW_CHARS = 110;

/** "Mon, 22 Dec · 08:00 · 1 hour", in the phone's time zone. Shared with the ringing pop-up. */
export function describeFixedVisitWhen(startIso: string, durationMinutes: number | null): string {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const starts = new Date(startIso);
  const valid = !Number.isNaN(starts.getTime());
  const dateLabel = valid
    ? new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone }).format(starts)
    : startIso;
  const timeLabel = valid
    ? new Intl.DateTimeFormat("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone }).format(starts)
    : "";
  return [dateLabel, timeLabel, durationMinutes === null ? "" : describeVisitDuration(durationMinutes)]
    .filter((part) => part !== "")
    .join(" · ");
}

/** The reasons a Partner can give when passing. Shared with the ringing pop-up. */
export function PassReasonsSheet({
  open,
  onOpenChange,
  pending,
  onPick,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly pending: boolean;
  readonly onPick: (reasonCode: DeclineReasonCode) => void;
}) {
  const t = useT();
  const reasons: readonly { code: DeclineReasonCode; label: string }[] = [
    { code: "TOO_FAR", label: t("visit.fixedOffer.pass.tooFar") },
    { code: "NO_CAPACITY", label: t("visit.fixedOffer.pass.busy") },
    { code: "OUT_OF_SCOPE", label: t("visit.fixedOffer.pass.outOfScope") },
    { code: "OTHER", label: t("enquiryOffer.pass.noReason") },
  ];
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={t("visit.fixedOffer.whyPass")}
      dismissable={!pending}
      footer={
        <Button variant="outline" disabled={pending} onPress={() => onOpenChange(false)}>
          {t("visit.fixedOffer.keepOpen")}
        </Button>
      }
    >
      <View className="gap-2">
        {reasons.map((reason) => (
          <Pressable
            key={reason.code}
            accessibilityRole="button"
            disabled={pending}
            onPress={() => onPick(reason.code)}
            className="min-h-12 justify-center rounded-2xl border border-line px-3 py-2 active:bg-surface-sunken"
          >
            <Text className="text-base font-semibold text-text">{reason.label}</Text>
          </Pressable>
        ))}
      </View>
    </Sheet>
  );
}

/** The countdown as a ring that empties. The total is the time left when the screen opened. */
export function OfferCountdownRing({ deadlineIso, size = 104 }: { readonly deadlineIso: string | null; readonly size?: number }) {
  const t = useT();
  const countdown = useServerCountdown(deadlineIso, 1000);
  const [total, setTotal] = useState<number | null>(null);
  const remainingMs = countdown?.remainingMs ?? null;
  if (remainingMs !== null && (total === null || remainingMs > total)) setTotal(Math.max(remainingMs, 1));
  if (countdown === null) return null;
  const totalMs = Math.max(total ?? countdown.remainingMs, 1);
  const progress = countdown.isExpired ? 0 : Math.min(1, countdown.remainingMs / totalMs);
  const urgent = !countdown.isExpired && countdown.remainingMs <= 30_000;
  const stroke = 8;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  return (
    <View
      accessibilityRole="timer"
      accessibilityLabel={`${t("enquiryOffer.timeLeft")}: ${countdown.announce}`}
      style={{ width: size, height: size }}
      className="items-center justify-center self-center"
    >
      <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <Circle cx={size / 2} cy={size / 2} r={radius} stroke={COLOR_TOKENS.line} strokeWidth={stroke} fill="transparent" />
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={urgent ? COLOR_TOKENS.danger : COLOR_TOKENS.action}
          strokeWidth={stroke}
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - progress)}
          strokeLinecap="round"
          fill="transparent"
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </Svg>
      <View className="absolute inset-0 items-center justify-center px-4">
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          className={`text-xl font-extrabold ${countdown.isExpired ? "text-text-muted" : urgent ? "text-danger-text" : "text-text"}`}
        >
          {countdown.display}
        </Text>
      </View>
    </View>
  );
}

function FactRow({ icon, label, value, onPress }: { readonly icon: ReactNode; readonly label: string; readonly value: string; readonly onPress?: () => void }) {
  const body = (
    <View className="flex-row items-start gap-3 py-2">
      <View className="pt-0.5">{icon}</View>
      <View className="min-w-0 flex-1">
        <Text className="text-xs font-semibold uppercase tracking-wide text-text-muted">{label}</Text>
        <Text className="text-base font-bold leading-6 text-text">{value}</Text>
      </View>
    </View>
  );
  if (onPress === undefined) return body;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${value}`} onPress={onPress} className="active:opacity-70">
      {body}
    </Pressable>
  );
}

export function FixedTimeOffer({ enquiry, onMessage }: { readonly enquiry: EnquiryRecord; readonly onMessage?: () => void }) {
  const t = useT();
  const router = useRouter();
  const accept = useAcceptEnquiry(enquiry.id);
  const decline = useDeclineEnquiry(enquiry.id);
  const [passing, setPassing] = useState(false);
  const [showingArea, setShowingArea] = useState(false);
  const [showingNeeds, setShowingNeeds] = useState(false);
  const busy = accept.isPending || decline.isPending;
  const countdown = useServerCountdown(enquiry.respondsBy, 1000);
  const expired = countdown?.isExpired === true || isEnquiryExpired(accept.error);
  const taken = isSlotsExhausted(accept.error);
  const answerable = enquiry.status === "INVITED" && !expired && !taken;
  // Rings like the Technician offer. A build with the native job alert already rings, so no second sound.
  const ring = useOfferRingtone(answerable && !ringsEveryJobOffer());

  useEffect(() => {
    if (!taken) return undefined;
    const timer = setTimeout(() => router.replace(WORK_HOME as never), TAKEN_CLOSE_MS);
    return () => clearTimeout(timer);
  }, [taken, router]);

  if (enquiry.fixedVisitStart === null) {
    return (
      <ErrorState
        inline
        severity="info"
        title={t("visit.fixedOffer.noTime.title")}
        message={t("visit.fixedOffer.noTime.message")}
      />
    );
  }

  const whenLabel = describeFixedVisitWhen(enquiry.fixedVisitStart, enquiry.fixedVisitDurationMinutes);
  const area = enquiry.approximateArea.trim();
  const needs = enquiry.brief.filter((line) => line.value.trim() !== "");
  const needsText = needs.map((line) => line.value.trim()).join(", ");
  const needsIsLong = needsText.length > NEEDS_PREVIEW_CHARS;

  const failure = accept.isError && !taken && !expired ? describeError(accept.error, "mutation") : null;
  const kycGate = isKycRequired(accept.error);

  function take() {
    ring.silence();
    accept.mutate(undefined, { onSuccess: () => cancelJobAlert(enquiry.id) });
  }

  function pass(reasonCode: DeclineReasonCode) {
    ring.silence();
    decline.mutate(
      { reasonCode },
      {
        onSuccess: () => {
          cancelJobAlert(enquiry.id);
          setPassing(false);
          router.replace(WORK_HOME as never);
        },
      },
    );
  }

  return (
    <View className="flex-1 bg-canvas">
      <ScrollView className="flex-1" contentContainerClassName="gap-3 px-4 pb-4 pt-3">
        <View className="flex-row items-center justify-between gap-2">
          <Text className="min-w-0 flex-1 text-xs font-bold uppercase tracking-wide text-text-secondary">{t("enquiryOffer.label")}</Text>
          {answerable && !ring.silenced && !ringsEveryJobOffer() ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("screens.silence")}
              onPress={ring.silence}
              className="min-h-touch min-w-touch items-center justify-center rounded-full active:bg-surface-sunken"
            >
              <BellOff size={20} color={COLOR_TOKENS.textMuted} />
            </Pressable>
          ) : null}
          {onMessage ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("stays.enquiry.message")}
              onPress={onMessage}
              className="min-h-touch min-w-touch items-center justify-center rounded-full active:bg-surface-sunken"
            >
              <MessageCircle size={22} color={COLOR_TOKENS.action} />
            </Pressable>
          ) : null}
        </View>

        {!expired && !taken ? <OfferCountdownRing deadlineIso={enquiry.respondsBy} /> : null}

        {enquiry.fixedVisitEarningPaise === null ? null : (
          <Text className="text-center text-2xl font-extrabold leading-8 text-text">
            {t("enquiryOffer.earn", { amount: formatMoney(enquiry.fixedVisitEarningPaise) })}
          </Text>
        )}

        <View className="rounded-card border border-line bg-surface px-4">
          <FactRow icon={<Pictogram name="papers" size="md" />} label={t("visit.fixedOffer.service")} value={enquiry.serviceName} />
          <View className="h-px bg-line" />
          <FactRow
            icon={<Pictogram name="distance" size="md" />}
            label={t("visit.fixedOffer.area")}
            value={area === "" ? t("visit.fixedOffer.notGiven") : area}
            onPress={() => setShowingArea(true)}
          />
          <View className="h-px bg-line" />
          <FactRow icon={<Pictogram name="date" size="md" />} label={t("visit.fixedOffer.date")} value={whenLabel} />
        </View>

        {needsText === "" ? null : (
          <View className="gap-1">
            <Text className="text-xs font-semibold uppercase tracking-wide text-text-muted">{t("enquiryOffer.needs")}</Text>
            <Text numberOfLines={needsIsLong ? 3 : undefined} className="text-base leading-6 text-text">
              {needsText}
            </Text>
            {needsIsLong ? (
              <Pressable accessibilityRole="button" onPress={() => setShowingNeeds(true)} className="min-h-touch justify-center self-start">
                <Text className="text-base font-bold text-action-text">{t("enquiryOffer.more")}</Text>
              </Pressable>
            ) : null}
          </View>
        )}

        {taken ? (
          <ErrorState inline severity="warning" title={t("enquiryOffer.taken")} message={t("visit.fixedOffer.taken.message")} />
        ) : null}
        {failure !== null ? (
          <ErrorState
            inline
            severity={failure.severity}
            title={failure.title}
            message={failure.message}
            actionLabel={kycGate ? t("enquiry.detail.kyc.action") : undefined}
            onAction={kycGate ? () => router.push("/me/documents" as never) : undefined}
            reference={failure.reference}
          />
        ) : null}
        {decline.isError ? <ErrorState inline severity="warning" title={describeError(decline.error, "mutation").title} message={describeError(decline.error, "mutation").message} /> : null}
      </ScrollView>

      <View className="gap-2 border-t border-line bg-surface px-4 pb-5 pt-3">
        {expired ? (
          <>
            <Text className="text-center text-base font-bold text-text">{t("enquiryOffer.expired.title")}</Text>
            <Text className="text-center text-sm leading-5 text-text-secondary">{t("enquiryOffer.expired.message")}</Text>
            <Button size="xl" onPress={() => router.replace(WORK_HOME as never)}>{t("visit.screen.backToWork")}</Button>
          </>
        ) : taken ? (
          <Button size="xl" onPress={() => router.replace(WORK_HOME as never)}>{t("visit.screen.backToWork")}</Button>
        ) : (
          <>
            <Button size="xl" disabled={busy || !answerable} loading={accept.isPending} loadingLabel={t("visit.fixedOffer.accepting")} onPress={take}>
              {t("visit.fixedOffer.take")}
            </Button>
            <Button variant="outline" size="lg" disabled={busy || !answerable} loading={decline.isPending} loadingLabel={t("visit.fixedOffer.passing")} onPress={() => setPassing(true)}>
              {t("visit.fixedOffer.pass")}
            </Button>
          </>
        )}
      </View>

      <PassReasonsSheet open={passing} onOpenChange={setPassing} pending={decline.isPending} onPick={pass} />
      <Sheet open={showingArea} onOpenChange={setShowingArea} title={t("visit.fixedOffer.location.title")} description={t("visit.fixedOffer.location.description")}>
        <View className="gap-3">
          <View>
            <Text className="text-xs font-semibold uppercase tracking-wide text-text-muted">{t("visit.fixedOffer.location.areaLabel")}</Text>
            <Text className="text-base font-bold leading-6 text-text">{area === "" ? t("visit.fixedOffer.notGiven") : area}</Text>
          </View>
          <Text className="text-sm leading-6 text-text-secondary">{t("visit.fixedOffer.location.note")}</Text>
        </View>
      </Sheet>
      <Sheet open={showingNeeds} onOpenChange={setShowingNeeds} title={t("enquiryOffer.details.title")}>
        <View className="gap-3">
          {needs.map((line) => (
            <View key={line.code}>
              <Text className="text-xs font-semibold uppercase tracking-wide text-text-muted">{line.question}</Text>
              <Text className="text-base leading-6 text-text">{line.value}</Text>
            </View>
          ))}
        </View>
      </Sheet>
    </View>
  );
}
