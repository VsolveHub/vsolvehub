"use client";

import { BookingActionHeading } from "./booking-action-heading";

import { describeError } from "@vsolve/query";
import { Button } from "@vsolve/ui";
import { Layers } from "lucide-react";
import { useId } from "react";

import type { AmendmentView, CrewTermsView } from "../adapters";
import { extraWorkLine } from "../model/extra-work-copy";
import { useAcceptAmendment, useDeclineAmendment } from "../queries";

export function BookingAmendmentRequest({ engagementId, amendment, rates = [], dayLabel, onDone }: {
  engagementId: string;
  amendment: AmendmentView;
  rates?: CrewTermsView["addOnRates"];
  dayLabel?: string;
  onDone?: () => void;
}) {
  const accept = useAcceptAmendment();
  const decline = useDeclineAmendment();
  const titleId = useId();
  if (!amendment.isDecidable) return null;
  const busy = accept.isPending || decline.isPending;
  const lines = amendment.lines.map((line) => ({ ...line, ...extraWorkLine(line, rates) }));
  const isAddOn = lines.length > 0 && lines.every((line) => line.isAddOn);
  const isOvertime = lines.length > 0 && lines.every((line) => /^Overtime:/i.test(line.title));
  const error = accept.isError ? accept.error : decline.isError ? decline.error : null;
  const failure = error === null ? null : describeError(error, "mutation");

  return (
    <section aria-labelledby={titleId} className="min-w-0 rounded-2xl border border-[#f1d7bc] bg-linear-to-br from-[#fffbf5] to-surface p-4 motion-safe:animate-[crew-stage-enter_200ms_ease-out] sm:p-6">
      <BookingActionHeading icon={Layers} id={titleId} title={isAddOn ? "Additional work requested" : isOvertime ? "Extra hours requested" : "Booking change requested"}>
        {dayLabel}
      </BookingActionHeading>
      <dl className="mt-4 space-y-3 rounded-xl bg-[#f7f7f6] p-3">
        {lines.map((line) => (
          <div key={line.position} className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <dt className="break-words text-sm font-medium leading-6 text-text">{line.title}</dt>
              {line.detail !== null ? <dd className="mt-1 text-xs text-text-secondary">{line.detail}</dd> : null}
            </div>
            <dd className="shrink-0 text-base font-semibold tabular-nums text-text">{line.removesScope ? "−" : ""}{line.amountLabel}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-sm leading-5 text-text-secondary">
        {amendment.direction === "charge" ? `If approved, ${amendment.deltaLabel} will be added to your crew charges.` : amendment.direction === "refund" ? `If approved, your crew charges will decrease by ${amendment.deltaLabel}.` : "This change does not affect your crew charges."}
      </p>
      <div className="mt-4 grid grid-cols-[minmax(0,1fr)_auto] gap-2 sm:flex sm:flex-wrap">
        <Button size="sm" className="min-h-11 whitespace-normal" loading={accept.isPending} loadingLabel="Approving" disabled={busy} onClick={() => accept.mutate({ engagementId, amendmentId: amendment.amendmentId }, { onSuccess: onDone })}>
          {amendment.direction === "charge" ? `Approve ${amendment.deltaLabel}` : "Approve change"}
        </Button>
        <Button size="sm" variant="outline" className="min-h-11" loading={decline.isPending} loadingLabel="Declining" disabled={busy} onClick={() => decline.mutate({ engagementId, amendmentId: amendment.amendmentId }, { onSuccess: onDone })}>Decline</Button>
      </div>
      {failure !== null ? <p role="alert" className="mt-3 text-xs leading-5 text-danger-text">{failure.title}. {failure.message}</p> : null}
    </section>
  );
}

