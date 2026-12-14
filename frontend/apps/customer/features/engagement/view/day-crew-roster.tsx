import { Badge } from "@vsolve/ui";
import { ShieldCheck, UserRound, UsersRound } from "lucide-react";
import { useId } from "react";

import type { ShiftCrewMemberView } from "@/features/shift-day/adapters";

export function DayCrewRoster({ crew, expectedCount }: { crew: readonly ShiftCrewMemberView[]; expectedCount: number | null }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="min-w-0 overflow-hidden rounded-xl border border-line bg-surface">
      <header className={`flex items-start justify-between gap-3 p-4 sm:p-5 ${crew.length > 0 ? "border-b border-line" : "pb-2 sm:pb-2"}`}>
        <div className="min-w-0">
          <h2 id={headingId} className="flex items-center gap-2 text-sm font-semibold text-text"><UsersRound className="size-4 text-text-secondary" aria-hidden />Your crew</h2>
          {crew.length > 0 ? <p className="mt-1 hidden text-xs leading-5 text-text-secondary sm:block">Crew details for this day</p> : null}
        </div>
        {expectedCount !== null ? <span className="shrink-0"><Badge tone="neutral">{expectedCount} booked</Badge></span> : null}
      </header>
      {crew.length === 0 ? (
        <p className="px-4 pb-4 text-xs leading-5 text-text-secondary sm:px-5 sm:pb-5">The supervisor will name the crew before they arrive.</p>
      ) : (
        <ul className="m-0 list-none divide-y divide-line p-0">
          {crew.map((member) => (
            <li key={member.rowKey} className="flex items-start gap-3 p-4 sm:p-5">
              <span className="grid size-9 shrink-0 place-items-center rounded-full border border-line bg-surface-sunken text-text-secondary"><UserRound className="size-4" aria-hidden /></span>
              <div className="min-w-0 flex-1">
                <p className="break-words text-sm font-semibold leading-5 text-text">{member.displayName}</p>
                <p className="mt-1 text-xs text-text-secondary">{member.isSupervisor ? "Supervisor" : "Crew member"}</p>
                {member.phoneMasked !== null ? <p className="mt-1 break-words text-xs tabular-nums text-text-muted">{member.phoneMasked}</p> : null}
                {member.isVerified ? <p className="mt-2 inline-flex items-center gap-1 text-[11px] text-success-text"><ShieldCheck className="size-3.5 shrink-0" aria-hidden />Documents checked</p> : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
