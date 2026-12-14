"use client";

import { Badge, Button, ErrorState, Skeleton, SkeletonRegion, useT } from "@vsolve/ui";
import { describeError, isNotAShiftDay, isShiftDayClosed, shiftDayPhase } from "@vsolve/query";
import { AlertTriangle, ArrowLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useContext, useState } from "react";

import { Pictogram } from "@/components/pictogram";
import { usePartnerEngagement } from "@/features/engagement/queries";
import { DayReviewContext } from "@/features/session/desktop-policy";
import { WORKFORCE_WORKSPACE } from "@/features/workspace/registry";
import { WorkspaceRoute } from "@/features/workspace/view/workspace-route";

import { useShiftDay, type CrewCopyDay, type ShiftCommandScope } from "../queries";
import { PHASE_LABEL, customerFirstName } from "../model/shift-copy";
import { CrewPanel } from "./crew-panel";
import { EveningClose, WHO_CAME_ID } from "./evening-close";
import { MorningPhase } from "./morning-phase";
import { ProblemSheet } from "./problem-sheet";
import { SettlementPhase } from "./settlement-phase";

/**
 * One shift-day, from the supervisor's side, in the order a day happens.
 *
 * Four phases, one on screen at a time: name the crew; the morning (where to
 * go, who is going, "We've reached"); the evening close (who came, extra hours,
 * today's amount, one send); and settlement (what the customer said, collect,
 * "Got paid"). A single "Problem" button opens the sheet for everything that
 * goes wrong.
 *
 * The shift-day is the primary read; the engagement is read beside it for the
 * address, the customer's name and phone, the booked headcount, the day count
 * and the requirement id the day-one no-show is keyed by. If that read fails
 * the day still renders with neutral wording.
 */

const TONE = {
  action: "action",
  info: "info",
  neutral: "neutral",
  warning: "warning",
  success: "success",
} as const;

/** Every action a control on this screen is drawn against. */
const SHIFT_DAY_ACTIONS = [
  "crew.assign",
  "attendance.confirm",
  "amendment.propose",
  "incident.report",
] as const;

export interface ShiftDayScreenProps {
  readonly engagementId: string;
  readonly stageId: string;
}

export function ShiftDayScreen({ engagementId, stageId }: ShiftDayScreenProps) {
  return (
    <WorkspaceRoute workspaceKey={WORKFORCE_WORKSPACE} actions={[...SHIFT_DAY_ACTIONS]}>
      {(workspace) => (
        <ShiftDayPanels
          engagementId={engagementId}
          stageId={stageId}
          actions={workspace.grant.actions}
        />
      )}
    </WorkspaceRoute>
  );
}

/** "Mon 2 Sep" */
export function dayHeading(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short" })
    .format(new Date(iso))
    .replace(",", "");
}

function ShiftDayPanels({
  engagementId,
  stageId,
  actions,
}: {
  readonly engagementId: string;
  readonly stageId: string;
  readonly actions: readonly string[];
}) {
  const t = useT();
  const reviewOnly = useContext(DayReviewContext);
  const day = useShiftDay(engagementId, stageId);
  const booking = usePartnerEngagement(engagementId);
  const [problemOpen, setProblemOpen] = useState(false);
  const [closing, setClosing] = useState(false);

  const back = (
    <Link
      href={`/work/jobs/${engagementId}`}
      className="inline-flex min-h-11 w-fit items-center gap-2 rounded-control text-sm font-semibold text-action focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
    >
      <ArrowLeft size={16} aria-hidden />
      {t("work.shiftDay.backToJob")}
    </Link>
  );

  if (day.isPending) {
    return (
      <div className="flex flex-col gap-4">
        {back}
        <SkeletonRegion loading label={t("work.shiftDay.loading")}>
          <div className="flex flex-col gap-3">
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-48 w-full" />
            <Skeleton className="h-32 w-full" />
          </div>
        </SkeletonRegion>
      </div>
    );
  }

  if (day.isError) {
    const presentation = describeError(day.error, "read");
    // A project milestone has no crew, no attendance and no daily settlement.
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
  const scope: ShiftCommandScope = { engagementId, stageId };
  const phase = shiftDayPhase(shift);
  const chip = PHASE_LABEL[phase];
  const allows = (action: (typeof SHIFT_DAY_ACTIONS)[number]) => actions.includes(action);
  const firstName = customerFirstName(engagement?.customer_contact?.name, t);

  const shiftStages = (engagement?.stages ?? []).filter((stage) => stage.shift_summary !== null);
  const totalDays = engagement?.crew_terms?.days ?? (shiftStages.length > 0 ? shiftStages.length : null);
  const remainingDays: CrewCopyDay[] = shiftStages
    .filter(
      (stage) =>
        stage.position > shift.position &&
        stage.status !== "APPROVED" &&
        stage.status !== "RELEASED" &&
        stage.scheduled_on !== null,
    )
    .map((stage) => ({
      stageId: stage.id,
      label:
        stage.label.trim() === ""
          ? t("work.shiftDay.dayPosition", { position: stage.position })
          : stage.label,
    }));

  const crewHref = `/work/jobs/${engagementId}/days/${stageId}/crew`;
  const canChangeCrew = !isShiftDayClosed(shift) && allows("crew.assign") && phase !== "settled";
  const crewPanel = (
    <CrewPanel
      day={shift}
      scope={scope}
      canAssign={allows("crew.assign")}
      bookedFor={engagement?.crew_terms?.headcount ?? null}
      remainingDays={remainingDays}
    />
  );

  const showCrew = phase === "needs_crew";
  const showEvening = !showCrew && (phase === "on_site" || closing);
  const isSettlementView = !showCrew && !showEvening && phase !== "crew_named";

  const header = (
    <header className="mt-3 rounded-2xl border border-line bg-surface p-4 shadow-xs">
      <div className="flex flex-wrap items-center gap-2.5">
        <h1 className="min-w-0 break-words text-xl font-semibold text-text">
          {shift.scheduled_on === null
            ? shift.day_label.trim() === ""
              ? t("work.shiftDay.dayPosition", { position: shift.position })
              : shift.day_label
            : dayHeading(shift.scheduled_on)}
          {" · "}
          {totalDays === null
            ? t("work.shiftDay.dayPosition", { position: shift.position })
            : t("work.shiftDay.dayOfTotal", { position: shift.position, total: totalDays })}
        </h1>
        <Badge tone={TONE[chip.tone]} dot>
          {reviewOnly && shift.stage_status === "CANCELLED" ? t("work.engagementJob.cancelled") : t(chip.labelKey)}
        </Badge>
      </div>
    </header>
  );

  if (reviewOnly) {
    const attendance = shift.attendance;
    return (
      <div className="flex min-w-0 flex-col pb-6">
        {back}
        {header}
        <p className="my-4 rounded-xl bg-surface-sunken p-4 text-sm text-text-secondary">
          {t("work.shiftDay.desktopReview")}
        </p>
        <section className="mb-4 rounded-xl border border-line bg-surface p-5">
          <h2 className="font-semibold text-text">{t("work.shiftDay.namedCount", { count: shift.crew.length })}</h2>
          {shift.crew.length > 0 ? (
            <p className="mt-2 break-words text-sm text-text-secondary">{shift.crew.map((member) => member.display_name).join(", ")}</p>
          ) : null}
          {attendance?.present_count != null ? (
            <p className="mt-3 text-sm text-text">{t("work.engagementJob.workersPresent", { present: attendance.present_count, expected: attendance.expected_count })}</p>
          ) : null}
        </section>
        {phase === "recorded" || phase === "answered" || phase === "settled" ? (
          <SettlementPhase day={shift} scope={scope} canConfirm={false} canPropose={false}
            customerFirstName={firstName} engagementId={engagementId} readOnly />
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex min-h-[calc(100dvh-1rem)] flex-col pb-[max(1rem,env(safe-area-inset-bottom))]">
      {back}
      {header}

      <div className="mt-4 flex flex-col gap-4">
        {showCrew ? (
          crewPanel
        ) : showEvening ? (
          <EveningClose
            day={shift}
            scope={scope}
            canConfirm={allows("attendance.confirm")}
            canPropose={allows("amendment.propose")}
            customerFirstName={firstName}
            onBusy={setClosing}
          />
        ) : phase === "crew_named" ? (
          <MorningPhase
            day={shift}
            scope={scope}
            canConfirm={allows("attendance.confirm")}
            engagement={engagement}
            crewHref={canChangeCrew ? crewHref : undefined}
          />
        ) : (
          <SettlementPhase
            day={shift}
            scope={scope}
            canConfirm={allows("attendance.confirm")}
            canPropose={allows("amendment.propose")}
            customerFirstName={firstName}
            engagementId={engagementId}
          />
        )}

        {!showCrew && phase !== "crew_named" && canChangeCrew ? (
          <Link href={crewHref} className="flex min-h-12 items-center justify-between rounded-2xl border border-line bg-surface px-4 text-sm font-semibold text-text shadow-xs transition-colors hover:bg-surface-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring">
            {t("work.shiftDay.changeCrew")}
            <ChevronRight size={18} className="text-text-muted" aria-hidden />
          </Link>
        ) : null}
      </div>

      <div className="mt-auto pt-4">
        <Button
          type="button"
          variant={isSettlementView ? "ghost" : "outline"}
          className={isSettlementView ? "min-h-11 text-xs text-text-secondary" : undefined}
          block
          onClick={() => setProblemOpen(true)}
          icon={isSettlementView ? <AlertTriangle className="size-4" aria-hidden /> : <Pictogram name="held" size="sm" className="text-warning-text" />}
        >
          {t(isSettlementView ? "work.settlement.reportProblem" : "work.shiftDay.problem")}
        </Button>
      </div>

      <ProblemSheet
        engagementId={engagementId}
        requirementId={engagement?.requirement ?? ""}
        stageId={stageId}
        open={problemOpen}
        onOpenChange={setProblemOpen}
        onFewerPeople={
          phase === "on_site"
            ? () => {
                requestAnimationFrame(() => document.getElementById(WHO_CAME_ID)?.scrollIntoView({ behavior: "smooth" }));
              }
            : undefined
        }
      />
    </div>
  );
}
