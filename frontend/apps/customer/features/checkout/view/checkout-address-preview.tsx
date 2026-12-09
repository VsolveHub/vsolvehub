"use client";

import { useState } from "react";

/** Keeps the checkout address scannable while leaving the full saved address available on demand. */
export function CheckoutAddressPreview({
  label,
  line1,
  locality,
}: {
  label: string;
  line1: string;
  locality: string;
}) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2">
      <p className="text-sm text-text-secondary">
        <span className="font-medium text-text">{label}</span>
        {" · "}{expanded ? `${line1}, ${locality}` : locality}
      </p>
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((value) => !value)}
        className="text-sm font-semibold text-action-strong hover:underline"
      >
        {expanded ? "Show less" : "Show more"}
      </button>
    </div>
  );
}
