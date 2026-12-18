"use client";

import { Badge, Card, Skeleton, cn } from "@vsolve/ui";
import { AlertCircle, Clock, ShieldAlert, type LucideIcon } from "lucide-react";

import { exceptionCopy } from "@/features/m2-cases/model/money";
import { useReconciliationSummary } from "@/features/m2-cases/queries";

function Tile({
  label,
  value,
  hint,
  icon: Icon,
  tone,
}: {
  label: string;
  value: number;
  hint: string;
  icon: LucideIcon;
  tone: "calm" | "warning" | "danger";
}) {
  const active = value > 0;
  return (
    <div
      className={cn(
        "flex items-center justify-between gap-4 rounded-card border bg-surface p-4 shadow-card transition-colors sm:p-5",
        active && tone === "danger"
          ? "border-danger-line bg-danger-surface/35"
          : active && tone === "warning"
            ? "border-warning-line bg-warning-surface/35"
            : "border-line",
      )}
    >
      <div className="flex min-w-0 items-start gap-3">
        <span
          className={cn(
            "grid h-9 w-9 shrink-0 place-items-center rounded-lg",
            active && tone === "danger"
              ? "bg-danger-surface text-danger-text"
              : active && tone === "warning"
                ? "bg-warning-surface text-warning-text"
                : "bg-surface-sunken text-text-secondary",
          )}
        >
          <Icon aria-hidden className="h-4 w-4" />
        </span>
        <div className="min-w-0">
          <p className="text-xs font-semibold text-text-secondary">{label}</p>
          <p className="mt-1 text-xs leading-5 text-text-muted">{hint}</p>
        </div>
      </div>
      <p
        data-numeric
        className={cn(
          "shrink-0 text-[28px] font-bold leading-none tracking-tight tabular-nums sm:text-[30px]",
          active && tone === "danger"
            ? "text-danger-text"
            : active && tone === "warning"
              ? "text-warning-text"
              : "text-text",
        )}
      >
        {value}
      </p>
    </div>
  );
}

/** The refunds that still need a person, counted by the server, above the refund tools. */
export function RefundHealth({ onAlerts }: { onAlerts?: () => void }) {
  const summary = useReconciliationSummary();

  if (summary.isPending) {
    return (
      <section aria-label="Refunds that need attention" className="flex flex-col gap-3">
        <Skeleton className="h-5 w-48" />
        <div className="grid gap-3 sm:grid-cols-2">
          <Skeleton className="h-24 w-full rounded-card" />
          <Skeleton className="h-24 w-full rounded-card" />
        </div>
      </section>
    );
  }
  if (summary.isError || !summary.data) {
    return (
      <Card padding="md" className="flex items-center gap-2.5 border-warning-line bg-warning-surface/50 text-sm text-warning-text">
        <AlertCircle aria-hidden className="h-4 w-4 shrink-0" />
        <span>Could not count pending refunds. Don&apos;t treat that as zero.</span>
      </Card>
    );
  }

  const data = summary.data;
  const totalIssues = data.refunds_awaiting_provider + data.failed_refunds;

  return (
    <section aria-labelledby="refund-health-heading" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="refund-health-heading" className="text-[15px] font-semibold tracking-tight text-text">
          Refunds that need attention
        </h2>
        {totalIssues === 0 ? (
          <Badge tone="success" dot>
            All settled
          </Badge>
        ) : (
          <Badge tone={data.failed_refunds > 0 ? "danger" : "warning"} dot>
            {totalIssues} needing attention
          </Badge>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Tile
          label="Waiting on Razorpay"
          value={data.refunds_awaiting_provider}
          hint="Sent, not confirmed yet. The customer hasn't got the money."
          icon={Clock}
          tone="warning"
        />
        <Tile
          label="Refused by Razorpay"
          value={data.failed_refunds}
          hint="Nothing was returned. Check each one with Reconcile a refund below."
          icon={ShieldAlert}
          tone="danger"
        />
      </div>
      {data.open_by_kind.length > 0 ? (
        <ul className="flex list-none flex-wrap gap-2 p-0 text-xs">
          {data.open_by_kind.map((row) => (
            <li
              key={row.kind}
              className="rounded-full border border-line bg-surface px-3 py-1 text-text-secondary shadow-2xs"
            >
              <button onClick={onAlerts} className="underline">
              {exceptionCopy(row.kind).label}:{" "}
              <span className="font-semibold text-text tabular-nums" data-numeric>
                {row.count}
              </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
