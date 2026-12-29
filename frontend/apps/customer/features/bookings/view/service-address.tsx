import type { Schemas } from "@vsolve/api-client";
import { MapPin } from "lucide-react";

export type BookingServiceAddress = Schemas["CustomerServiceAddress"];

/** Where this booking is for. Shown in every state, so a finished or cancelled one keeps its place. */
export function ServiceAddress({ address }: { address: BookingServiceAddress | undefined }) {
  // A page loaded before the server is updated answers without it.
  if (address === undefined) return null;
  const line = [address.line1, address.line2, address.locality, address.city, address.postal_code]
    .filter(Boolean)
    .join(", ");
  return (
    <div className="mt-3 border-t border-line/70 pt-3">
      <p className="text-xs font-semibold uppercase tracking-wider text-text-muted">Service address</p>
      <div className="mt-2 flex items-start gap-2 text-sm">
        <MapPin className="mt-0.5 size-4 shrink-0 text-text-muted" aria-hidden />
        <div className="min-w-0 break-words">
          {address.label ? <p className="font-semibold text-text">{address.label}</p> : null}
          <p className="text-text-secondary">{line}</p>
          {address.landmark ? <p className="text-text-muted">Near {address.landmark}</p> : null}
        </div>
      </div>
    </div>
  );
}
