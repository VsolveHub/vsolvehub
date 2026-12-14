"use client";

import { Badge, Button, ErrorState, Skeleton, formatMoney, useT, useToast } from "@vsolve/ui";
import {
  attendanceIsDisputed,
  describeError,
  isStageTransitionNotAllowed,
  settlementAmountPaise,
  settlementPaymentLink,
  shiftSettlementClaim,
} from "@vsolve/query";

import { Check, Clock, Share2 } from "lucide-react";

import { Pictogram } from "@/components/pictogram";
import { usePartnerEngagementAmendments } from "@/features/engagement/queries";
import { BookingSupport } from "@/features/support/view/booking-support";

import { useConfirmDaySettled, type ShiftCommandScope, type ShiftDay } from "../queries";
import { settlementLabel } from "../model/shift-copy";
import { ExtrasDisclosure } from "./evening-close";
import { settlementExtraTitle } from "../model/settlement-extras";

/**
 * After the count is sent — what the customer said, what to collect, one tap
 * when it is paid.
 *
 * The figure is the server's `amount_paise`: present workers at the day rate
 * plus every extra both sides accepted. Nothing here multiplies it out again.
 * The tap records who tapped and nothing else — wages are direct, daily and
 * peer-to-peer, and Vsolve never holds them. One tap on its own is "waiting
 * for {customer}", never "paid" and never a word stronger than that.
 *
 * The UPI link opens the customer's own UPI app at the lead's VPA for exactly
 * this amount, so it is offered as something to send, not a button to pay.
 */

const TONE = {
  action: "action",
  info: "info",
  neutral: "neutral",
  warning: "warning",
  success: "success",
} as const;

export interface SettlementPhaseProps {
  readonly readOnly?: boolean;
  readonly day: ShiftDay;
  readonly scope: ShiftCommandScope;
  readonly canConfirm: boolean;
  readonly canPropose: boolean;
  readonly customerFirstName: string;
  readonly engagementId: string;
}

export function SettlementPhase({ day, scope, canConfirm, canPropose, customerFirstName, engagementId, readOnly = false }: SettlementPhaseProps) {
  const t = useT();
  const confirm = useConfirmDaySettled(scope);
  const toast = useToast();

  const attendance = day.attendance;
  const settlement = day.settlement;
  const claim = shiftSettlementClaim(day);
  const wording = settlementLabel(claim, customerFirstName, t);
  const amountPaise = settlementAmountPaise(day);
  const link = settlementPaymentLink(day);
  const disputed = attendanceIsDisputed(day);
  const confirmed = attendance?.status === "CUSTOMER_CONFIRMED";
  const alreadyTapped = settlement?.supervisor_confirmed_at != null;

  const count =
    attendance === null || attendance.present_count === null
      ? ""
      : t("work.settlement.presentOfExpected", {
          present: attendance.present_count,
          expected: attendance.expected_count,
        });
  const share = async () => {
    if (link === null || amountPaise === null) return;
    const text = t("work.settlement.shareText", { amount: formatMoney(amountPaise), link });
    try {
      if (typeof navigator.share === "function") {
        await navigator.share({ text });
        return;
      }
      await navigator.clipboard.writeText(link);
      toast.notify(t("work.settlement.linkCopied", { name: customerFirstName }));
    } catch {
      toast.notify(t("work.settlement.shareFailed"));
    }
  };

  return (
    <section className="flex min-w-0 flex-col gap-4" aria-labelledby="settle-heading">
      <div className={`flex items-start gap-3 rounded-xl border p-4 ${disputed ? "border-warning-line bg-warning-surface" : confirmed ? "border-success-line bg-success-surface" : "border-line bg-surface"}`}>
        <span className={`mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-surface ${confirmed && !disputed ? "text-success-text" : "text-text-secondary"}`}>
          {confirmed && !disputed ? <Check className="size-4" aria-hidden /> : <Clock className="size-4" aria-hidden />}
        </span>
        <div className="min-w-0">
          <h2 id="settle-heading" className="break-words text-base font-semibold leading-6 text-text">
            {disputed ? t("work.settlement.heading.disputed", { name: customerFirstName }) : confirmed ? t("work.settlement.attendanceConfirmed") : t("work.settlement.heading.sent", { name: customerFirstName, count })}
          </h2>
          {confirmed && !disputed ? <p className="mt-1 text-xs leading-5 text-text-secondary">{t("work.settlement.attendanceDetail", { count, name: customerFirstName })}</p> : null}
        </div>
      </div>

      {disputed ? (
        <div className="space-y-2 rounded-xl border border-warning-line bg-surface p-4">
          {attendance !== null && attendance.dispute_note.trim() !== "" ? <p className="whitespace-pre-wrap break-words text-sm text-warning-text">{t("work.settlement.customerSaid", { name: customerFirstName })} {attendance.dispute_note}</p> : null}
          <p className="text-sm text-text-secondary">{t("work.settlement.vsolveLooking")}</p>
          <BookingSupport reference={engagementId} />
        </div>
      ) : null}

      <div className="min-w-0 rounded-xl border border-line bg-surface p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-text-secondary">{claim === "settled" ? t("work.settlement.readout.paid") : t(claim === "awaiting_both" ? "work.settlement.amountToCollect" : "work.settlement.paymentAmount")}</h3>
          <span className="inline-flex"><Badge tone={claim === "awaiting_both" ? "warning" : TONE[wording.tone]} dot>{claim === "awaiting_both" ? t("work.settlement.paymentPending") : wording.label}</Badge></span>
        </div>
        {amountPaise !== null ? <p data-numeric className="mt-3 break-words text-4xl font-semibold tracking-tight text-text">{formatMoney(amountPaise)}</p> : null}
        {settlement !== null && amountPaise !== null ? (
          <dl className="mt-5 space-y-3 border-t border-line pt-4 text-sm">
            <div className="flex items-start justify-between gap-3">
              <dt className="text-text-secondary">{t("work.settlement.dayWages")}<span className="mt-1 block text-xs text-text-muted">{t("work.settlement.wageRate", { count: settlement.workers_present, rate: formatMoney(settlement.per_worker_paise) })}</span></dt>
              {/* Split the recorded total by its recorded extras, without repricing attendance. */}
              <dd className="shrink-0 text-right font-medium tabular-nums text-text">{formatMoney(amountPaise - settlement.extras_paise)}</dd>
            </div>
            {settlement.extras_paise !== 0 ? <div className="flex items-start justify-between gap-3"><dt className="text-text-secondary">{t("work.settlement.approvedExtras")}</dt><dd className="shrink-0 font-medium tabular-nums text-text">{formatMoney(settlement.extras_paise)}</dd></div> : null}
          </dl>
        ) : null}

        <PendingExtras engagementId={scope.engagementId} stageId={scope.stageId} customerFirstName={customerFirstName} />

        {readOnly || claim === "settled" || amountPaise === null ? null : (
          <div className="mt-5 space-y-3 border-t border-line pt-4">
            {link === null ? null : <Button type="button" variant="outline" block className="min-h-11 whitespace-normal" onClick={() => void share()} icon={<Share2 className="size-4" aria-hidden />}>{t("work.settlement.sharePaymentLink")}</Button>}
            {alreadyTapped ? (
              <p className="rounded-lg bg-warning-surface px-3 py-2 text-sm leading-6 text-warning-text">{t("work.settlement.youTapped", { name: customerFirstName })}</p>
            ) : canConfirm ? (
              <Button type="button" block size="lg" className="min-h-12 whitespace-normal text-center" onClick={() => confirm.mutate()} loading={confirm.isPending} loadingLabel={t("work.settlement.recording")} disabled={confirm.isPending} icon={<Pictogram name="money" size="sm" />}>{t("work.settlement.confirmReceived", { amount: formatMoney(amountPaise) })}</Button>
            ) : <p className="text-sm text-text-secondary">{t("work.settlement.cannotConfirm")}</p>}
            {!alreadyTapped && canConfirm ? <p className="text-xs leading-5 text-text-muted">{t("work.settlement.receiptNote")}</p> : null}
          </div>
        )}
        {confirm.isError ? <div className="mt-3"><SettlementFailure error={confirm.error} /></div> : null}
      </div>

      {readOnly || claim === "settled" ? null : <ExtrasDisclosure day={day} scope={scope} canPropose={canPropose} customerFirstName={customerFirstName} />}
    </section>
  );
}

/** Extras asked for on this day, with where they stand. Read off the one amendment engine. */
function PendingExtras({
  engagementId,
  stageId,
  customerFirstName,
}: {
  readonly engagementId: string;
  readonly stageId: string;
  readonly customerFirstName: string;
}) {
  const t = useT();
  const query = usePartnerEngagementAmendments(engagementId);
  if (query.isPending) return <div className="mt-4" aria-busy="true"><span className="sr-only">{t("work.settlement.loadingExtras")}</span><Skeleton className="h-12 w-full" /></div>;
  if (query.isError || query.data === undefined) return <div className="mt-4 rounded-lg border border-line px-3 py-2"><p className="text-xs text-text-secondary">{t("work.settlement.extrasUnavailable")}</p><button type="button" onClick={() => void query.refetch()} className="min-h-11 rounded text-xs font-semibold text-text-link focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring">{t("common.tryAgain")}</button></div>;

  const mine = query.data.amendments.filter((amendment) => amendment.stage_id === stageId);
  if (mine.length === 0) return null;

  const approved = mine.filter((amendment) => amendment.applied_at !== null);
  const other = mine.filter((amendment) => amendment.applied_at === null);
  return (
    <div className="mt-4 space-y-4">
      {approved.length > 0 ? <ul className="list-none space-y-2 rounded-lg bg-surface-sunken p-3 text-xs">
        {approved.map((amendment) => <li key={amendment.id} className="flex items-start justify-between gap-3"><span className="min-w-0 break-words leading-5 text-text-secondary">{amendment.lines.map((line) => settlementExtraTitle(line.title, t)).join(", ") || amendment.reason}</span><span className="shrink-0 tabular-nums leading-5 text-text">{formatMoney(amendment.delta_paise)}</span></li>)}
      </ul> : null}
      {other.length > 0 ? <div className="border-t border-line pt-3"><p className="mb-2 text-[11px] font-semibold text-text-secondary">{t("work.settlement.otherRequests")}</p><ul className="list-none space-y-3 p-0">
        {other.map((amendment) => <li key={amendment.id} className="space-y-1"><div className="flex items-start justify-between gap-3 text-xs"><span className="min-w-0 break-words leading-5 text-text-secondary">{amendment.lines.map((line) => settlementExtraTitle(line.title, t)).join(", ") || amendment.reason}</span><span className="shrink-0 tabular-nums leading-5 text-text">{formatMoney(amendment.delta_paise)}</span></div><span className="inline-flex"><ExtraBadge status={amendment.status} customerFirstName={customerFirstName} /></span></li>)}
      </ul></div> : null}
    </div>
  );
}

function ExtraBadge({ status, customerFirstName }: { readonly status: string; readonly customerFirstName: string }) {
  const t = useT();
  switch (status) {
    case "AUTHORIZED":
      return <Badge tone="info">{t("work.settlement.extra.awaitingApplication")}</Badge>;
    case "DECLINED":
      return <Badge tone="neutral">{t("work.settlement.extra.rejected")}</Badge>;
    case "ACCEPTED":
    case "APPLIED":
      return <Badge tone="success">{t("work.settlement.extra.accepted")}</Badge>;
    case "REJECTED":
      return <Badge tone="warning">{t("work.settlement.extra.rejected")}</Badge>;
    case "EXPIRED":
      return <Badge tone="warning">{t("work.settlement.extra.expired")}</Badge>;
    case "PROPOSED":
      return <Badge tone="info">{t("work.settlement.extra.waitingFor", { name: customerFirstName })}</Badge>;
    default:
      return <Badge tone="neutral">{status.replace(/[_-]+/g, " ").toLowerCase()}</Badge>;
  }
}

function SettlementFailure({ error }: { readonly error: unknown }) {
  const t = useT();
  const presentation = describeError(error, "mutation");
  if (isStageTransitionNotAllowed(error)) {
    return (
      <ErrorState
        title={t("work.settlement.nothingToSettle.title")}
        message={t("work.settlement.nothingToSettle.message")}
        severity="warning"
        reference={presentation.reference}
      />
    );
  }
  return (
    <ErrorState
      title={presentation.title}
      message={presentation.message}
      severity={presentation.severity}
      reference={presentation.reference}
    />
  );
}
