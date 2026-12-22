// Ported from frontend/apps/partner/features/engagement/view/stage-panel.tsx
import {
  autoApprovalDeadline,
  correctionRequested,
  describeError,
  isStageTransitionNotAllowed,
  reviewClock,
  stageDeadline,
  stageIsWaitingOnFunding,
  vendorStageCommands,
  workMayStart,
} from "@vsolve/query/native";
import { Badge, Button, Card, Disclosure, ErrorState, Text, formatMoney, useT, COLOR_TOKENS} from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { ArrowRight, Play } from "lucide-react-native";
import { Pressable, View } from "react-native";

import { useStartStage, type Engagement, type EngagementStage } from "@/features/engagement/queries";
import {
  describeStageStatus,
  isMaterialAdvance,
  stageTitle,
  type StageWording,
} from "@/features/engagement/model/engagement-copy";

import { ProjectCompletionControl } from "./project-completion-control";

/**
 * One milestone (or shift-day), with everything a vendor does to it. Same rules as the website.
 *
 * For a "project" there is no photo, note or "Submit for review" step: the project is closed with
 * "End project" and the customer's code. The website's evidence composer is workforce-only and has
 * not been ported to the app, so the "workforce" workspace shows no evidence controls here.
 */

export interface StagePanelProps {
  readonly engagement: Engagement;
  readonly stage: EngagementStage;
  readonly wording: StageWording;
  /** Where this stage's own day screen lives (crew day-hire only); `null` for a project. */
  readonly dayHref?: string | null;
  /** Keeps a stage route action-first and places supporting detail behind taps. */
  readonly compact?: boolean;
  readonly workspace: "workforce" | "project";
}

function shortDate(value: string): string {
  return new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric" }).format(new Date(value));
}

function timeAgo(value: string, t: ReturnType<typeof useT>): string {
  const date = new Date(value);
  const time = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit" }).format(date);
  if (date.toDateString() === new Date().toDateString()) return t("common.format.todayAt", { time });
  return `${shortDate(value)}, ${time}`;
}

export function StagePanel({ engagement, stage, wording, dayHref = null, compact = false, workspace }: StagePanelProps) {
  const t = useT();
  const router = useRouter();
  const status = describeStageStatus(stage, wording, t);
  const commands = vendorStageCommands(engagement, stage);
  const correction = correctionRequested(stage);
  const material = isMaterialAdvance(stage);
  const start = useStartStage(engagement.id);
  const deadline = stageDeadline(stage, engagement.server_now);

  return (
    <Card className="gap-3 p-4">
      <View className="gap-2">
        <Text className="text-base font-semibold text-text">{stageTitle(stage, wording, t)}</Text>
        <View className="flex-row flex-wrap items-center gap-2">
          {status ? (
            <Badge tone={status.tone} dot>
              {status.label}
            </Badge>
          ) : (
            <Badge tone="neutral">{t("work.stagePanel.status.unknown")}</Badge>
          )}
          {material ? <Badge tone="neutral">{t("work.stagePanel.materialsAdvanceBadge")}</Badge> : null}
        </View>
        <Text className="text-sm font-semibold text-text">{formatMoney(stage.amount_paise)}</Text>
      </View>

      <Text className="text-sm leading-6 text-text-secondary">
        {status?.sentence ?? t("work.stagePanel.unknownStatus", { parent: wording.parent })}
      </Text>

      {material && !compact ? (
        <Text className="text-sm leading-6 text-text-secondary">{t("work.engagementCopy.materialAdvanceNote")}</Text>
      ) : null}

      {deadline === null ? null : (
        <View
          className={`gap-2 rounded-card border p-3 ${
            deadline.state === "extra" ? "border-warning-line bg-warning-surface" : "border-line bg-canvas"
          }`}
        >
          <View className="flex-row flex-wrap items-center justify-between gap-2">
            <Text className="text-xs font-semibold uppercase text-text-muted">{t("work.stagePanel.deadline.label")}</Text>
            <Badge tone={deadline.state === "extra" ? "warning" : deadline.state === "complete" ? "success" : "info"}>
              {deadline.label}
            </Badge>
          </View>
          <Text className="text-sm font-semibold text-text">
            {deadline.startsOn ? t("work.stagePanel.deadline.startsOn", { date: shortDate(deadline.startsOn) }) : ""}
            {t("work.stagePanel.deadline.dueOn", { date: shortDate(deadline.dueOn) })}
            {deadline.durationDays ? t("work.stagePanel.deadline.duration", { count: deadline.durationDays }) : ""}
          </Text>
          {deadline.state === "extra" ? (
            <Text className="text-xs leading-5 text-warning-text">{t("work.stagePanel.deadline.noExtraCharge")}</Text>
          ) : null}
        </View>
      )}

      {correction === null ? null : (
        <Card className="gap-1 border-warning-line bg-warning-surface p-3">
          <Text className="text-sm font-semibold text-warning-text">{t("work.stagePanel.correction.heading")}</Text>
          <Text className="text-sm leading-6 text-warning-text">
            {correction.trim() === "" ? t("work.stagePanel.correction.noReason") : correction}
          </Text>
          {compact ? (
            <Disclosure summary={t("work.stagePanel.correction.disclosureSummary")}>
              {t("work.stagePanel.correction.disclosureBody")}
            </Disclosure>
          ) : (
            <Text className="mt-1 text-xs leading-5 text-warning-text">
              {t("work.stagePanel.correction.fullBody", { one: wording.one })}
            </Text>
          )}
        </Card>
      )}

      {compact ? (
        <Disclosure
          summary={t("work.stagePanel.disclosure.stageDetails")}
          hint={
            stage.evidence.length > 0
              ? t("work.stagePanel.disclosure.evidenceHint", { count: stage.evidence.length })
              : undefined
          }
        >
          <View className="gap-2">
            {material ? (
              <Text className="text-sm text-text-secondary">{t("work.engagementCopy.materialAdvanceNote")}</Text>
            ) : null}
            <ReviewClockLine stage={stage} wording={wording} />
          </View>
        </Disclosure>
      ) : (
        <ReviewClockLine stage={stage} wording={wording} />
      )}

      <StartControl
        engagement={engagement}
        stage={stage}
        wording={wording}
        canStart={commands.includes("start")}
        isPending={start.isPending}
        error={start.isError ? start.error : null}
        onStart={() => start.mutate({ stageId: stage.id })}
      />

      {workspace === "project" ? <ProjectCompletionControl engagement={engagement} /> : null}

      {dayHref === null ? null : (
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={t("work.stagePanel.dayLink")}
          onPress={() => router.push(dayHref as never)}
          className="min-h-11 flex-row items-center gap-2 self-start py-1"
        >
          <Text className="text-sm font-semibold text-action">{t("work.stagePanel.dayLink")}</Text>
          <ArrowRight size={16} color={COLOR_TOKENS.action} />
        </Pressable>
      )}
    </Card>
  );
}

/** The customer's review window, or the fact that there is not one. */
function ReviewClockLine({ stage, wording }: { readonly stage: EngagementStage; readonly wording: StageWording }) {
  const t = useT();
  switch (reviewClock(stage)) {
    case "auto_approves": {
      const deadline = autoApprovalDeadline(stage);
      return deadline === null ? null : (
        <Text className="text-xs leading-5 text-text-muted">
          {t("work.stagePanel.reviewClock.autoApproves", { date: shortDate(deadline), one: wording.one })}
        </Text>
      );
    }
    case "no_deadline":
      return (
        <Text className="text-xs leading-5 text-text-muted">
          {t("work.stagePanel.reviewClock.noDeadline", { one: wording.one })}
        </Text>
      );
    case "stopped":
      return <Text className="text-xs leading-5 text-text-muted">{t("work.stagePanel.reviewClock.stopped")}</Text>;
    default:
      return stage.evidence_submitted_at === null ? null : (
        <Text className="text-xs leading-5 text-text-muted">
          {t("work.stagePanel.reviewClock.lastSent", { time: timeAgo(stage.evidence_submitted_at, t) })}
        </Text>
      );
  }
}

/** Start, or the reason there is no start button. */
function StartControl({
  engagement,
  stage,
  wording,
  canStart,
  isPending,
  error,
  onStart,
}: {
  readonly engagement: Engagement;
  readonly stage: EngagementStage;
  readonly wording: StageWording;
  readonly canStart: boolean;
  readonly isPending: boolean;
  readonly error: unknown;
  readonly onStart: () => void;
}) {
  const t = useT();
  const startable = stage.status === "PENDING" || stage.status === "CORRECTION_REQUESTED";
  if (!startable) return null;

  if (stageIsWaitingOnFunding(engagement, stage)) {
    return (
      <Text className="text-sm leading-6 text-text-secondary">
        {stage.funding_state === "PENDING"
          ? t("work.stagePanel.start.paymentWithBank", { one: wording.one })
          : t("work.stagePanel.start.notPaidYet", { one: wording.one })}
      </Text>
    );
  }

  if (!workMayStart(engagement)) {
    return (
      <Text className="text-sm leading-6 text-text-secondary">
        {t("work.stagePanel.start.notCleared", { parent: wording.parent })}
      </Text>
    );
  }

  return (
    <View className="gap-2">
      <Button
        size="xl"
        onPress={onStart}
        loading={isPending}
        loadingLabel={t("work.stagePanel.start.loading")}
        disabled={!canStart}
        icon={<Play size={16} color={COLOR_TOKENS.white} />}
      >
        {stage.status === "CORRECTION_REQUESTED"
          ? t("work.stagePanel.start.resume")
          : t("work.stagePanel.start.start", { one: wording.one })}
      </Button>
      {error ? <StartFailure error={error} wording={wording} /> : null}
    </View>
  );
}

function StartFailure({ error, wording }: { readonly error: unknown; readonly wording: StageWording }) {
  const t = useT();
  const presentation = describeError(error, "mutation");

  if (isStageTransitionNotAllowed(error)) {
    return (
      <ErrorState
        title={t("work.stagePanel.start.movedTitle", { one: wording.one })}
        message={t("work.stagePanel.start.movedMessage")}
        severity="warning"
        reference={presentation.reference}
      />
    );
  }

  return (
    <ErrorState
      title={presentation.title}
      message={presentation.message}
      severity={presentation.severity}
      reference={presentation.reference}
    />
  );
}
