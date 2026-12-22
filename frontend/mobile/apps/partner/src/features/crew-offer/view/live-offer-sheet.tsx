// Ported from frontend/apps/partner/features/crew-offer/view/live-offer-sheet.tsx
import { describeError, useServerCountdown } from "@vsolve/query/native";
import { Button, ConfirmAction, Sheet, Text, formatMoney, useT } from "@vsolve/mobile-ui";
import { usePathname, useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { cancelJobAlert, ringsEveryJobOffer } from "@/features/job-alerts/native";
import { OfferAlertSheet } from "@/features/notifications/view/offer-alert-sheet";
import { useOfferRingtone } from "@/features/notifications/use-offer-ringtone";

import {
  ACCEPT_CONSEQUENCE,
  PAID_DAILY,
  acceptQuestion,
  crewMathsLine,
  crewSizeLine,
  inclusionsLine,
  isOfferLive,
  mixTotals,
  perHeadDayLine,
  startDayLabel,
  type CrewOfferAnswer,
} from "../model/offer-state";
import { useAcceptCrewOffer, useDeclineCrewOffer, usePartnerCrewOffers, type CrewOffer } from "../queries";
import { CrewOfferDeclineDialog } from "./crew-offer-decline-dialog";
import { CrewOfferOutcome } from "./crew-offer-outcome";

export function LiveOfferSheet({ enabled = true }: { enabled?: boolean } = {}) {
  const t = useT();
  const pathname = usePathname();
  const showsOffersAlready =
    pathname === "/work" ||
    pathname.startsWith("/work/offers/") ||
    pathname.startsWith("/apply");
  const offersQuery = usePartnerCrewOffers(enabled && !showsOffersAlready);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [answer, setAnswer] = useState<CrewOfferAnswer | null>(null);

  if (answer !== null) {
    return (
      <Sheet open onOpenChange={(next) => (next ? undefined : setAnswer(null))} title={answer.kind === "accepted" ? t("work.crewOfferLiveSheet.outcomeTitle.accepted") : t("work.crewOfferLiveSheet.outcomeTitle.declined")} footer={<Button onPress={() => setAnswer(null)}>{t("common.done")}</Button>}>
        <CrewOfferOutcome answer={answer} />
      </Sheet>
    );
  }

  const data = offersQuery.data ?? null;
  const live = data === null ? [] : data.offers.filter((offer) => isOfferLive(offer, data.server_now));
  const offer = live[0] ?? null;
  if (showsOffersAlready || offer === null || dismissed === offer.invitation_id) return null;

  return (
    <OfferSheet
      key={offer.invitation_id}
      offer={offer}
      onDismiss={() => setDismissed(offer.invitation_id)}
      onAnswered={setAnswer}
    />
  );
}

function OfferSheet({
  offer,
  onDismiss,
  onAnswered,
}: {
  readonly offer: CrewOffer;
  readonly onDismiss: () => void;
  readonly onAnswered: (answer: CrewOfferAnswer) => void;
}) {
  const t = useT();
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [declining, setDeclining] = useState(false);
  const countdown = useServerCountdown(offer.responds_by, 1000);
  // Rings until answered or the server's countdown ends; any tap in the pop-up silences it. From
  // 1.5.2 the phone's own alert rings for crew offers too, so the screen stays quiet there.
  const ring = useOfferRingtone((countdown === null || !countdown.isExpired) && !ringsEveryJobOffer());
  const silence = () => {
    ring.silence();
    cancelJobAlert(offer.invitation_id);
  };
  const accept = useAcceptCrewOffer(offer.invitation_id, {
    onAccepted: (booking) => {
      setConfirming(false);
      onAnswered({ kind: "accepted", offer, booking });
    },
  });
  const decline = useDeclineCrewOffer(offer.invitation_id, {
    onDeclined: (declined, input) => {
      setDeclining(false);
      onAnswered({ kind: "declined", offer: declined, reasonCode: input.reasonCode });
    },
  });
  const area = offer.area_label.trim();
  const start = startDayLabel(offer.requested_start);
  const whereWhen = [
    area || null,
    start === null ? null : t("work.crewOfferLiveSheet.fromDate", { date: start }),
  ]
    .filter((part): part is string => part !== null)
    .join(" · ");
  const perHead = perHeadDayLine(t, {
    leadDayReceiptPaise: offer.lead_day_receipt_paise,
    headcount: offer.headcount,
  });
  const maths = crewMathsLine({
    leadDayReceiptPaise: offer.lead_day_receipt_paise,
    headcount: offer.headcount,
    days: offer.days,
  });
  const mix = mixTotals(offer.crew_mix);
  const brief = inclusionsLine(offer.brief.slice(0, 2).map((line) => line.value));
  const busy = accept.isPending || decline.isPending;
  const acceptError = accept.error ? describeError(accept.error, "mutation").message : null;

  return (
    <OfferAlertSheet
      title={t("work.crewOfferPopup.title")}
      description={t("work.crewOfferPopup.description")}
      deadlineIso={offer.responds_by}
      alert={{ title: t("work.crewOfferPopup.alert.title"), message: t("work.crewOfferPopup.alert.message") }}
      dismissable={!busy}
      onDismiss={() => {
        if (!busy) onDismiss();
      }}
      decline={{
        label: t("work.crewOfferLiveSheet.pass"),
        disabled: busy,
        onPress: () => {
          silence();
          setDeclining(true);
        },
      }}
      accept={{
        label: t("work.crewOfferLiveSheet.takeIt"),
        loadingLabel: t("work.crewOfferLiveSheet.takingIt"),
        loading: accept.isPending,
        disabled: busy,
        onPress: () => {
          silence();
          setConfirming(true);
        },
      }}
      error={acceptError === null ? null : { title: t("work.crewOfferPopup.updateError"), message: acceptError }}
      overlays={
        <>
          <ConfirmAction
            open={confirming}
            onOpenChange={setConfirming}
            title={acceptQuestion(offer)}
            consequence={ACCEPT_CONSEQUENCE}
            confirmLabel={t("work.crewOfferLiveSheet.confirmSend")}
            cancelLabel={t("common.back")}
            pending={accept.isPending}
            onConfirm={() => accept.mutate(undefined, { onError: () => setConfirming(false) })}
          />
          <CrewOfferDeclineDialog
            open={declining}
            onOpenChange={setDeclining}
            pending={decline.isPending}
            error={decline.error ? describeError(decline.error, "mutation").message : null}
            onDecline={(input) => decline.mutate(input)}
          />
        </>
      }
    >
      <View className="gap-1">
        {offer.trade_name.trim() === "" ? null : (
          <Text className="text-lg font-bold text-text">{offer.trade_name}</Text>
        )}
        <Text className="text-base font-semibold text-text">{crewSizeLine(offer.headcount, offer.days)}</Text>
        {whereWhen === "" ? null : <Text className="text-sm text-text-secondary">{whereWhen}</Text>}
      </View>
      <View className="rounded-card border border-line bg-surface-sunken p-3">
        <Text className="text-2xl font-extrabold text-text">
          {t("work.crewOfferLiveSheet.toYou", { amount: formatMoney(offer.lead_total_receipt_paise) })}
        </Text>
        <Text className="mt-1 text-sm text-text-secondary">
          {perHead === null ? maths : `${perHead} · ${maths}`} · {PAID_DAILY}
        </Text>
      </View>
      {mix.men + mix.women === 0 ? null : (
        <Text className="text-sm font-semibold text-text">
          {t("work.crewOfferMixTable.menCount", { count: mix.men })} · {t("work.crewOfferMixTable.womenCount", { count: mix.women })}
        </Text>
      )}
      {brief === null ? null : <Text className="text-sm font-semibold text-text">{brief}</Text>}
      <Pressable
        accessibilityRole="link"
        onPress={() => {
          silence();
          router.push(`/work/offers/${offer.invitation_id}` as never);
        }}
      >
        <Text className="text-sm font-semibold text-action-secondary">{t("work.crewOfferLiveSheet.seeWholeBrief")}</Text>
      </Pressable>
    </OfferAlertSheet>
  );
}
