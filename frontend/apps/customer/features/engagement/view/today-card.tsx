"use client";

import { BookingActionHeading } from "./booking-action-heading";

import { canRecordCrewDay, crewComesLine, describeError, isNotAShiftDay, type ShortfallChoice } from "@vsolve/query";
import { Button, ConfirmAction, Skeleton, buttonStyles, formatMoney } from "@vsolve/ui";
import { useState } from "react";
import { Banknote, Check, Smartphone, CalendarCheck, MapPin, Users, Clock, Wallet } from "lucide-react";

import { useConfirmCrewArrival, useRateCardState, useReportCrewNoShow } from "@/features/crew/queries";
import { toShiftDayView, type ShiftDayView } from "@/features/shift-day/adapters";
import { useConfirmDaySettled, useRespondToAttendance, useShiftDay } from "@/features/shift-day/queries";
import { WageLine } from "@/features/crew/view/wage-line";

import { BookingArrivalUpdate } from "./booking-arrival-update";

import type { AmendmentView, StageView } from "../adapters";
import { BookingAmendmentRequest as AmendmentRow } from "./booking-amendment-request";

/**
 * The one live card for today's day — screens 6/9/10 of the A3 post-booking
 * redesign. It reads the first day that is not settled (or cancelled) and
 * renders exactly one state for it: before arrival, arrived-no-count,
 * supervisor's count awaiting the customer, awaiting payment, claimed,
 * settled, or disputed. Every mutation here already exists — this card only
 * changes which screen it is rendered on.
 */

export interface TodayCardProps {
  engagementId: string;
  requirementId: string;
  day: StageView;
  /** The one live change request against this day, if any. */
  pendingAmendment: AmendmentView | null;
  onDone: () => void;
  /** Opens the "Not right?" sheet for this day's shift, once it has loaded. */
  onNotRight: (shift: ShiftDayView) => void;
}

const SHORTFALL_ROWS: readonly { choice: ShortfallChoice; label: string }[] = [
  { choice: "CONTINUE_SHORT", label: "Carry on short" },
  { choice: "ADD_DAY", label: "Ask for an extra day" },
  { choice: "CANCEL_SHORTFALL", label: "Cancel the missing" },
];

export function TodayCard({
  engagementId,
  requirementId,
  day,
  pendingAmendment,
  onDone,
  onNotRight,
}: TodayCardProps) {
  const dayQuery = useShiftDay(engagementId, day.stageId, true);

  if (dayQuery.isPending) {
    return (
      <div className="rounded-card border border-line bg-surface p-4" aria-busy="true" aria-live="polite">
        <span className="sr-only">Loading today</span>
        <Skeleton className="h-24 w-full" />
      </div>
    );
  }

  if (dayQuery.data === undefined) {
    if (isNotAShiftDay(dayQuery.error)) return null;
    const presentation = describeError(dayQuery.error, "read");
    return (
      <div className="rounded-card border border-danger-line bg-danger-surface p-4">
        <p className="text-sm font-semibold text-text">{presentation.title}</p>
        <button
          type="button"
          onClick={() => void dayQuery.refetch()}
          className="mt-2 text-sm font-semibold text-text-link underline underline-offset-2"
        >
          Try again
        </button>
      </div>
    );
  }

  const shift = toShiftDayView(dayQuery.data);
  const refresh = () => {
    void dayQuery.refetch();
    onDone();
  };

  return (
    <TodayCardBody
      engagementId={engagementId}
      requirementId={requirementId}
      day={day}
      shift={shift}
      pendingAmendment={pendingAmendment}
      onDone={refresh}
      onNotRight={onNotRight}
    />
  );
}

function TodayCardBody({
  engagementId,
  requirementId,
  day,
  shift,
  pendingAmendment,
  onDone,
  onNotRight,
}: {
  engagementId: string;
  requirementId: string;
  day: StageView;
  shift: ShiftDayView;
  pendingAmendment: AmendmentView | null;
  onDone: () => void;
  onNotRight: (shift: ShiftDayView) => void;
}) {
  const cardState = `${shift.attendance}-${shift.settlement?.phase ?? ""}`;
  const rateQuery = useRateCardState(requirementId, day.position === 1);
  const arrival = useConfirmCrewArrival();
  const noShow = useReportCrewNoShow();
  const respond = useRespondToAttendance();
  const settle = useConfirmDaySettled();
  const [confirmingNoShow, setConfirmingNoShow] = useState(false);
  const [shortfallChoice, setShortfallChoice] = useState<ShortfallChoice | null>(null);
  const [confirmingShortfall, setConfirmingShortfall] = useState(false);
  const [paidCash, setPaidCash] = useState(false);

  const supervisorName = shift.crew.find((member) => member.isSupervisor)?.displayName ?? "The supervisor";
  const helperCount = shift.hasCrew ? shift.crew.filter((member) => !member.isSupervisor).length : null;
  const crewLine =
    helperCount === null || helperCount <= 0
      ? supervisorName
      : `${supervisorName} + ${helperCount} coming`;

  const amendmentRow = pendingAmendment !== null && pendingAmendment.isDecidable ? (
    <AmendmentRow engagementId={engagementId} amendment={pendingAmendment} />
  ) : null;

  // Before arrival — day 1 only. Later days have no customer arrival action;
  // the supervisor's own record is what moves `arrival_confirmed_at`.
  //
  // And only once the day has started: the server refuses an arrival, or a
  // "nobody came", on a day that is still ahead (`m2_shift_day_not_started`),
  // so the buttons are not drawn for it rather than drawn and refused.
  const isUpcoming = shift.dayState === "upcoming";
  const canRecordArrival =
    day.position === 1 && !isUpcoming && (rateQuery.data === undefined ? false : canRecordCrewDay(rateQuery.data));
  // The server's own fee amount, never a figure this screen invents.
  const feeAmountLabel =
    rateQuery.data?.booking_fee != null ? formatMoney(rateQuery.data.booking_fee.amount_paise) : "the booking fee";

  if (shift.attendance === "not_started" || shift.attendance === "awaiting_arrival") {
    if (isUpcoming) {
      return (
        <Card key={cardState}>
          {amendmentRow}
          <BookingActionHeading icon={CalendarCheck} title="Work scheduled" tone="success">
            {crewComesLine(shift.scheduledOn)}
          </BookingActionHeading>
          {shift.hasCrew ? <p className="mt-3 text-sm text-text-secondary">{crewLine}</p> : null}
        </Card>
      );
    }
    if (!canRecordArrival) {
      return (
        <Card key={cardState}>
          {amendmentRow}
          <p className="text-base text-text">{crewLine}</p>
          <p className="mt-1 text-sm text-text-secondary">Not arrived yet.</p>
        </Card>
      );
    }
    return (
      <Card key={cardState}>
        {amendmentRow}
        <BookingActionHeading icon={MapPin} title="Has the supervisor arrived?" />
        {shift.hasCrew ? <p className="mt-1 text-xs text-text-secondary">{crewLine}</p> : null}
        <div className="mt-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          <Button
            className="min-h-11 min-w-0 whitespace-normal px-3 sm:px-5"
            onClick={() => arrival.mutate({ requirementId }, { onSuccess: onDone })}
            loading={arrival.isPending}
            loadingLabel="Recording"
          >
            Yes, arrived
          </Button>
          <Button className="min-h-11 min-w-0 whitespace-normal px-3 sm:px-5" variant="outline" onClick={() => setConfirmingNoShow(true)} disabled={arrival.isPending || noShow.isPending}>
            Nobody came
          </Button>
        </div>
        <ConfirmAction
          open={confirmingNoShow}
          onOpenChange={setConfirmingNoShow}
          title="Nobody came?"
          consequence={`${feeAmountLabel} refunded and we find another crew at the same rate.`}
          confirmLabel="Nobody came"
          cancelLabel="Go back"
          onConfirm={() => {
            noShow.mutate({ requirementId }, { onSuccess: onDone });
            setConfirmingNoShow(false);
          }}
          pending={noShow.isPending}
          destructive
        />
      </Card>
    );
  }

  if (shift.attendance === "awaiting_supervisor") {
    return (
      <Card key={cardState}>
        {amendmentRow}
        <BookingArrivalUpdate arrivedAt={shift.arrivalConfirmedAt} isToday={shift.dayState === "today"} />
      </Card>
    );
  }

  if (shift.attendance === "awaiting_you") {
    const present = shift.presentCount ?? 0;
    const expected = shift.expectedCount ?? 0;
    const countLine = `${supervisorName.split(" ")[0]} says ${present} of ${expected} came`;

    if (shift.mustChooseShortfall) {
      return (
        <Card key={cardState}>
          {amendmentRow}
          <p className="text-base text-text">
            {countLine}
          </p>
          <div className="mt-3 flex flex-col gap-2">
            {SHORTFALL_ROWS.map((row) => (
              <button
                key={row.choice}
                type="button"
                disabled={respond.isPending}
                onClick={() => {
                  setShortfallChoice(row.choice);
                  setConfirmingShortfall(true);
                }}
                className={buttonStyles({
                  variant: shortfallChoice === row.choice ? "primary" : "outline",
                  className: "justify-between",
                })}
              >
                {row.label}
              </button>
            ))}
          </div>
          <ConfirmAction
            open={confirmingShortfall}
            onOpenChange={(open) => {
              setConfirmingShortfall(open);
              if (!open) setShortfallChoice(null);
            }}
            title={shortfallChoice === null ? "" : `${SHORTFALL_ROWS.find((row) => row.choice === shortfallChoice)?.label}?`}
            consequence={`This confirms ${present} of ${expected} came.`}
            confirmLabel="Confirm the day"
            pending={respond.isPending}
            onConfirm={() => {
              if (shortfallChoice === null) return;
              respond.mutate(
                {
                  engagementId,
                  stageId: day.stageId,
                  response: "CONFIRM",
                  shortfallChoice,
                  workerDetails: [],
                  note: "",
                },
                {
                  onSuccess: () => {
                    setConfirmingShortfall(false);
                    setShortfallChoice(null);
                    onDone();
                  },
                },
              );
            }}
          />
        </Card>
      );
    }

    return (
      <Card key={cardState}>
        {amendmentRow}
        <BookingActionHeading icon={Users} title="Confirm attendance">
          Your supervisor reported {present} of {expected} workers present.
        </BookingActionHeading>
        <dl className="mt-4 rounded-xl bg-[#f7f7f6] px-4 py-3">
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-sm text-text-secondary">Day amount</dt>
            <dd data-numeric className="shrink-0 text-lg font-semibold tabular-nums text-text">{day.amountLabel}</dd>
          </div>
        </dl>
        <div className="mt-4 grid grid-cols-1 gap-2 min-[380px]:grid-cols-2 sm:flex sm:flex-wrap">
          <Button
            className="min-h-11 min-w-0 whitespace-normal px-3 text-sm sm:px-5"
            loading={respond.isPending}
            loadingLabel="Confirming"
            onClick={() =>
              respond.mutate(
                {
                  engagementId,
                  stageId: day.stageId,
                  response: "CONFIRM",
                  shortfallChoice: "",
                  workerDetails: [],
                  note: "",
                },
                { onSuccess: onDone },
              )
            }
          >
            Confirm attendance
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={respond.isPending}
            onClick={() => onNotRight(shift)}
            className="min-h-11 min-w-0 whitespace-normal px-3 text-sm sm:px-5"
          >
            Report a mismatch
          </Button>
        </div>
      </Card>
    );
  }

  if (shift.attendance === "you_confirmed") {
    const settlement = shift.settlement;
    if (settlement === null) {
      return (
        <Card key={cardState}>
          {amendmentRow}
          <p className="text-base text-text">Confirmed. Day amount is being worked out.</p>
        </Card>
      );
    }

    if (settlement.phase === "both_agreed") {
      return (
        <Card key={cardState}>
          <BookingActionHeading icon={Check} title="Payment confirmed" tone="success">
            {day.label} &middot; {settlement.amountLabel} paid
          </BookingActionHeading>
        </Card>
      );
    }

    if (settlement.phase === "you_said_settled") {
      return (
        <Card key={cardState}>
          <BookingActionHeading icon={Clock} title="Waiting for crew confirmation" tone="info">
            You marked {settlement.amountLabel} as paid. The crew still needs to confirm receipt.
          </BookingActionHeading>
        </Card>
      );
    }

    // `nobody_yet` or the supervisor claimed first — either way, this is the
    // customer's turn to pay. The UPI hand-off moves no money by itself — it
    // only opens the customer's own app — so the confirmation is the one tap that
    // actually calls `useConfirmDaySettled`, and it stands beside both routes
    // to it rather than behind either one.
    return (
      <Card key={cardState}>
        {amendmentRow}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <BookingActionHeading icon={Wallet} title="Pay your crew" tone="info" />
            <p data-numeric className="mt-3 text-3xl font-semibold leading-tight tracking-tight tabular-nums text-text sm:text-4xl">{settlement.amountLabel}</p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-success-line bg-success-surface px-2.5 py-1 text-[11px] font-medium text-success-text"><Check className="size-3" aria-hidden />Attendance confirmed</span>
        </div>
        {settlement.hasExtras ? <p className="mt-2 text-xs leading-5 text-text-secondary">Includes {settlement.extrasLabel} in approved extras</p> : null}
        <div className={`mt-4 grid grid-cols-1 gap-2 ${settlement.paymentLink ? "min-[380px]:grid-cols-2" : ""}`}>
          {settlement.paymentLink !== null ? (
            <a href={settlement.paymentLink} className={buttonStyles({ variant: "outline", className: "min-h-11 gap-2 whitespace-normal px-3 text-sm" })}>
              <Smartphone className="size-4 shrink-0" aria-hidden />Pay via UPI
            </a>
          ) : null}
          <Button variant="outline" className="min-h-11 gap-2 whitespace-normal px-3 text-sm" disabled={settle.isPending} aria-pressed={paidCash} onClick={() => setPaidCash(true)}>
            <Banknote className="size-4 shrink-0" aria-hidden />
            Paid cash
          </Button>
        </div>
        {paidCash || settlement.paymentLink !== null ? (
          <div className="mt-4 border-t border-line pt-4">
            <p className="mb-3 text-xs leading-5 text-text-secondary">Already paid? Confirm below after the payment is complete.</p>
            <Button
              className="min-h-11 w-full gap-2 whitespace-normal text-sm"
              icon={<Check className="size-4 shrink-0" aria-hidden />}
              loading={settle.isPending}
              loadingLabel="Recording"
              onClick={() =>
                settle.mutate({ engagementId, stageId: day.stageId }, { onSuccess: onDone })
              }
            >
              Confirm payment made
            </Button>
          </div>
        ) : null}
        <WageLine className="mt-3 text-[11px]" />
      </Card>
    );
  }

  if (shift.attendance === "you_disputed") {
    return (
      <Card key={cardState}>
        <p className="text-base font-semibold text-text">Count disputed · support will call</p>
      </Card>
    );
  }

  return (
    <Card key={cardState}>
      <p className="text-sm leading-6 text-text-secondary">
        This app cannot describe where today has got to — contact support before you act on it.
      </p>
    </Card>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  return <div data-slot="today-card" className="motion-safe:animate-[crew-stage-enter_200ms_ease-out] rounded-xl border border-line bg-surface p-5">{children}</div>;
}
