"use client";

import { Button, ErrorState } from "@vsolve/ui";
import type { Schemas } from "@vsolve/api-client";
import { CheckCircle2 } from "lucide-react";
import { useState } from "react";

import { formatBookingDate, formatBookingTime } from "@/features/bookings/view/booking-format";

import { useConfirmCompletion, useDisputeCompletion, type Visit } from "../queries";

type Outcome = Schemas["WorkOutcomeEnum"];

/** One word for what happened to each job, as the professional reported it. */
export const OUTCOME_WORDS: Record<Outcome, string> = {
  COMPLETED: "Done",
  PARTIAL: "Part done",
  NOT_STARTED: "Not done",
  BLOCKED: "Couldn't do",
  NOT_APPLICABLE: "Not needed",
};

export type OutcomeRow = {
  readonly id: string;
  readonly label: string;
  readonly quantity: number;
  readonly word: string;
  /** The professional's reason, for a job they could not do. */
  readonly reason: string;
};

/**
 * What was done, job by job: each reported outcome matched to its job by `work_task_id`. Only what
 * the server sent: an outcome whose job is not on the visit is left out rather than given a name,
 * and no outcomes means no section, never an invented "Done".
 */
export function outcomeRows(visit: Visit): OutcomeRow[] {
  const outcomes = visit.completion?.outcomes ?? [];
  return outcomes.flatMap((outcome) => {
    const task = visit.work_tasks.find((candidate) => candidate.id === outcome.work_task_id);
    if (!task) return [];
    return [
      {
        id: outcome.id,
        label: task.label,
        quantity: outcome.quantity,
        word: OUTCOME_WORDS[outcome.outcome],
        reason: outcome.outcome === "BLOCKED" ? outcome.reason.trim() : "",
      },
    ];
  });
}

/**
 * "Confirm the work" (S3): the Customer's answer to "the work is done", first on the visit page.
 *
 * The one place a Customer answers: the next-step bar and the booking page's "Visit details" lead
 * here. Both answers are full-width and the same size on purpose. A quiet "report a problem" link
 * beside a prominent Confirm is a nudge past a problem, not a choice.
 */
export function CompletionDecision({ visit }: { visit: Visit }) {
  const confirm = useConfirmCompletion();
  const dispute = useDisputeCompletion();
  const [reporting, setReporting] = useState(false);
  const [reason, setReason] = useState("");
  const busy = confirm.isPending || dispute.isPending;

  const completion = visit.completion;
  const name = visit.partner_display_name?.trim() || null;
  const rows = outcomeRows(visit);
  const notes = completion?.notes.trim() ?? "";

  return (
    <section
      aria-labelledby="visit-completion"
      className="rounded-card border border-warning-line bg-surface p-5 shadow-xs"
    >
      <div className="flex items-start gap-3">
        <CheckCircle2 className="mt-0.5 size-6 shrink-0 text-success-text" aria-hidden />
        <div className="min-w-0">
          <h2 id="visit-completion" className="text-lg font-bold leading-snug text-text">
            {name ? `${name} says the work is done` : "Your professional says the work is done"}
          </h2>
          {completion ? (
            <p className="mt-0.5 text-sm text-text-secondary">
              Finished {formatBookingTime(completion.submitted_at)}, {formatBookingDate(completion.submitted_at)}
            </p>
          ) : null}
        </div>
      </div>

      {rows.length > 0 ? (
        <section className="mt-5" aria-labelledby="visit-outcomes">
          <h3 id="visit-outcomes" className="text-xs font-semibold uppercase tracking-wide text-text-muted">
            What was done
          </h3>
          <ul className="mt-2 flex flex-col gap-2 text-sm">
            {rows.map((row) => (
              <li key={row.id}>
                <div className="flex items-start justify-between gap-3">
                  <span className="text-text">
                    {row.label}
                    {row.quantity > 1 ? <span className="text-text-secondary"> × {row.quantity}</span> : null}
                  </span>
                  <span className="shrink-0 font-semibold text-text">{row.word}</span>
                </div>
                {row.reason ? <p className="mt-0.5 text-text-secondary">{row.reason}</p> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {notes ? (
        <section className="mt-5" aria-labelledby="visit-notes">
          <h3 id="visit-notes" className="text-xs font-semibold uppercase tracking-wide text-text-muted">
            {name ? `Note from ${name}` : "Note from your professional"}
          </h3>
          <p className="mt-1 text-sm leading-6 text-text">“{notes}”</p>
        </section>
      ) : null}

      {confirm.isError || dispute.isError ? (
        <ErrorState
          inline
          className="mt-4"
          title="We could not record that"
          message="Nothing has changed. We have re-checked the visit — try again."
        />
      ) : null}

      {reporting ? (
        <div className="mt-5">
          <label htmlFor="dispute-reason" className="text-sm font-semibold text-text">
            What is wrong?
          </label>
          <textarea
            id="dispute-reason"
            className="mt-1 min-h-24 w-full rounded-control border border-line bg-surface p-2 text-sm"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            maxLength={240}
          />
          <div className="mt-3 flex flex-wrap gap-3">
            <Button
              disabled={reason.trim().length === 0 || busy}
              loading={dispute.isPending}
              loadingLabel="Sending"
              onClick={() =>
                dispute.mutate({
                  bookingId: visit.id,
                  expectedVersion: visit.version,
                  disputeReason: reason.trim(),
                })
              }
            >
              Send report
            </Button>
            <Button variant="ghost" disabled={busy} onClick={() => setReporting(false)}>
              Back
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-5 flex flex-col gap-3">
          <Button
            size="lg"
            className="w-full"
            loading={confirm.isPending}
            loadingLabel="Confirming"
            disabled={busy}
            onClick={() => confirm.mutate({ bookingId: visit.id, expectedVersion: visit.version })}
          >
            Yes, the work is done
          </Button>
          <Button size="lg" variant="outline" className="w-full" disabled={busy} onClick={() => setReporting(true)}>
            Something is not right
          </Button>
        </div>
      )}

      {completion ? (
        <p className="mt-4 text-sm leading-6 text-text-secondary">
          No answer by {formatBookingTime(completion.responds_by)}, {formatBookingDate(completion.responds_by)}? We
          confirm it for you.
        </p>
      ) : null}
    </section>
  );
}
