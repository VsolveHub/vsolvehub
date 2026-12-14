import { Check } from "lucide-react";
import type { EngagementView } from "../adapters";

export function BookingProgress({ status }: Pick<EngagementView, "status">) {
  if (status === "CANCELLED" || status === "DISPUTED") return null;
  const current = status === "PENDING_START" ? 0 : status === "ACTIVE" ? 1 : status === "COMPLETING" ? 2 : 3;
  return (
    <ol aria-label="Booking progress" className="mt-5 flex sm:my-6">
      {["Booked", "In progress", "Review", "Completed"].map((label, i) => {
        const done = i < current || current === 3 || (i === 0 && current === 0);
        return (
          <li key={label} aria-current={i === current ? "step" : undefined}
            className="relative flex flex-1 flex-col items-center gap-2 text-center text-[10px] font-semibold sm:flex-row sm:text-xs sm:last:flex-none">
            <span aria-hidden className={`z-10 grid size-7 shrink-0 place-items-center rounded-full text-xs ${done ? "bg-[#167553] text-white" : i === current ? "bg-[#ff800f] text-text ring-4 ring-[#ffebd8]" : "bg-surface-sunken text-text-secondary"}`}>
              {done ? <Check className="size-4" /> : i + 1}
            </span>
            <span className={i > current ? "text-text-secondary" : "text-text"}>{label}</span>
            {i < 3 ? <span aria-hidden className={`absolute top-3.5 left-1/2 h-0.5 w-full sm:static sm:mx-2 sm:w-auto sm:flex-1 ${i < current ? "bg-[#96c9af]" : "bg-line"}`} /> : null}
          </li>
        );
      })}
    </ol>
  );
}
