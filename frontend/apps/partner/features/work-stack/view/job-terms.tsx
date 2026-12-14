"use client";

import { Sheet, formatMoney, useT } from "@vsolve/ui";
import { useState } from "react";
import { ChevronRight, Clock3, Timer } from "lucide-react";

import { overtimeLine } from "@/features/crew-offer/model/offer-state";
import type { Engagement } from "@/features/engagement/queries";

/** Published shift length and overtime rate, followed by the full terms sheet. */
type CrewTerms = NonNullable<Engagement["crew_terms"]>;

export function JobTermsChips({ terms }: { readonly terms: CrewTerms }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  // Zero or missing is "not published", never "no hours" — a chip is only drawn for a real figure.
  const dayHours = (terms.standard_day_hours ?? 0) > 0 ? terms.standard_day_hours : null;
  const overtimeRate = (terms.overtime_hourly_paise ?? 0) > 0 ? terms.overtime_hourly_paise : null;

  return (
    <>
      <ul className="m-0 grid list-none gap-3 p-0" aria-label={t("work.engagementJob.chip.label")}>
        {dayHours === null ? null : (
          <li className="flex items-center gap-2.5 text-sm text-text"><Clock3 className="size-4 shrink-0 text-text-muted" aria-hidden /><span className="min-w-0 break-words">{t("work.engagementJob.chip.dayHours", { hours: dayHours })}</span></li>
        )}
        {overtimeRate === null ? null : (
          <li className="flex items-start gap-2.5 text-sm leading-5 text-text">
            <Timer className="mt-0.5 size-4 shrink-0 text-text-muted" aria-hidden /><span className="min-w-0 break-words">{t("work.engagementJob.chip.overtime", { rate: formatMoney(overtimeRate) })}</span>
          </li>
        )}
        <li>
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg border border-line bg-surface-sunken px-3 py-2 text-left text-xs font-semibold text-action-secondary transition-colors hover:bg-surface-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
          >
            {t("work.engagementJob.chip.terms")} <ChevronRight className="size-4 shrink-0" aria-hidden />
          </button>
        </li>
      </ul>
      <JobTermsSheet terms={terms} open={open} onOpenChange={setOpen} />
    </>
  );
}

function JobTermsSheet({
  terms,
  open,
  onOpenChange,
}: {
  readonly terms: CrewTerms;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const overtime = overtimeLine(t, terms.overtime_hourly_paise, terms.standard_day_hours);
  const inclusions = terms.inclusions.filter((line) => line.trim() !== "");

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={t("work.engagementJob.terms.title")}>
      <div className="flex flex-col gap-4 pb-2 text-sm leading-6 text-text">
        <p className="font-semibold">
          {t("work.engagementJob.terms.rate", { amount: formatMoney(terms.per_worker_day_paise) })}
        </p>
        {terms.standard_day_hours !== null && terms.standard_day_hours > 0 ? (
          <p>{t("work.engagementJob.chip.dayHours", { hours: terms.standard_day_hours })}</p>
        ) : null}
        {overtime === null ? null : (
          <p>
            {overtime}. {t("work.engagementJob.terms.overtimeNeedsOk")}
          </p>
        )}
        {inclusions.length === 0 ? null : (
          <div>
            <p className="font-semibold">{t("work.engagementJob.terms.included")}</p>
            <ul className="mt-1 flex list-disc flex-col gap-1 pl-5">
              {inclusions.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
        )}
        <p className="text-text-secondary">{t("work.engagementJob.customerPaysEvening")}</p>
      </div>
    </Sheet>
  );
}
