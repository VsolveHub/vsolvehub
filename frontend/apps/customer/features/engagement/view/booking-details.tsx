"use client";

import { useMediaQuery } from "@vsolve/ui";
import type { ReactNode } from "react";

/** Reset the native disclosure only when crossing the layout breakpoint. */
export function BookingDetails({ children, className }: { children: ReactNode; className?: string }) {
  const wide = useMediaQuery("(min-width: 40rem)");
  return (
    <details key={wide ? "wide" : "compact"} open={wide} className={className}>
      {children}
    </details>
  );
}
