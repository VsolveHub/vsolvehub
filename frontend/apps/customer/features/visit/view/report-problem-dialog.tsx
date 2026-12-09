"use client";

import { describeError } from "@vsolve/query";
import { Button, Dialog, ErrorState, Textarea, cn } from "@vsolve/ui";
import { useState } from "react";

import { DISPUTE_PROBLEMS, clipText, disputeReason, noteRoom, type DisputeProblem } from "../dispute-report";
import { useDisputeCompletion, type Visit } from "../queries";
import type { OutcomeRow } from "./completion-decision";

/** One tap-to-pick chip: a checkbox that looks like a chip (same look as the crew question chips). */
function Chip({
  label,
  checked,
  disabled,
  onToggle,
}: {
  label: string;
  checked: boolean;
  disabled: boolean;
  onToggle: () => void;
}) {
  return (
    <label
      className={cn(
        "relative flex min-h-11 cursor-pointer items-center rounded-control border px-4 py-2 text-sm",
        "has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus-ring",
        checked
          ? "border-selected bg-selected-surface font-semibold text-text"
          : "border-line-strong bg-surface font-medium text-text-secondary hover:bg-surface-hover hover:text-text",
      )}
    >
      <input type="checkbox" checked={checked} disabled={disabled} onChange={onToggle} className="sr-only" />
      {label}
    </label>
  );
}

function toggled<T>(list: readonly T[], item: T): T[] {
  return list.includes(item) ? list.filter((entry) => entry !== item) : [...list, item];
}

/**
 * "Something is not right" (S4). Chips instead of an empty box, "Which job?" only when there is
 * more than one, an optional note, and Send off until a chip is picked.
 */
export function ReportProblemDialog({
  visit,
  rows,
  open,
  onClose,
}: {
  visit: Visit;
  rows: readonly OutcomeRow[];
  open: boolean;
  onClose: () => void;
}) {
  const dispute = useDisputeCompletion();
  const [problems, setProblems] = useState<DisputeProblem[]>([]);
  const [jobs, setJobs] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const busy = dispute.isPending;
  const name = visit.partner_display_name?.trim() || null;
  const room = noteRoom(problems);

  const send = () =>
    dispute.mutate(
      {
        bookingId: visit.id,
        expectedVersion: visit.version,
        disputeReason: disputeReason(problems, note),
        ...(jobs.length > 0 ? { disputedOutcomeIds: jobs } : {}),
      },
      { onSuccess: onClose },
    );

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
      dismissable={!busy}
      title="What is not right?"
      description="Tap all that apply."
    >
      <div className="space-y-5">
        <div role="group" aria-label="What is not right?" className="flex flex-wrap gap-2">
          {DISPUTE_PROBLEMS.map((problem) => (
            <Chip
              key={problem}
              label={problem}
              checked={problems.includes(problem)}
              disabled={busy}
              onToggle={() => setProblems((current) => toggled(current, problem))}
            />
          ))}
        </div>

        {rows.length >= 2 ? (
          <fieldset>
            <legend className="mb-2 text-xs font-semibold uppercase tracking-wide text-text-muted">
              Which job?
            </legend>
            <div className="space-y-1.5">
              {rows.map((row) => (
                <label key={row.id} className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-text">
                  <input
                    type="checkbox"
                    checked={jobs.includes(row.id)}
                    disabled={busy}
                    onChange={() => setJobs((current) => toggled(current, row.id))}
                    className="size-4 accent-action"
                  />
                  {row.label}
                </label>
              ))}
            </div>
          </fieldset>
        ) : null}

        <div>
          <label htmlFor="dispute-note" className="mb-1 block text-sm font-semibold text-text">
            Anything else? (optional)
          </label>
          <Textarea
            id="dispute-note"
            rows={3}
            maxLength={room}
            disabled={busy}
            value={note}
            onChange={(event) => setNote(clipText(event.target.value, room))}
          />
        </div>

        <p className="text-sm leading-6 text-text-secondary">
          We hold {name ? `${name}'s` : "your professional's"} payment until we sort this out with you.
        </p>

        {dispute.isError ? (
          <ErrorState
            inline
            title="We could not send that"
            message={describeError(dispute.error, "mutation").message}
          />
        ) : null}

        <Button
          size="lg"
          className="w-full"
          disabled={problems.length === 0 || busy}
          loading={busy}
          loadingLabel="Sending"
          onClick={send}
        >
          Send report
        </Button>
      </div>
    </Dialog>
  );
}
