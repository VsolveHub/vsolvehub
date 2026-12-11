import { PartnerShell } from "@/features/session/partner-shell";
import { ScheduleHeader, ScheduleStep } from "@/features/application/view/schedule-step";
export const dynamic = "force-dynamic";
export default function HoursPage() {
  return <PartnerShell requirePartnerRole><main className="mx-auto max-w-3xl p-4"><ScheduleHeader /><ScheduleStep profileMode /></main></PartnerShell>;
}
