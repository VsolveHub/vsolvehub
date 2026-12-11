"use client";

import { describeError } from "@vsolve/query";
import { ConfirmAction, Dialog, Button, formatMoney, useT } from "@vsolve/ui";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { OfferAlertDialog } from "@/features/notifications/view/offer-alert-dialog";

import {
  acceptConsequence,
  acceptQuestion,
  crewMathsLine,
  crewSizeLine,
  inclusionsLine,
  isOfferLive,
  mixTotals,
  paidDailyLabel,
  perHeadDayLine,
  startDayLabel,
  type CrewOfferAnswer,
} from "../model/offer-state";
import { useAcceptCrewOffer, useDeclineCrewOffer, usePartnerCrewOffers, type CrewOffer } from "../queries";
import { CrewOfferDeclineDialog } from "./crew-offer-decline-dialog";
import { CrewOfferOutcome } from "./crew-offer-outcome";

/**
 * A crew offer, as the same ringing pop-up a home-service job gets.
 *
 * It renders through `OfferAlertDialog` — the countdown, the "action needed" banner and a
 * Decline / Accept footer — inside the deck in `live-booking-alert.tsx`, which owns the alarm, the
 * queue and the "stop the sound on first touch" rule. Only what is *in* the pop-up is crew-specific:
 * the trade, how many people for how many days, where and from when, what the lead is paid, the
 * men/women split, and the first lines of the brief.
 *
 * ## The answer outlives the row
 *
 * A successful accept or decline removes the offer from the next read, which would unmount this
 * pop-up on top of "don't travel yet". So the answer is captured here (the mutation hands it over
 * before it invalidates the list) and drawn by `CrewOfferOutcome` until the lead taps Done.
 */
export function CrewOfferPopup({
  invitationId,
  waitingCount,
  onClose,
  onUserAction,
}: {
  readonly invitationId: string;
  readonly waitingCount: number;
  readonly onClose: () => void;
  readonly onUserAction: () => void;
}) {
  const offersQuery = usePartnerCrewOffers(true);
  const [answer, setAnswer] = useState<CrewOfferAnswer | null>(null);

  const data = offersQuery.data ?? null;
  const offer = data?.offers.find((candidate) => candidate.invitation_id === invitationId) ?? null;
  const live = offer !== null && data !== null && isOfferLive(offer, data.server_now);

  // Closing advances the whole deck by one, so it must happen exactly once per pop-up.
  const closed = useRef(false);
  const close = useCallback(() => {
    if (closed.current) return;
    closed.current = true;
    onUserAction();
    onClose();
  }, [onClose, onUserAction]);

  // Taken by another lead, withdrawn or lapsed while it was queued: nothing left to interrupt for.
  const gone = data !== null && !live && answer === null;
  useEffect(() => {
    if (gone) close();
  }, [gone, close]);

  if (answer !== null) {
    return <OutcomeDialog answer={answer} onDone={close} />;
  }
  if (offer === null || !live) return null;

  return (
    <OfferDialog
      offer={offer}
      waitingCount={waitingCount}
      onClose={close}
      onUserAction={onUserAction}
      onAnswered={setAnswer}
    />
  );
}

function OfferDialog({
  offer,
  waitingCount,
  onClose,
  onUserAction,
  onAnswered,
}: {
  readonly offer: CrewOffer;
  readonly waitingCount: number;
  readonly onClose: () => void;
  readonly onUserAction: () => void;
  readonly onAnswered: (answer: CrewOfferAnswer) => void;
}) {
  const t = useT();
  const [confirming, setConfirming] = useState(false);
  const [declining, setDeclining] = useState(false);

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

  const busy = accept.isPending || decline.isPending;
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
  const maths = crewMathsLine(t, {
    leadDayReceiptPaise: offer.lead_day_receipt_paise,
    headcount: offer.headcount,
    days: offer.days,
  });
  const mix = mixTotals(offer.crew_mix);
  const brief = inclusionsLine(offer.brief.slice(0, 2).map((line) => line.value));
  const acceptError = accept.error ? describeError(accept.error, "mutation").message : null;

  return (
    <OfferAlertDialog
      title={t("work.crewOfferPopup.title")}
      description={t("work.crewOfferPopup.description")}
      waitingCount={waitingCount}
      deadlineIso={offer.responds_by}
      onExpired={onClose}
      alert={{
        title: t("work.crewOfferPopup.alert.title"),
        message: t("work.crewOfferPopup.alert.message"),
      }}
      dismissable={!busy}
      onDismiss={() => {
        if (!busy) onClose();
      }}
      onUserAction={onUserAction}
      decline={{
        label: t("work.crewOfferLiveSheet.pass"),
        onPress: () => setDeclining(true),
        disabled: busy,
      }}
      accept={{
        label: t("work.crewOfferLiveSheet.takeIt"),
        loadingLabel: t("work.crewOfferLiveSheet.takingIt"),
        onPress: () => setConfirming(true),
        loading: accept.isPending,
        disabled: busy,
      }}
      error={acceptError === null ? null : { title: t("work.crewOfferPopup.updateError"), message: acceptError }}
      overlays={
        <>
          <ConfirmAction
            open={confirming}
            onOpenChange={setConfirming}
            title={acceptQuestion(t, offer)}
            consequence={acceptConsequence(t)}
            confirmLabel={t("work.crewOfferLiveSheet.confirmSend")}
            cancelLabel={t("common.back")}
            pending={accept.isPending}
            onConfirm={() => {
              // Success closes it through `onAccepted`. Failure closes it here so the refusal is
              // reachable and a second POST is not one tap away (`accept_crew_offer` declares no
              // `Idempotency-Key`).
              accept.mutate(undefined, { onError: () => setConfirming(false) });
            }}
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
      <div className="flex flex-col gap-1">
        {offer.trade_name.trim() === "" ? null : (
          <p className="text-lg font-bold leading-tight text-text">{offer.trade_name}</p>
        )}
        <p className="text-base font-semibold leading-tight text-text">
          {crewSizeLine(t, offer.headcount, offer.days)}
        </p>
        {whereWhen === "" ? null : <p className="text-sm leading-5 text-text-secondary">{whereWhen}</p>}
      </div>

      <div className="rounded-card border border-line bg-surface-sunken p-3">
        <p className="text-2xl font-extrabold leading-tight tabular-nums text-text">
          {t("work.crewOfferLiveSheet.toYou", { amount: formatMoney(offer.lead_total_receipt_paise) })}
        </p>
        <p className="mt-1 text-sm leading-5 text-text-secondary">
          {perHead === null ? maths : `${perHead} · ${maths}`} · {paidDailyLabel(t)}
        </p>
      </div>

      {mix.men + mix.women === 0 ? null : (
        <p className="text-sm font-semibold text-text">
          {t("work.crewOfferMixTable.menCount", { count: mix.men })} ·{" "}
          {t("work.crewOfferMixTable.womenCount", { count: mix.women })}
        </p>
      )}

      {brief === null ? null : <p className="text-sm font-semibold leading-5 text-text">{brief}</p>}

      <Link
        href={`/work/offers/${offer.invitation_id}`}
        onClick={onUserAction}
        className="text-sm font-semibold text-action-secondary underline-offset-2 hover:underline"
      >
        {t("work.crewOfferLiveSheet.seeWholeBrief")}
      </Link>
    </OfferAlertDialog>
  );
}

/** The answer, kept up after the row is gone. */
function OutcomeDialog({
  answer,
  onDone,
}: {
  readonly answer: CrewOfferAnswer;
  readonly onDone: () => void;
}) {
  const t = useT();
  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onDone();
      }}
      title={
        answer.kind === "accepted"
          ? t("work.crewOfferLiveSheet.outcomeTitle.accepted")
          : t("work.crewOfferLiveSheet.outcomeTitle.declined")
      }
      footer={<Button onClick={onDone}>{t("common.done")}</Button>}
    >
      <CrewOfferOutcome answer={answer} />
    </Dialog>
  );
}
