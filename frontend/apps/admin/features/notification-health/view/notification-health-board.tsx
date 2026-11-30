"use client";

import { Badge, ErrorState, Spinner } from "@vsolve/ui";
import { useState } from "react";

import { useNotificationHealth, type NotificationHealthRow } from "../queries";

const WINDOWS = [
  { hours: 24, label: "Last 24 hours" },
  { hours: 72, label: "Last 3 days" },
  { hours: 168, label: "Last 7 days" },
] as const;

/** Why a notice was held back, in words Operations can act on. */
const REASON_HELP: Record<string, string> = {
  whatsapp_not_opted_in: "Customer has not turned on WhatsApp updates",
  kill_switch_engaged: "A kill switch is on",
  USER_PREFERENCE_DISABLED: "The person muted this kind of notice",
};

function counts(entries: Record<string, number>): string {
  return Object.entries(entries)
    .map(([reason, count]) => `${REASON_HELP[reason] ?? reason} (${count})`)
    .join(" · ");
}

function Row({ row }: { row: NotificationHealthRow }) {
  return (
    <tr className={row.needs_attention ? "bg-warning-surface/60" : undefined}>
      <td className="px-3 py-2.5 align-top">
        <div className="font-semibold text-text">{row.template_code}</div>
        {row.needs_attention ? (
          <Badge tone="warning" className="mt-1">
            Needs a look
          </Badge>
        ) : null}
      </td>
      <td className="px-3 py-2.5 align-top text-text-secondary">{row.channel}</td>
      <td data-numeric className="px-3 py-2.5 text-right align-top">
        {row.total}
      </td>
      <td data-numeric className="px-3 py-2.5 text-right align-top text-success-text">
        {row.sent}
      </td>
      <td data-numeric className="px-3 py-2.5 text-right align-top text-warning-text">
        {row.suppressed}
      </td>
      <td data-numeric className="px-3 py-2.5 text-right align-top text-danger-text">
        {row.failed}
      </td>
      <td data-numeric className="px-3 py-2.5 text-right align-top">
        {row.pending}
      </td>
      <td className="max-w-md px-3 py-2.5 align-top text-xs text-text-secondary">
        {Object.keys(row.suppressed_reasons).length > 0 ? (
          <p>Held back: {counts(row.suppressed_reasons)}</p>
        ) : null}
        {Object.keys(row.delivery_problems).length > 0 ? (
          <p>Provider: {counts(row.delivery_problems)}</p>
        ) : null}
      </td>
    </tr>
  );
}

/**
 * One row per notice and channel, the rows worth a look first: at least 5 notices with a fifth or
 * more failed or held back. A held-back WhatsApp row whose reason is "not turned on" is the opt-in
 * gap; a failed row's provider code says whether a template or a credential is wrong.
 */
export function NotificationHealthBoard() {
  const [hours, setHours] = useState<number>(24);
  const health = useNotificationHealth(hours);

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-text">Notification health</h1>
          <p className="mt-1 text-sm text-text-secondary">
            Are customers and partners actually being told? In-app, push, WhatsApp and SMS, notice by
            notice.
          </p>
        </div>
        <div className="flex gap-2" role="group" aria-label="Time window">
          {WINDOWS.map((window) => (
            <button
              key={window.hours}
              type="button"
              aria-pressed={hours === window.hours}
              onClick={() => setHours(window.hours)}
              className={
                hours === window.hours
                  ? "rounded-control bg-navy-900 px-3 py-1.5 text-sm font-semibold text-white"
                  : "rounded-control border border-line px-3 py-1.5 text-sm font-semibold text-text-secondary"
              }
            >
              {window.label}
            </button>
          ))}
        </div>
      </div>

      {health.isPending ? (
        <div className="flex justify-center py-10">
          <Spinner />
        </div>
      ) : health.isError ? (
        <ErrorState
          title="We could not load notification health"
          message="Try again in a moment."
          actionLabel="Try again"
          onAction={() => void health.refetch()}
        />
      ) : health.data.rows.length === 0 ? (
        <p className="rounded-card border border-line bg-surface p-6 text-sm text-text-secondary">
          No notices were written in this window.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-card border border-line bg-surface">
          <table className="w-full text-sm">
            <thead className="bg-surface-sunken text-left text-xs uppercase tracking-wide text-text-muted">
              <tr>
                <th className="px-3 py-2">Notice</th>
                <th className="px-3 py-2">Channel</th>
                <th className="px-3 py-2 text-right">Written</th>
                <th className="px-3 py-2 text-right">Sent</th>
                <th className="px-3 py-2 text-right">Held back</th>
                <th className="px-3 py-2 text-right">Failed</th>
                <th className="px-3 py-2 text-right">Waiting</th>
                <th className="px-3 py-2">Why</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {health.data.rows.map((row) => (
                <Row key={`${row.template_code}:${row.channel}`} row={row} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
