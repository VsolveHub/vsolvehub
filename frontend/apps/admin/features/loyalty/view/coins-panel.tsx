"use client";

import { Card, DataTable, Field, Input, LoadMore, type Column } from "@vsolve/ui";
import Link from "next/link";
import { useState } from "react";

import { CHIP_STRIP_STYLES, filterChipStyles } from "@/features/money/service-tabs";
import { useDebounced } from "@/features/shared/use-debounced";

import {
  COIN_FILTERS,
  customerCount,
  rupees,
  useCoinCustomers,
  useCoinSummary,
  type CoinFilter,
  type CoinRow,
  type CoinSummary,
} from "../queries";
import { EarnRulesPanel, NoBookingRuleWarning } from "./earn-rules-panel";
import { CoinUseRules } from "./money-rules";
import { SummaryTiles, type SummaryTile } from "./panel-parts";

const number = (value: number) => value.toLocaleString("en-IN");

function tiles(summary: CoinSummary): SummaryTile[] {
  return [
    {
      label: "Coins customers can use",
      value: number(summary.usable_coins),
      note: `Worth ${rupees(summary.usable_value_paise)}`,
    },
    { label: "Customers with coins", value: number(summary.usable_customers), note: "Can use them now" },
    {
      label: "Given this month",
      value: number(summary.given_this_month_coins),
      note: `To ${customerCount(summary.given_this_month_customers)}`,
    },
    {
      label: "Used this month",
      value: number(summary.used_this_month_coins),
      note: `By ${customerCount(summary.used_this_month_customers)}`,
    },
    {
      label: "Waiting",
      value: number(summary.waiting_coins),
      note: `Given to ${customerCount(summary.waiting_customers)}, not usable yet`,
    },
    {
      label: "Expiring in 30 days",
      value: number(summary.expiring_coins),
      note: `Held by ${customerCount(summary.expiring_customers)}`,
    },
  ];
}

const COLUMNS: Column<CoinRow>[] = [
  {
    id: "customer",
    header: "Customer",
    cell: (row) => (
      <Link href={`/operations/customers/${row.customer_id}`} className="block min-w-36 hover:underline">
        <span className="block font-semibold text-text-link">{row.full_name || "No name given"}</span>
        <span className="block text-xs text-text-secondary">{row.phone_number}</span>
      </Link>
    ),
  },
  {
    id: "usable",
    header: "Can use now",
    numeric: true,
    cell: (row) => <span className="font-semibold text-navy-900">{number(row.usable_coins)}</span>,
  },
  { id: "waiting", header: "Waiting", numeric: true, cell: (row) => number(row.waiting_coins) },
  { id: "expiring", header: "Expiring soon", numeric: true, cell: (row) => number(row.expiring_coins) },
  { id: "used", header: "Used", numeric: true, cell: (row) => number(row.used_coins) },
  { id: "expired", header: "Expired", numeric: true, cell: (row) => number(row.expired_coins) },
];

/** Who has coins, how customers earn them, and how they use them. */
export function CoinsPanel() {
  const [state, setState] = useState<CoinFilter>("all");
  const [search, setSearch] = useState("");
  const q = useDebounced(search.trim());
  const summary = useCoinSummary();
  const customers = useCoinCustomers(state, q);

  return (
    <section className="flex flex-col gap-5">
      <SummaryTiles
        tiles={summary.data ? tiles(summary.data) : undefined}
        error={summary.error}
        onRetry={() => void summary.refetch()}
      />

      <NoBookingRuleWarning />

      <div className="flex flex-col gap-4">
        <h2 className="text-base font-semibold text-navy-900">Who has coins</h2>
        <Field label="Search" showOptional={false} className="w-full sm:max-w-sm">
          <Input
            type="search"
            inputMode="search"
            value={search}
            placeholder="Mobile number or name"
            onChange={(event) => setSearch(event.target.value)}
          />
        </Field>
        <div role="group" aria-label="Filter customers with coins" className={CHIP_STRIP_STYLES}>
          {COIN_FILTERS.map((filter) => (
            <button
              key={filter.key}
              type="button"
              aria-pressed={state === filter.key}
              className={filterChipStyles(state === filter.key)}
              onClick={() => setState(filter.key)}
            >
              {filter.label}
            </button>
          ))}
        </div>
        <DataTable
          caption="Customers with coins, most usable coins first"
          data={customers.items}
          columns={COLUMNS}
          keyExtractor={(row) => row.customer_id}
          isLoading={customers.isLoading}
          isError={Boolean(customers.error)}
          onRetry={() => void customers.refetch()}
          emptyMessage={
            q || state !== "all" ? "No customer matches." : "No customer has been given coins yet."
          }
        />
        <LoadMore hasMore={customers.hasMore} loading={customers.loadingMore} onLoadMore={customers.loadMore} />
      </div>

      <EarnRulesPanel />

      <Card padding="md">
        <h2 className="mb-3 text-base font-semibold text-navy-900">How customers use coins</h2>
        <CoinUseRules />
      </Card>
    </section>
  );
}
