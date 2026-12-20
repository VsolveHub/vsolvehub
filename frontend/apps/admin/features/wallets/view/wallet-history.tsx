"use client";

import { Badge, DataTable, LoadMore, type Column } from "@vsolve/ui";
import Link from "next/link";

import { rupees } from "@/features/loyalty/queries";

import { ENTRY_LABEL, entryStatus, useWalletHistory, type WalletEntry } from "../queries";

const WHEN = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });

function signed(paise: number): string {
  return paise < 0 ? `−${rupees(-paise)}` : `+${rupees(paise)}`;
}

const COLUMNS: Column<WalletEntry>[] = [
  {
    id: "entry",
    header: "Transaction",
    cell: (entry) => (
      <div className="min-w-36">
        <p className="font-semibold text-navy-900">{ENTRY_LABEL[entry.kind]}</p>
        <p className="whitespace-nowrap text-xs text-text-secondary">{WHEN.format(new Date(entry.created_at))}</p>
      </div>
    ),
  },
  {
    id: "amount",
    header: "Amount",
    numeric: true,
    // Money that has not arrived (pending or failed) is shown without a plus, so it never reads as credited.
    cell: (entry) =>
      entry.kind === "TOP_UP" && entry.status !== "CAPTURED" ? rupees(entry.amount_paise) : signed(entry.amount_paise),
  },
  {
    id: "status",
    header: "Status",
    cell: (entry) => {
      const status = entryStatus(entry);
      return (
        <div className="min-w-28">
          {status ? <Badge tone={status.tone}>{status.label}</Badge> : null}
          {entry.failure_reason ? <p className="mt-1 text-xs text-text-secondary">{entry.failure_reason}</p> : null}
        </div>
      );
    },
  },
  {
    id: "details",
    header: "Details",
    cell: (entry) => (
      <div className="min-w-56 space-y-0.5 text-xs text-text-secondary">
        {entry.adjusted_by ? <p className="font-semibold text-text">By {entry.adjusted_by}</p> : null}
        {entry.notes ? <p>{entry.notes}</p> : null}
        {entry.booking_id ? (
          <p>
            <Link
              href={`/operations/visits?id=${entry.booking_id}`}
              className="font-semibold text-text-link hover:underline"
            >
              Open booking
            </Link>
          </p>
        ) : null}
        {entry.payment_reference ? <p className="break-all">Payment {entry.payment_reference}</p> : null}
        <p className="break-all">ID {entry.id}</p>
      </div>
    ),
  },
];

/** Every wallet entry of one customer, newest first. */
export function WalletHistory({ customerId }: { customerId: string }) {
  const history = useWalletHistory(customerId);
  return (
    <div className="flex flex-col gap-3">
      <DataTable
        caption="Wallet history"
        data={history.items}
        columns={COLUMNS}
        keyExtractor={(entry) => entry.id}
        isLoading={history.isLoading}
        isError={Boolean(history.error)}
        onRetry={() => void history.refetch()}
        emptyMessage="No wallet activity yet."
      />
      <LoadMore hasMore={history.hasMore} loading={history.loadingMore} onLoadMore={history.loadMore} />
    </div>
  );
}
