"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { describeError, useBrowseList } from "@vsolve/query";
import { ErrorState, LoadMore, Skeleton, formatDate, formatMoney } from "@vsolve/ui";

import {
  PERIOD_LABELS,
  fetchMoneyPayments,
  fetchMoneySummary,
  moneySummaryKey,
  type MoneyPeriod,
  type MoneyService,
  type MoneySummary,
} from "./queries";
import { ChargebackAction, canRecordChargeback } from "./chargeback-action";
import { CHIP_STRIP_STYLES, filterChipStyles } from "./service-tabs";

const PERIODS: MoneyPeriod[] = ["this_month", "last_month", "all"];

/**
 * One service's money: how it earns, the totals for a period, each plan's buyers and revenue,
 * and who paid. Everything comes from the server for this service only.
 */
export function MoneyTab({ service }: { service: MoneyService }) {
  const [period, setPeriod] = useState<MoneyPeriod>("this_month");
  const summary = useQuery({
    queryKey: moneySummaryKey(service, period),
    queryFn: () => fetchMoneySummary(service, period),
  });

  return (
    <div className="space-y-5">
      <div role="group" aria-label="Period" className={CHIP_STRIP_STYLES}>
        {PERIODS.map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={period === value}
            className={filterChipStyles(period === value)}
            onClick={() => setPeriod(value)}
          >
            {PERIOD_LABELS[value]}
          </button>
        ))}
      </div>

      {summary.isLoading ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-24 w-full" />
          ))}
        </div>
      ) : summary.error ? (
        <ErrorState
          title="Could not load the money summary"
          message={describeError(summary.error).message}
          actionLabel="Try again"
          onAction={() => void summary.refetch()}
        />
      ) : summary.data ? (
        <SummaryView summary={summary.data} />
      ) : null}

      <Payments service={service} period={period} />
    </div>
  );
}

function SummaryView({ summary }: { summary: MoneySummary }) {
  return (
    <>
      <p className="rounded-xl border border-line bg-surface-sunken px-4 py-3 text-sm text-text-secondary">
        <span className="font-semibold text-text">How this earns: </span>
        {summary.model}
      </p>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="money-totals">
        {summary.totals.map((item) => (
          <div key={item.key} className="rounded-xl border border-line bg-surface p-4">
            <p className="text-xs font-medium text-text-secondary">{item.label}</p>
            <p className="mt-1 text-xl font-bold text-navy-900">
              {item.kind === "money"
                ? formatMoney(item.value)
                : item.kind === "percent"
                  ? `${item.value}%`
                  : item.value.toLocaleString("en-IN")}
            </p>
            {item.note ? <p className="mt-1 text-xs text-text-muted">{item.note}</p> : null}
          </div>
        ))}
      </div>

      {summary.plans.length > 0 ? (
        <section className="rounded-xl border border-line bg-surface">
          <h3 className="border-b border-line px-4 py-3 text-sm font-bold text-navy-900">
            Subscription plans
          </h3>
          <div className="p-3 md:overflow-x-auto md:p-0">
            <table className="block w-full text-left text-sm md:table md:min-w-[560px]">
              <thead className="hidden text-xs text-text-secondary md:table-header-group">
                <tr>
                  <th className="px-4 py-2 font-medium">Plan</th>
                  <th className="px-4 py-2 font-medium">Price</th>
                  <th className="px-4 py-2 font-medium">Bought</th>
                  <th className="px-4 py-2 font-medium">On it now</th>
                  <th className="px-4 py-2 font-medium">Revenue</th>
                </tr>
              </thead>
              <tbody className="block space-y-3 md:table-row-group md:space-y-0">
                {summary.plans.map((plan) => (
                  <tr
                    key={plan.id}
                    className="block space-y-1.5 rounded-lg border border-line p-3 md:table-row md:space-y-0 md:rounded-none md:border-x-0 md:border-b-0 md:border-t md:p-0"
                  >
                    <td className="block pb-1.5 border-b border-line/60 md:table-cell md:border-b-0 md:px-4 md:py-2.5">
                      <span className="font-semibold text-text">{plan.name}</span>
                      {plan.is_active ? null : (
                        <span className="ml-2 text-xs text-text-muted">(not on sale)</span>
                      )}
                    </td>
                    <td className="flex items-center justify-between gap-3 py-0.5 md:table-cell md:px-4 md:py-2.5">
                      <span className="text-xs text-text-secondary md:hidden">Price</span>
                      <span>
                        {formatMoney(plan.price_paise)} / {plan.duration_days} days
                      </span>
                    </td>
                    <td className="flex items-center justify-between gap-3 py-0.5 md:table-cell md:px-4 md:py-2.5">
                      <span className="text-xs text-text-secondary md:hidden">Bought</span>
                      <span>{plan.purchases}</span>
                    </td>
                    <td className="flex items-center justify-between gap-3 py-0.5 md:table-cell md:px-4 md:py-2.5">
                      <span className="text-xs text-text-secondary md:hidden">On it now</span>
                      <span>{plan.active_now}</span>
                    </td>
                    <td className="flex items-center justify-between gap-3 py-0.5 font-semibold md:table-cell md:px-4 md:py-2.5">
                      <span className="text-xs font-normal text-text-secondary md:hidden">Revenue</span>
                      <span>{formatMoney(plan.revenue_paise)}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </>
  );
}

function Payments({ service, period }: { service: MoneyService; period: MoneyPeriod }) {
  const payments = useBrowseList(["ops-money-payments", service, period], (offset, limit) =>
    fetchMoneyPayments(service, period, offset, limit),
  );

  return (
    <section className="rounded-xl border border-line bg-surface">
      <h3 className="border-b border-line px-4 py-3 text-sm font-bold text-navy-900">Who paid</h3>
      {payments.isLoading ? (
        <div className="p-4">
          <Skeleton className="h-20 w-full" />
        </div>
      ) : payments.error ? (
        <div className="p-4">
          <ErrorState
            title="Could not load payments"
            message={describeError(payments.error).message}
            actionLabel="Try again"
            onAction={() => void payments.refetch()}
          />
        </div>
      ) : payments.items.length === 0 ? (
        <p className="px-4 py-6 text-sm text-text-secondary">No payments in this period.</p>
      ) : (
        <div className="p-3 lg:overflow-x-auto lg:p-0">
          <table className="block w-full text-left text-sm lg:table lg:min-w-[960px]">
            <thead className="hidden text-xs text-text-secondary lg:table-header-group">
              <tr>
                <th className="px-4 py-2 font-medium">Paid on</th>
                <th className="px-4 py-2 font-medium">Who</th>
                <th className="px-4 py-2 font-medium">For</th>
                <th className="px-4 py-2 font-medium">Bill value</th>
                <th className="px-4 py-2 font-medium">Coupon</th>
                <th className="px-4 py-2 font-medium">Customer paid</th>
                <th className="px-4 py-2 font-medium">Cash refunded</th>
                <th className="px-4 py-2 font-medium">Platform share</th>
                <th className="px-4 py-2 font-medium">Status</th>
                {service === "workforce" ? <th className="px-4 py-2 font-medium"><span className="sr-only">Actions</span></th> : null}
              </tr>
            </thead>
            <tbody className="block space-y-3 lg:table-row-group lg:space-y-0">
              {payments.items.map((row) => (
                <tr
                  key={row.id}
                  className="block space-y-1.5 rounded-lg border border-line p-3 lg:table-row lg:space-y-0 lg:rounded-none lg:border-x-0 lg:border-b-0 lg:border-t lg:p-0"
                >
                  <td className="flex items-center justify-between gap-3 py-0.5 text-xs text-text-secondary lg:table-cell lg:whitespace-nowrap lg:px-4 lg:py-2.5 lg:text-sm lg:text-text">
                    <span className="lg:hidden">Paid on</span>
                    <span>{formatDate(row.paid_at)}</span>
                  </td>
                  <td className="block pb-1.5 border-b border-line/60 lg:table-cell lg:border-b-0 lg:px-4 lg:py-2.5">
                    <span className="block font-semibold text-text">{row.payer_name || "—"}</span>
                    <span className="block text-xs text-text-muted">{row.payer_phone}</span>
                  </td>
                  <td className="flex items-start justify-between gap-3 py-0.5 lg:table-cell lg:px-4 lg:py-2.5">
                    <span className="text-xs text-text-secondary lg:hidden">For</span>
                    <span className="text-right lg:text-left">{row.item}</span>
                  </td>
                  <td className="flex items-center justify-between gap-3 py-0.5 lg:table-cell lg:px-4 lg:py-2.5">
                    <span className="text-xs text-text-secondary lg:hidden">Bill value</span>
                    <span>{formatMoney(row.bill_paise)}</span>
                  </td>
                  <td className="flex items-center justify-between gap-3 py-0.5 lg:table-cell lg:px-4 lg:py-2.5">
                    <span className="text-xs text-text-secondary lg:hidden">Coupon</span>
                    <span>{row.coupon_discount_paise ? `−${formatMoney(row.coupon_discount_paise)}` : "—"}</span>
                  </td>
                  <td className="flex items-center justify-between gap-3 py-0.5 lg:table-cell lg:px-4 lg:py-2.5">
                    <span className="text-xs text-text-secondary lg:hidden">Customer paid</span>
                    <span className="font-semibold">{formatMoney(row.customer_paid_paise)}</span>
                  </td>
                  <td className="flex items-center justify-between gap-3 py-0.5 lg:table-cell lg:px-4 lg:py-2.5">
                    <span className="text-xs text-text-secondary lg:hidden">Cash refunded</span>
                    <span className="text-right lg:text-left">
                      {row.cash_refunded_paise ? formatMoney(row.cash_refunded_paise) : "—"}
                      {row.refund_pending_paise ? (
                        <span className="block text-xs text-warning-text">
                          {formatMoney(row.refund_pending_paise)} still to return
                        </span>
                      ) : null}
                    </span>
                  </td>
                  <td className="flex items-center justify-between gap-3 py-0.5 font-semibold lg:table-cell lg:px-4 lg:py-2.5">
                    <span className="text-xs font-normal text-text-secondary lg:hidden">Platform share</span>
                    <span>{formatMoney(row.platform_paise)}</span>
                  </td>
                  <td className="flex items-center justify-between gap-3 py-0.5 text-xs lg:table-cell lg:px-4 lg:py-2.5">
                    <span className="text-text-secondary lg:hidden">Status</span>
                    <span>{row.status.replaceAll("_", " ").toLowerCase()}</span>
                  </td>
                  {service === "workforce" ? (
                    <td className="flex justify-end pt-2 border-t border-line/60 lg:table-cell lg:border-t-0 lg:px-4 lg:py-2.5 lg:text-right">
                      {canRecordChargeback(row) ? (
                        <ChargebackAction paymentId={row.id} onlinePaise={row.online_paise} />
                      ) : null}
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
          <div className="p-3">
            <LoadMore
              hasMore={payments.hasMore}
              loading={payments.loadingMore}
              onLoadMore={payments.loadMore}
              label="Show more payments"
            />
          </div>
        </div>
      )}
    </section>
  );
}

/** The server's true listing counts, keyed, for a page's count cards. */
export function useListingCounts(service: MoneyService): Record<string, number> | null {
  const summary = useQuery({
    queryKey: moneySummaryKey(service, "this_month"),
    queryFn: () => fetchMoneySummary(service, "this_month"),
  });
  const rows = summary.data?.listing_counts;
  // Until the server answers (or if it answers oddly), the page falls back to its own counts.
  if (!Array.isArray(rows)) return null;
  return Object.fromEntries(rows.map((row) => [row.key, row.count]));
}
