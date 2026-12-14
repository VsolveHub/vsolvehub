import type { AmendmentView } from "../adapters";
import { extraWorkLine } from "../model/extra-work-copy";

export function PendingExtraSummary({ amendment }: { amendment: AmendmentView | null }) {
  if (amendment === null || !amendment.isDecidable) return null;
  return (
    <div className="mt-3 rounded-lg border border-warning-line bg-warning-surface px-3 py-3">
      <div className="flex items-start justify-between gap-3 text-xs font-medium">
        <span className="text-text">{amendment.lines.length > 0 && amendment.lines.every((line) => extraWorkLine(line).isAddOn) ? "Additional work" : "Booking change"}</span>
        <span className="shrink-0 tabular-nums text-text">{amendment.direction === "refund" ? "−" : ""}{amendment.deltaLabel}</span>
      </div>
      <p className="mt-1 text-[11px] leading-5 text-warning-text">Pending approval · Not included in the booking total</p>
    </div>
  );
}
