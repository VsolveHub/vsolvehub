"use client";

import { Button, DataTable, Field, Input, LoadMore, buttonStyles, type Column } from "@vsolve/ui";
import { Download } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { customerCount, rupees } from "@/features/loyalty/queries";
import { TopUpLimitsCard } from "@/features/loyalty/view/money-rules";
import { SummaryTiles, type SummaryTile } from "@/features/loyalty/view/panel-parts";
import { CHIP_STRIP_STYLES, filterChipStyles } from "@/features/money/service-tabs";
import { useDebounced } from "@/features/shared/use-debounced";

import {
  WALLET_FILTERS,
  useWalletSummary,
  useWallets,
  walletExportUrl,
  type WalletFilter,
  type WalletRow,
  type WalletSummary,
} from "../queries";

const WHEN = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" });

function count(value: number, one: string, many: string): string {
  return `${value.toLocaleString("en-IN")} ${value === 1 ? one : many}`;
}

function tiles(summary: WalletSummary): SummaryTile[] {
  return [
    { label: "Owed to customers", value: rupees(summary.total_paise), note: "Total wallet balance" },
    {
      label: "Customers with money",
      value: summary.funded_customers.toLocaleString("en-IN"),
      note: "Balance above ₹0",
    },
    {
      label: "Added this month",
      value: rupees(summary.added_this_month_paise),
      note: customerCount(summary.added_this_month_customers),
    },
    {
      label: "Spent this month",
      value: rupees(summary.spent_this_month_paise),
      note: customerCount(summary.spent_this_month_customers),
    },
    {
      label: "On hold",
      value: rupees(summary.on_hold_paise),
      note: `Set aside by ${customerCount(summary.on_hold_customers)}`,
    },
    {
      label: "Pending payments",
      value: rupees(summary.pending_paise),
      note: `${count(summary.pending_payments, "top-up", "top-ups")}, not in any balance`,
    },
  ];
}

const COLUMNS: Column<WalletRow>[] = [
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
    id: "available",
    header: "Available",
    numeric: true,
    cell: (row) => <span className="font-semibold text-navy-900">{rupees(row.available_paise)}</span>,
  },
  { id: "on-hold", header: "On hold", numeric: true, cell: (row) => rupees(row.on_hold_paise) },
  { id: "added", header: "Added", numeric: true, cell: (row) => rupees(row.added_paise) },
  { id: "spent", header: "Spent", numeric: true, cell: (row) => rupees(row.spent_paise) },
  { id: "refunded", header: "Refunded", numeric: true, cell: (row) => rupees(row.refunded_paise) },
  { id: "other", header: "Other credits", numeric: true, cell: (row) => rupees(row.other_credits_paise) },
  {
    id: "activity",
    header: "Last activity",
    cell: (row) => (
      <span className="whitespace-nowrap">
        {row.last_activity_at ? WHEN.format(new Date(row.last_activity_at)) : "None yet"}
      </span>
    ),
  },
];

/** How much customer money we hold, who holds it, and which payments need a person. */
export function WalletsPanel() {
  const [state, setState] = useState<WalletFilter>("all");
  const [search, setSearch] = useState("");
  const q = useDebounced(search.trim());
  const summary = useWalletSummary();
  const wallets = useWallets(state, q);
  const stuck = summary.data?.attention_payments ?? 0;

  return (
    <section className="flex flex-col gap-5">
      <SummaryTiles
        tiles={summary.data ? tiles(summary.data) : undefined}
        error={summary.error}
        onRetry={() => void summary.refetch()}
      />

      {stuck > 0 && summary.data ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-danger-line bg-danger-surface p-4"
        >
          <p className="text-sm text-danger-text">
            <strong>
              {count(stuck, "payment needs", "payments need")} attention ({rupees(summary.data.attention_paise)}).
            </strong>{" "}
            The customer may have paid without getting the money in their wallet.
          </p>
          <Button size="sm" variant="outline" onClick={() => setState("attention")}>
            Show them
          </Button>
        </div>
      ) : null}

      <div className="flex flex-wrap items-end justify-between gap-3">
        <Field label="Search" showOptional={false} className="w-full sm:max-w-sm">
          <Input
            type="search"
            inputMode="search"
            value={search}
            placeholder="Mobile number or name"
            onChange={(event) => setSearch(event.target.value)}
          />
        </Field>
        <a
          className={buttonStyles({ variant: "outline", size: "sm", className: "whitespace-nowrap" })}
          href={walletExportUrl(state, q)}
        >
          <Download aria-hidden className="mr-1.5 h-3.5 w-3.5 shrink-0" />
          Download this list
        </a>
      </div>

      <div role="group" aria-label="Filter wallets" className={CHIP_STRIP_STYLES}>
        {WALLET_FILTERS.map((filter) => (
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
        caption="Customer wallets, highest balance first"
        data={wallets.items}
        columns={COLUMNS}
        keyExtractor={(row) => row.customer_id}
        isLoading={wallets.isLoading}
        isError={Boolean(wallets.error)}
        onRetry={() => void wallets.refetch()}
        emptyMessage={q ? "No wallet matches that search." : "No wallets here."}
      />
      <LoadMore hasMore={wallets.hasMore} loading={wallets.loadingMore} onLoadMore={wallets.loadMore} />
      <p className="text-xs text-text-secondary">
        A wallet is created when a customer first opens their wallet page. Other credits are referral rewards and
        manual changes. Added + refunded + other credits − spent = available + on hold.
      </p>
      <TopUpLimitsCard />
    </section>
  );
}
