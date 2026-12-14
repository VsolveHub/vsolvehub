import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export function BookingActionHeading({ icon: Icon, title, children, id, tone = "action" }: {
  icon: LucideIcon;
  title: string;
  children?: ReactNode;
  id?: string;
  tone?: "action" | "info" | "success";
}) {
  const tint = {
    info: "bg-[#edf3fd] text-[#123f81]",
    action: "bg-[#fff1de] text-[#954500]",
    success: "bg-success-surface text-success-text",
  };
  return (
    <div className="flex items-start gap-3">
      <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${tint[tone]}`}>
        <Icon className="size-5" aria-hidden />
      </span>
      <div className="min-w-0 self-center break-words">
        <h2 id={id} className="text-lg font-semibold leading-snug tracking-tight text-text sm:text-xl">{title}</h2>
        {children ? <p className="mt-1 text-sm leading-6 text-text-secondary">{children}</p> : null}
      </div>
    </div>
  );
}
