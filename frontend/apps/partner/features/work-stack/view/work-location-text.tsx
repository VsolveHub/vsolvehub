"use client";

import { useT } from "@vsolve/ui";
import { useId, useState } from "react";

export function WorkLocationText({ address }: { readonly address: string }) {
  const t = useT();
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  return (
    <button
      type="button"
      aria-expanded={expanded}
      aria-controls={id}
      onClick={() => setExpanded((value) => !value)}
      className="mt-1 block w-full rounded text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
    >
      <span id={id} className={`break-words text-sm font-semibold leading-5 text-text ${expanded ? "block" : "line-clamp-2"}`}>{address}</span>
      <span className="flex min-h-8 items-center text-[11px] font-medium text-text-link">{t(expanded ? "work.engagementJob.hideAddress" : "work.engagementJob.showAddress")}</span>
    </button>
  );
}
