"use client";

import { groupDayRates } from "@vsolve/query";
import { Card, EmptyState, formatMoney, useT } from "@vsolve/ui";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";

import { asyncStateFrom, AsyncSection } from "@/components/async-section";
import { WORKFORCE_WORKSPACE } from "@/features/workspace/registry";
import { WorkspaceRoute } from "@/features/workspace/view/workspace-route";

import { usePartnerDayRates, type PartnerDayRate } from "../queries";

/**
 * "My day rates" — what a crew lead earns per person per day, in each area they work.
 *
 * Read-only, and the figures are the lead's own side only: the amount they receive per head per
 * day (paid by the Customer at day end), the overtime rate per extra hour, the length of a day and
 * what the day includes. It sits under Me beside the crew roster because it is the answer to "what
 * will I be paid before I accept?", and it is authorized the same way (`crew.manage`).
 */
export function DayRatesScreen() {
  return (
    <WorkspaceRoute workspaceKey={WORKFORCE_WORKSPACE} actions={["crew.manage"]}>
      {() => <DayRatesPanel />}
    </WorkspaceRoute>
  );
}

function DayRatesPanel() {
  const t = useT();
  const rates = usePartnerDayRates();

  return (
    <>
      <div className="mb-2">
        <Link
          href="/me"
          className="inline-flex min-h-11 items-center gap-1.5 text-xs font-semibold text-text-secondary transition-colors hover:text-navy-900"
        >
          <ArrowLeft size={16} aria-hidden />
          {t("me.language.backToAccount")}
        </Link>
      </div>
      <h1 className="text-xl font-semibold text-text">{t("dayRates.title")}</h1>
      <p className="text-sm leading-6 text-text-secondary">{t("dayRates.description")}</p>

      <AsyncSection
        state={asyncStateFrom(rates, (data) => groupDayRates(data.rates))}
        label={t("dayRates.loading")}
        onRetry={() => void rates.refetch()}
        isEmpty={(groups) => groups.length === 0}
        empty={
          <EmptyState title={t("dayRates.emptyTitle")} description={t("dayRates.emptyBody")} />
        }
      >
        {(groups) => (
          <div className="flex flex-col gap-5">
            {groups.map((group) => (
              <section key={group.trade} className="flex flex-col gap-2.5">
                <h2 className="text-base font-semibold text-text">{group.trade}</h2>
                <ul className="flex list-none flex-col gap-3 p-0">
                  {group.rows.map((row) => (
                    <li key={`${row.capability_id}:${row.service_area_id}`}>
                      <RateCard row={row} />
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </AsyncSection>
    </>
  );
}

function RateCard({ row }: { readonly row: PartnerDayRate }) {
  const t = useT();
  return (
    <Card className="flex flex-col gap-2 p-4">
      <p className="text-xs font-semibold uppercase tracking-wider text-text-muted">
        {row.service_area_name}
      </p>
      <p className="text-lg font-bold text-text">
        {t("dayRates.perPersonPerDay", { amount: formatMoney(row.lead_day_receipt_paise) })}
      </p>
      <p className="text-sm text-text-secondary">
        {t("dayRates.dayLength", { hours: row.standard_day_hours })}
        {" · "}
        {t("dayRates.overtime", { amount: formatMoney(row.overtime_hourly_paise) })}
      </p>
      {row.inclusions.length > 0 ? (
        <div className="mt-1">
          <p className="text-xs font-semibold text-text">{t("dayRates.includes")}</p>
          <ul className="mt-1 list-disc pl-5 text-sm leading-6 text-text-secondary">
            {row.inclusions.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </Card>
  );
}
