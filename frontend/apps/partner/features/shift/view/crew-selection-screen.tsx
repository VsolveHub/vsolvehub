"use client";

import { ErrorState, Skeleton, useT } from "@vsolve/ui";
import { describeError, isNotAShiftDay } from "@vsolve/query";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { usePartnerEngagement } from "@/features/engagement/queries";
import { WORKFORCE_WORKSPACE } from "@/features/workspace/registry";
import { WorkspaceRoute } from "@/features/workspace/view/workspace-route";

import { useShiftDay, type CrewCopyDay } from "../queries";
import { CrewPanel } from "./crew-panel";
import { dayHeading } from "./shift-day-screen";

export function CrewSelectionScreen({ engagementId, stageId }: { readonly engagementId: string; readonly stageId: string }) {
  return (
    <WorkspaceRoute workspaceKey={WORKFORCE_WORKSPACE} actions={["crew.assign"]}>
      {(workspace) => (
        <CrewSelectionContent
          engagementId={engagementId}
          stageId={stageId}
          canAssign={workspace.grant.actions.includes("crew.assign")}
        />
      )}
    </WorkspaceRoute>
  );
}

function CrewSelectionContent({
  engagementId,
  stageId,
  canAssign,
}: {
  readonly engagementId: string;
  readonly stageId: string;
  readonly canAssign: boolean;
}) {
  const t = useT();
  const router = useRouter();
  const day = useShiftDay(engagementId, stageId);
  const booking = usePartnerEngagement(engagementId);
  const dayHref = `/work/jobs/${engagementId}/days/${stageId}`;

  const back = (
    <Link href={dayHref} className="inline-flex min-h-11 w-fit items-center gap-2 rounded-control text-sm font-semibold text-action focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring">
      <ArrowLeft size={16} aria-hidden />
      {t("common.back")}
    </Link>
  );

  if (day.isPending) {
    return (
      <div className="flex flex-col gap-4">
        {back}
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-80 w-full" />
      </div>
    );
  }

  if (day.isError) {
    const presentation = describeError(day.error, "read");
    const wrongKind = isNotAShiftDay(day.error);
    return (
      <div className="flex flex-col gap-4">
        {back}
        <ErrorState
          title={wrongKind ? t("work.shiftDay.notAShiftDay.title") : presentation.title}
          message={wrongKind ? t("work.shiftDay.notAShiftDay.message") : presentation.message}
          severity={wrongKind ? "warning" : presentation.severity}
          actionLabel={wrongKind ? undefined : t("common.tryAgain")}
          onAction={wrongKind ? undefined : () => void day.refetch()}
          reference={presentation.reference}
        />
      </div>
    );
  }

  const shift = day.data;
  const engagement = booking.data ?? null;
  const shiftStages = (engagement?.stages ?? []).filter((stage) => stage.shift_summary !== null);
  const remainingDays: CrewCopyDay[] = shiftStages
    .filter((stage) =>
      stage.position > shift.position &&
      stage.status !== "APPROVED" &&
      stage.status !== "RELEASED" &&
      stage.scheduled_on !== null,
    )
    .map((stage) => ({
      stageId: stage.id,
      label: stage.label.trim() === ""
        ? t("work.shiftDay.dayPosition", { position: stage.position })
        : stage.label,
    }));

  return (
    <div className="flex flex-col gap-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
      {back}
      <header className="rounded-2xl border border-line bg-surface p-4 shadow-xs">
        <h1 className="text-xl font-semibold text-text">{t("work.shiftDay.changeCrew")}</h1>
        <p className="mt-1 text-sm text-text-secondary">
          {shift.scheduled_on === null
            ? t("work.shiftDay.dayPosition", { position: shift.position })
            : dayHeading(shift.scheduled_on)}
        </p>
      </header>
      <div className="rounded-2xl border border-line bg-surface p-4 shadow-xs">
        <CrewPanel
          day={shift}
          scope={{ engagementId, stageId }}
          canAssign={canAssign}
          bookedFor={engagement?.crew_terms?.headcount ?? null}
          remainingDays={remainingDays}
          onSaved={() => router.replace(dayHref)}
        />
      </div>
    </div>
  );
}
