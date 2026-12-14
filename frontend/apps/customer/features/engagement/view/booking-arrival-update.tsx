import { Check, Clock } from "lucide-react";

export function BookingArrivalUpdate({ arrivedAt, isToday }: { arrivedAt: string | null; isToday: boolean }) {
  return (
    <div data-arrival-update>
      <div className="flex items-center gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-success-surface text-success-text">
          <Check className="size-5" aria-hidden />
        </span>
        <div className="min-w-0">
          <h2 className="text-lg font-semibold tracking-tight text-text">Supervisor arrived</h2>
          {arrivedAt !== null ? <p className="mt-1 text-xs text-text-secondary">{arrivedAt}</p> : null}
        </div>
      </div>
      <p className="mt-4 flex items-start gap-2 border-t border-success-line pt-3 text-xs leading-5 text-text-secondary">
        <Clock className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        {isToday ? "Attendance update expected this evening" : "Awaiting the supervisor’s attendance update"}
      </p>
    </div>
  );
}
