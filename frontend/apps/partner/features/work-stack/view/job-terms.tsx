"use client";

import { Sheet, formatMoney, useT } from "@vsolve/ui";
import { useState } from "react";

import { overtimeLine } from "@/features/crew-offer/model/offer-state";
import type { Engagement } from "@/features/engagement/queries";

/**
 * What a crew job's terms look like on the job page: three short chips, and the full list one tap
 * away. The job page used to print every inclusion as a paragraph; a lead reads those once, so the
 * page keeps "8-hour day", "₹120/hr extra · customer OK" and "Terms ›", and the sheet holds the rest.
 */
type CrewTerms = NonNullable<Engagement["crew_terms"]>;

const CHIP =
  "inline-flex min-h-9 items-center rounded-full border border-line bg-surface px-3 text-sm font-semibold text-text";

export function JobTermsChips({ terms }: { readonly terms: CrewTerms }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  // Zero or missing is "not published", never "no hours" — a chip is only drawn for a real figure.
  const dayHours = (terms.standard_day_hours ?? 0) > 0 ? terms.standard_day_hours : null;
  const overtimeRate = (terms.overtime_hourly_paise ?? 0) > 0 ? terms.overtime_hourly_paise : null;

  return (
    <>
      <ul className="flex list-none flex-wrap gap-2 p-0" aria-label={t("work.engagementJob.chip.label")}>
        {dayHours === null ? null : (
          <li className={CHIP}>{t("work.engagementJob.chip.dayHours", { hours: dayHours })}</li>
        )}
        {overtimeRate === null ? null : (
          <li className={CHIP}>
            {t("work.engagementJob.chip.overtime", { rate: formatMoney(overtimeRate) })}
          </li>
        )}
        <li>
          <button
            type="button"
            onClick={() => setOpen(true)}
            className={`${CHIP} gap-1 text-action-secondary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring`}
          >
            {t("work.engagementJob.chip.terms")} <span aria-hidden>›</span>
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
