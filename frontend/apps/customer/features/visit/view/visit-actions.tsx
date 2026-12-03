"use client";

import { describeError } from "@vsolve/query";
import { Button } from "@vsolve/ui";
import { useState } from "react";

import {
  canCancel,
  canReschedule,
  isChoosingAfterHandBack,
  rescheduleBlockedReason,
  useAllowMoreTime,
  type Visit,
} from "../queries";
import { CancelVisitSheet } from "./cancel-visit-sheet";
import { RescheduleVisitSheet } from "./reschedule-visit-sheet";
import { isVisitLate } from "./visit-status";

function clock(iso: string | null | undefined): string {
  if (!iso) return "";
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  return new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit" }).format(at);
}

/**
 * What the customer is asked to decide about a late or handed-back visit (owner decision,
 * 1 December 2026). The server decides which question is open; waiting, a new time and a refund
 * are always free here, because the delay was the professional's.
 */
function LateChoice({ visit }: { visit: Visit }) {
  const allow = useAllowMoreTime();
  const name = visit.partner_display_name?.trim() || "Your professional";
  const pending = visit.more_time?.pending ?? null;

  if (pending) {
    return (
      <div role="status" className="mb-4 rounded-control border border-warning-line bg-warning-surface p-4">
        <p className="text-base font-bold text-text">
          {`${name} can reach you by ${clock(pending.arrive_by)}. Will you wait?`}
        </p>
        <p className="mt-1 text-sm leading-6 text-text-secondary">
          {pending.expires_at
            ? `Please answer by ${clock(pending.expires_at)}. If you would rather not wait, pick a new time for free or cancel for a full refund.`
            : "If you would rather not wait, pick a new time for free or cancel for a full refund."}
        </p>
        <Button
          className="mt-3"
          loading={allow.isPending}
          loadingLabel="Saving"
          onClick={() => allow.mutate({ bookingId: visit.id, requestId: pending.id })}
        >
          Yes, I will wait
        </Button>
        {allow.error ? (
          <p className="mt-2 text-sm text-danger-text">{describeError(allow.error, "mutation").message}</p>
        ) : null}
      </div>
    );
  }

  if (isChoosingAfterHandBack(visit)) {
    return (
      <div role="status" className="mb-4 rounded-control border border-warning-line bg-warning-surface p-4">
        <p className="text-base font-bold text-text">Your professional cannot come</p>
        <p className="mt-1 text-sm leading-6 text-text-secondary">
          {`Pick a new time for free, or get a full refund. If you do not choose by ${clock(visit.customer_choice_until)}, we refund you in full automatically.`}
        </p>
      </div>
    );
  }

  if (isVisitLate(visit)) {
    const arrivingBy = visit.more_time?.arriving_by ?? null;
    return (
      <div role="status" className="mb-4 rounded-control border border-warning-line bg-warning-surface p-4">
        <p className="text-base font-bold text-text">
          {arrivingBy ? `${name} is running late, now arriving by ${clock(arrivingBy)}` : `${name} is running late`}
        </p>
        <p className="mt-1 text-sm leading-6 text-text-secondary">
          You can wait, pick a new time for free, or cancel for a full refund.
        </p>
      </div>
    );
  }

  return null;
}

/**
 * The two changes a customer can make to a booked visit, offered where the visit is.
 *
 * Which one is prominent depends on what happened. On an ordinary visit, rescheduling is the
 * gentler answer and cancelling is the fallback. On a visit whose professional released,
 * `canReschedule` is false — there is nobody to move — so cancelling stands alone, unless the
 * hand-back came too late for a search: then the customer chooses a new time or a refund.
 *
 * Shared by the visit page and the one-visit booking overview so the same server rules,
 * sheets and copy are used in both places.
 */
export function VisitActions({ visit }: { visit: Visit }) {
  const [cancelling, setCancelling] = useState(false);
  const [rescheduling, setRescheduling] = useState(false);
  const offersReschedule = canReschedule(visit);
  const offersCancel = canCancel(visit);
  const blockedReason = offersReschedule ? "" : rescheduleBlockedReason(visit);
  const choosing = isChoosingAfterHandBack(visit);
  const late = isVisitLate(visit) || visit.more_time?.pending != null;

  if (!offersCancel && !offersReschedule) return null;

  return (
    <section aria-labelledby="visit-actions" className="mt-6 border-t border-line pt-5">
      <h3 id="visit-actions" className="sr-only">
        Change this visit
      </h3>
      <LateChoice visit={visit} />
      <div className="flex flex-wrap gap-3">
        {offersReschedule ? (
          <Button
            id="visit-reschedule-action"
            variant={choosing ? "primary" : "outline"}
            onClick={() => setRescheduling(true)}
          >
            {choosing || late ? "Pick a new time (free)" : "Reschedule"}
          </Button>
        ) : null}
        {offersCancel ? (
          <Button variant={choosing ? "outline" : "ghost"} onClick={() => setCancelling(true)}>
            {choosing ? "Get a full refund" : late ? "Cancel (full refund)" : "Cancel this visit"}
          </Button>
        ) : null}
      </div>
      {blockedReason ? (
        <p className="mt-3 text-sm leading-6 text-text-secondary">{blockedReason}</p>
      ) : null}
      {visit.status === "RECOVERY_REQUIRED" && !choosing ? (
        <p className="mt-3 text-sm leading-6 text-text-secondary">
          You do not have to decide now — if we cannot find anyone, we cancel this visit and
          refund it in full on our own.
        </p>
      ) : null}

      {offersCancel ? (
        <CancelVisitSheet visit={visit} open={cancelling} onOpenChange={setCancelling} />
      ) : null}
      {offersReschedule ? (
        <RescheduleVisitSheet visit={visit} open={rescheduling} onOpenChange={setRescheduling} />
      ) : null}
    </section>
  );
}
