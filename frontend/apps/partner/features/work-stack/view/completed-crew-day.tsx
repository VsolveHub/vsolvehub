import { formatMoney, useT } from "@vsolve/ui";
import { ArrowRight, CalendarDays } from "lucide-react";
import Link from "next/link";
import type { EngagementStage } from "@/features/engagement/queries";
import { dayChipDate, describeShiftDay } from "../model/day-chip";

export function CompletedCrewDay({ stage, engagementId }: {
  stage: Pick<EngagementStage, "id" | "position" | "scheduled_on" | "status" | "shift_summary">;
  engagementId: string;
}) {
  const t = useT();
  const summary = stage.shift_summary;
  if (summary === null) return null;
  const cancelled = stage.status === "CANCELLED";
  const paid = summary.settlement_status === "SETTLED";
  const status = cancelled ? t("work.engagementJob.cancelled") : paid ? t("work.engagementJob.paid") : summary.settlement_status === "SUPERVISOR_CLAIMED" ? t("work.dayChip.waitingPaymentConfirm") : summary.settlement_status === "CUSTOMER_CLAIMED" ? t("work.dayChip.customerSaysPaid") : summary.attendance_status === "CUSTOMER_CONFIRMED" ? t("work.settlement.paymentPending") : describeShiftDay(summary, t).label;
  return (
    <Link href={`/work/jobs/${engagementId}/days/${stage.id}`} className="group block min-w-0 overflow-hidden rounded-xl border border-line bg-surface transition-colors hover:border-line-strong focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring">
      <div className="flex items-start gap-3 p-4">
        <span className="grid size-10 shrink-0 place-items-center rounded-lg border border-line bg-surface-sunken text-text-secondary"><CalendarDays className="size-5" aria-hidden /></span>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-medium text-text-secondary">{t("work.engagementJob.dayPosition", { position: stage.position })}</p>
          {stage.scheduled_on !== null ? <p className="mt-1 whitespace-nowrap text-sm font-semibold text-text">{dayChipDate(stage.scheduled_on)}</p> : null}
          {summary.present_count !== null ? <p className="mt-1 text-xs text-text-secondary">{t("work.engagementJob.workersPresent", { present: summary.present_count, expected: summary.expected_count })}</p> : null}
        </div>
        {summary.settlement_amount_paise !== null ? <div className="shrink-0 text-right"><p className="text-[10px] text-text-muted">{t("work.settlement.paymentAmount")}</p><p className="mt-1 text-base font-semibold tabular-nums text-text">{formatMoney(summary.settlement_amount_paise)}</p></div> : null}
      </div>
      <p className={`mx-4 mb-3 text-xs leading-5 ${cancelled ? "text-text-muted" : paid ? "text-success-text" : "text-text-secondary"}`}>{status}</p>
      <span className="flex min-h-11 items-center justify-between gap-3 border-t border-line px-4 text-xs font-semibold text-text-link">{t("work.engagementJob.viewDayDetails")}<ArrowRight className="size-4 shrink-0 transition-transform group-hover:translate-x-0.5 motion-reduce:transform-none" aria-hidden /></span>
    </Link>
  );
}
