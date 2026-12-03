"use client";

import type { Schemas } from "@vsolve/api-client";

import { STATUS_LABELS, formatIstShort } from "../../model/unified-meta";

type Transition = Schemas["PartnerApplicationTransition"];

export interface AuditTrailTabProps {
  transitions: Transition[];
}

export function AuditTrailTab({ transitions }: AuditTrailTabProps) {
  if (transitions.length === 0) {
    return (
      <div className="rounded-card border border-line bg-canvas p-5 text-center text-xs text-text-secondary">
        No status changes recorded yet.
      </div>
    );
  }

  const ordered = transitions.slice().reverse();

  return (
    <div className="space-y-3">
      <h3 className="text-xs font-bold uppercase tracking-wider text-text-secondary">
        Status &amp; review history
      </h3>
      <ol className="m-0 list-none space-y-2.5 p-0">
        {ordered.map((entry) => (
          <li
            key={entry.id}
            className="space-y-1 rounded-card border border-line bg-canvas p-3 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-text">
                {STATUS_LABELS[entry.from_status] ?? entry.from_status} →{" "}
                {STATUS_LABELS[entry.to_status] ?? entry.to_status}
              </span>
              <time
                dateTime={entry.occurred_at}
                className="tabular-nums text-text-secondary"
              >
                {formatIstShort(entry.occurred_at)}
              </time>
            </div>
            {entry.reason ? (
              <p className="text-text-secondary">{entry.reason}</p>
            ) : null}
          </li>
        ))}
      </ol>
    </div>
  );
}
