"use client";

import { Card, formatMoney } from "@vsolve/ui";

import { priceExample, type PolicyDraft } from "../model";

export const EXAMPLE_WORK_PAISE = 1_000_000;

/**
 * One ₹10,000 crew or project job broken down into rupees for Customer, Partner, and Vsolve.
 */
export function MoneyExampleCard({
  draft,
  category,
}: {
  draft: PolicyDraft;
  category: string;
}) {
  const example = category
    ? priceExample(draft, { workPaise: EXAMPLE_WORK_PAISE, taxCategory: category })
    : null;

  return (
    <Card padding="none" className="overflow-hidden">
      <div className="px-4 pt-4 pb-3 sm:px-6 sm:pt-5 sm:pb-4">
        <h2 className="text-sm font-bold tracking-tight text-text sm:text-base">
          Example: a {formatMoney(EXAMPLE_WORK_PAISE)} crew or project job, GST-registered partner
        </h2>
      </div>

      {!example ? (
        <p className="px-4 pb-5 text-sm text-text-secondary sm:px-6">
          Fill in every percentage to see what a job would come to.
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-4 px-4 pb-5 sm:px-6 lg:grid-cols-[minmax(0,1.55fr)_minmax(13.5rem,0.85fr)] lg:items-stretch">
          <div className="flex flex-col overflow-hidden rounded-control border border-line bg-surface">
            <dl className="divide-y divide-line text-sm">
              <div className="flex items-baseline justify-between gap-4 px-4 py-3">
                <dt className="text-text-secondary">Partner&apos;s price for the work</dt>
                <dd data-numeric className="shrink-0 font-semibold text-text tabular-nums">
                  {formatMoney(example.work)}
                </dd>
              </div>

              <div className="flex items-baseline justify-between gap-4 px-4 py-3">
                <dt className="text-text-secondary">
                  <span>GST on the work</span>
                  <span className="mt-0.5 block text-xs text-text-muted">
                    The partner pays it to the government.
                  </span>
                </dt>
                <dd data-numeric className="shrink-0 font-semibold text-text tabular-nums">
                  {formatMoney(example.partnerGst)}
                </dd>
              </div>

              {example.platformFee > 0 ? (
                <div className="flex items-baseline justify-between gap-4 px-4 py-3">
                  <dt className="text-text-secondary">
                    <span>Platform fee</span>
                    {draft.platformFeeTreatment === "PARTNER" ? (
                      <span className="mt-0.5 block text-xs text-text-muted">
                        Taken from the partner.
                      </span>
                    ) : null}
                  </dt>
                  <dd data-numeric className="shrink-0 font-semibold text-text tabular-nums">
                    {formatMoney(example.platformFee)}
                  </dd>
                </div>
              ) : null}

              {example.platformFeeGst > 0 ? (
                <div className="flex items-baseline justify-between gap-4 px-4 py-3">
                  <dt className="text-text-secondary">GST on the platform fee</dt>
                  <dd data-numeric className="shrink-0 font-semibold text-text tabular-nums">
                    {formatMoney(example.platformFeeGst)}
                  </dd>
                </div>
              ) : null}
            </dl>

            <div className="mt-auto flex items-center justify-between gap-4 bg-text px-4 py-3.5 text-text-inverse">
              <span className="text-sm font-semibold">Customer pays</span>
              <span data-numeric className="text-base font-extrabold tracking-tight tabular-nums sm:text-lg">
                {formatMoney(example.customerPays)}
              </span>
            </div>
          </div>

          <dl className="grid grid-cols-1 gap-3 min-[380px]:grid-cols-2 lg:grid-cols-1">
            <div className="flex flex-col justify-center rounded-control border border-success-line/60 bg-success-surface px-4 py-3.5">
              <dt className="text-xs font-semibold text-success-text">Partner gets</dt>
              <dd
                data-numeric
                className="mt-1 text-xl font-extrabold tracking-tight text-text tabular-nums sm:text-2xl"
              >
                {formatMoney(example.partnerReceives)}
              </dd>
            </div>

            <div className="flex flex-col justify-center rounded-control border border-info-line/70 bg-info-surface px-4 py-3.5">
              <dt className="text-xs font-semibold text-info-text">Vsolve keeps</dt>
              <dd
                data-numeric
                className="mt-1 text-xl font-extrabold tracking-tight text-text tabular-nums sm:text-2xl"
              >
                {formatMoney(example.vsolveKeeps)}
              </dd>
            </div>
          </dl>
        </div>
      )}
    </Card>
  );
}
