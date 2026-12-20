import { describeError, hasWorkspaceAction, isNotAShiftDay, isShiftDayClosed, shiftDayPhase } from "@vsolve/query/native";
import { Badge, Button, ErrorState, Skeleton, Text, useT } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { usePartnerEngagement } from "@/features/engagement/queries";
import { usePartnerWorkspaceGrants } from "@/features/workspace/queries";
import { WORKFORCE_WORKSPACE } from "@/features/workspace/registry";
import { ProblemSheet } from "@/features/work-stack/view/problem-sheet";
import { Pictogram } from "@/features/work-stack/view/pictogram";

import { PHASE_LABEL, customerFirstName } from "../model/shift-copy";
import { useShiftDay, type CrewCopyDay, type ShiftCommandScope } from "../queries";
import { CrewPanel } from "./crew-panel";
import { EveningClose } from "./evening-close";
import { MorningPhase } from "./morning-phase";
import { SettlementPhase } from "./settlement-phase";

/**
 * One shift-day, from the supervisor's side, in the order a day happens — the app twin of the
 * website's `ShiftDayScreen`.
 *
 * Four phases, one on screen at a time: name the crew; the morning (where to go, who is going,
 * "We've reached"); the evening close (who came, extra hours, today's amount, one send); and
 * settlement (what the customer said, collect, "Got paid"). A single "Problem" button opens the
 * sheet for everything that goes wrong.
 *
 * The shift-day is the primary read; the engagement is read beside it for the address, the
 * customer's name and phone, the booked headcount and the day count. If that read fails the day
 * still renders with neutral wording.
 */

const TONE = { action: "action", info: "info", neutral: "neutral", warning: "warning", success: "success" } as const;

/** Every action a control on this screen is drawn against. */
type ShiftDayAction = "crew.assign" | "attendance.confirm" | "amendment.propose" | "incident.report";

/** "Mon 2 Sep" */
export function dayHeading(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short" })
    .format(new Date(iso))
    .replace(",", "");
}

export function ShiftDayScreen({ engagementId, stageId, crewOnly = false }: {
  readonly engagementId: string;
  readonly stageId: string;
  readonly crewOnly?: boolean;
}) {
  const t = useT();
  const router = useRouter();
  const day = useShiftDay(engagementId, stageId);
  const booking = usePartnerEngagement(engagementId);
  const grants = usePartnerWorkspaceGrants();
  const dayHref = `/work/jobs/${engagementId}/days/${stageId}` as const;
  const [problemOpen, setProblemOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [forceCrew, setForceCrew] = useState(false);

  const back = (
    <Pressable accessibilityRole="link" onPress={() => crewOnly ? router.replace(dayHref) : router.back()} className="min-h-11 flex-row items-center gap-2 self-start">
      <Pictogram name="back" size="sm" className="text-action" />
      <Text className="text-sm font-semibold text-action">{crewOnly ? t("common.back") : t("work.shiftDay.backToJob")}</Text>
    </Pressable>
  );

  if (day.isPending || grants.isPending) {
    return (
      <ScrollView className="flex-1 bg-canvas" contentContainerClassName="gap-4 px-4 py-6">
        {back}
        <Skeleton className="h-20 w-full" />
        <Skeleton className="h-48 w-full" />
        <Skeleton className="h-32 w-full" />
      </ScrollView>
    );
  }

  if (day.isError) {
    const presentation = describeError(day.error, "read");
    // A project milestone has no crew, no attendance and no daily settlement.
    const wrongKind = isNotAShiftDay(day.error);
    return (
      <ScrollView className="flex-1 bg-canvas" contentContainerClassName="gap-4 px-4 py-6">
        {back}
        <ErrorState
          title={wrongKind ? t("work.shiftDay.notAShiftDay.title") : presentation.title}
          message={wrongKind ? t("work.shiftDay.notAShiftDay.message") : presentation.message}
          severity={wrongKind ? "warning" : presentation.severity}
          actionLabel={wrongKind ? undefined : t("common.tryAgain")}
          onAction={wrongKind ? undefined : () => void day.refetch()}
          reference={presentation.reference}
        />
      </ScrollView>
    );
  }

  const shift = day.data;
  const engagement = booking.data ?? null;
  const scope: ShiftCommandScope = { engagementId, stageId };
  const phase = shiftDayPhase(shift);
  const chip = PHASE_LABEL[phase];
  const allows = (action: ShiftDayAction) =>
    hasWorkspaceAction(grants.grants ?? [], WORKFORCE_WORKSPACE, action);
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
      label: stage.label.trim() === "" ? t("work.shiftDay.dayPosition", { position: stage.position }) : stage.label,
    }));

  const crewPanel = (
    <CrewPanel
      day={shift}
      scope={scope}
      canAssign={allows("crew.assign")}
      bookedFor={engagement?.crew_terms?.headcount ?? null}
      remainingDays={remainingDays}
      onSaved={() => crewOnly ? router.replace(dayHref) : setForceCrew(false)}
    />
  );

  if (crewOnly) {
    return (
      <ScrollView className="flex-1 bg-canvas" contentContainerClassName="gap-4 px-4 py-6" keyboardShouldPersistTaps="handled">
        {back}
        {!allows("crew.assign") ? (
          <ErrorState
            title={t(grants.isError ? "workspaces.recovery.unverified.headline" : "workspaces.recovery.reduced.headline")}
            message={t(grants.isError ? "workspaces.recovery.unverified.detail" : "workspaces.recovery.reduced.detail")}
            actionLabel={grants.isError ? t("common.tryAgain") : undefined}
            onAction={grants.isError ? grants.refetch : undefined}
          />
        ) : (
          <>
            <View className="rounded-2xl border border-line bg-surface p-4 shadow-xs">
              <Text accessibilityRole="header" className="text-xl font-semibold text-text">{t("work.shiftDay.changeCrew")}</Text>
              <Text className="mt-1 text-sm text-text-secondary">
                {shift.scheduled_on === null ? t("work.shiftDay.dayPosition", { position: shift.position }) : dayHeading(shift.scheduled_on)}
              </Text>
            </View>
            <View className="rounded-2xl border border-line bg-surface p-4 shadow-xs">{crewPanel}</View>
          </>
        )}
      </ScrollView>
    );
  }

  const showCrew = phase === "needs_crew" || forceCrew;
  const showEvening = !showCrew && (phase === "on_site" || closing);
  const heading =
    shift.scheduled_on === null
      ? shift.day_label.trim() === ""
        ? t("work.shiftDay.dayPosition", { position: shift.position })
        : shift.day_label
      : dayHeading(shift.scheduled_on);

  return (
    <>
      <ScrollView className="flex-1 bg-canvas" contentContainerClassName="gap-5 px-4 py-6" keyboardShouldPersistTaps="handled">
        {back}

        <View className="gap-1">
          <View className="flex-row flex-wrap items-center gap-2">
            <Text className="text-xl font-semibold text-text">
              {heading}
              {" · "}
              {totalDays === null
                ? t("work.shiftDay.dayPosition", { position: shift.position })
                : t("work.shiftDay.dayOfTotal", { position: shift.position, total: totalDays })}
            </Text>
            <Badge tone={TONE[chip.tone]} dot>
              {t(chip.labelKey)}
            </Badge>
          </View>
        </View>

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
          <MorningPhase day={shift} scope={scope} canConfirm={allows("attendance.confirm")} engagement={engagement} />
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

        {!showCrew && !isShiftDayClosed(shift) && allows("crew.assign") && phase !== "settled" ? (
          <Pressable
            accessibilityRole="link"
            onPress={() => router.push(`${dayHref}/crew`)}
            className="min-h-12 flex-row items-center justify-between gap-2 rounded-2xl border border-line bg-surface px-4 shadow-xs"
          >
            <Text className="text-sm font-semibold text-text">{t("work.shiftDay.changeCrew")}</Text>
            <Text className="text-xs font-medium text-text-muted">{t("work.shiftDay.namedCount", { count: shift.crew.length })}</Text>
          </Pressable>
        ) : null}

        <Button variant="outline" onPress={() => setProblemOpen(true)}>
          {t("work.shiftDay.problem")}
        </Button>
      </ScrollView>

      <ProblemSheet
        engagementId={engagementId}
        requirementId={engagement?.requirement ?? ""}
        stageId={stageId}
        open={problemOpen}
        onOpenChange={setProblemOpen}
        onFewerPeople={phase === "on_site" ? () => setForceCrew(false) : undefined}
      />
    </>
  );
}
