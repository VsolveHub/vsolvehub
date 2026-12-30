// Ported from frontend/apps/customer/features/engagement/view/stage-review-screen.tsx
import {
  canRespondToAttendance,
  describeError,
  isStageDisputed,
  isStageTransitionNotAllowed,
  useServerCountdown,
  type EngagementCommercialMode,
  type StageDisputeReason,
} from "@vsolve/query/native";
import { COLOR_TOKENS,
  Badge,
  Button,
  ConfirmAction,
  EmptyState,
  ErrorState,
  Field,
  Select,
  Skeleton,
  Text,
  Textarea,
  buttonStyles } from "@vsolve/mobile-ui";
import { Link, useRouter } from "expo-router";
import { ChevronLeft } from "lucide-react-native";
import { useState, type ReactNode } from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";

import { AccessRefusal } from "@/features/access/view/access-refusal";
import { formatBytes } from "@/features/requirement/model/upload";
import { toShiftDayView, type ShiftCrewMemberView, type ShiftDayView } from "@/features/shift-day/adapters";
import { useShiftDay } from "@/features/shift-day/queries";
import { NotRightSheet } from "@/features/shift-day/view/not-right-sheet";
import {
  toAmendmentsView,
  toEngagementView,
  toStandaloneStageView,
  type EvidenceView,
  type StageView,
} from "../adapters";
import {
  DISPUTE_REASONS,
  approvalMoneyEffect,
  canSubmitCorrection,
  canSubmitDispute,
} from "../model/stage-review";
import {
  useApproveStage,
  useDisputeStage,
  useEngagement,
  useEngagementAmendments,
  useRequestCorrection,
  useStage,
} from "../queries";
import { engagementHref } from "@/lib/routes";
import { TodayCard } from "./today-card";
import {
  StageKindBadge,
  StageStatusBadge,
  nounsFor,
  stageKindCopy,
  stageRowNoun,
  type ModeNouns,
} from "./engagement-status";

export function StageReview({ engagementId, stageId }: { engagementId: string; stageId: string }) {
  const router = useRouter();
  const engagementQuery = useEngagement(engagementId);
  const stageQuery = useStage(engagementId, stageId);

  const engagement =
    engagementQuery.data === undefined ? null : toEngagementView(engagementQuery.data);
  const stage = stageQuery.data === undefined ? null : toStandaloneStageView(stageQuery.data);
  const nouns = nounsFor(engagement?.mode ?? "unknown");

  const isShiftDay = engagement?.mode === "lead_only";
  const shiftDayQuery = useShiftDay(engagementId, stageId, isShiftDay);
  const attendanceDecisionOpen =
    shiftDayQuery.data !== undefined && canRespondToAttendance(shiftDayQuery.data);

  const amendmentsQuery = useEngagementAmendments(isShiftDay ? engagementId : null);
  const amendments = amendmentsQuery.data === undefined ? null : toAmendmentsView(amendmentsQuery.data);
  const [notRightOpen, setNotRightOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([
      stageQuery.refetch(),
      engagementQuery.refetch(),
      ...(isShiftDay ? [shiftDayQuery.refetch(), amendmentsQuery.refetch()] : []),
    ]);
    setRefreshing(false);
  };

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.push(engagementHref(engagementId) as never);
    }
  };

  const backHref = engagementHref(engagementId);

  if (stageQuery.isPending) {
    return (
      <View className="px-4 pb-16 pt-6">
        <View accessibilityLiveRegion="polite">
          <Text className="sr-only">Loading the work to check</Text>
          <Skeleton className="h-64 w-full" />
        </View>
      </View>
    );
  }

  if (stage === null) {
    const presentation = describeError(stageQuery.error, "read");
    return (
      <View className="gap-4 px-4 py-6">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={handleBack}
          className="size-9 items-center justify-center rounded-full border border-line bg-surface shadow-2xs active:bg-surface-hover"
        >
          <ChevronLeft size={18} color={COLOR_TOKENS.text} />
        </Pressable>
        <ErrorState
          title={presentation.title}
          message={presentation.message}
          severity={presentation.severity}
          actionLabel="Try again"
          onAction={() => void stageQuery.refetch()}
          reference={presentation.reference}
        />
        <BackLink href={backHref} nouns={nouns} />
      </View>
    );
  }

  // Day detail: on a workforce booking the stage is the shift-day
  if (isShiftDay && engagement !== null) {
    const pendingAmendment =
      amendments?.live !== null && amendments?.live !== undefined && amendments.live.stageId === stageId
        ? amendments.live
        : null;
    const shift = shiftDayQuery.data === undefined ? null : toShiftDayView(shiftDayQuery.data);

    return (
      <ScrollView
        className="flex-1 bg-canvas"
        contentContainerClassName="px-4 pb-16 pt-6"
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[COLOR_TOKENS.action]} tintColor={COLOR_TOKENS.action} />
        }
      >
        <View className="mb-4 flex-row items-center gap-2.5">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back"
            onPress={handleBack}
            className="size-9 items-center justify-center rounded-full border border-line bg-surface shadow-2xs active:bg-surface-hover"
          >
            <ChevronLeft size={18} color={COLOR_TOKENS.text} />
          </Pressable>
          <View className="flex-1">
            <View className="flex-row flex-wrap items-start justify-between gap-2">
              <Text className="text-xl font-semibold text-text">{stage.label}</Text>
              <StageStatusBadge status={stage.status} />
            </View>
            {stage.scheduledOn !== null ? (
              <Text className="mt-1 text-sm text-text-secondary">{stage.scheduledOn}</Text>
            ) : null}
          </View>
        </View>

        <View className="mt-4">
          <TodayCard
            engagementId={engagementId}
            requirementId={engagement.requirementId}
            day={stage}
            pendingAmendment={pendingAmendment}
            onDone={onRefresh}
            onNotRight={() => setNotRightOpen(true)}
          />
        </View>

        {shift !== null ? <WhoCameList shift={shift} /> : null}

        {shift !== null ? (
          <NotRightSheet
            open={notRightOpen}
            onOpenChange={setNotRightOpen}
            engagementId={engagementId}
            day={shift}
            amendmentHref={backHref}
            onDone={onRefresh}
          />
        ) : null}
        <BackLink href={backHref} nouns={nouns} />
      </ScrollView>
    );
  }

  return (
    <ScrollView
      className="flex-1 bg-canvas"
      contentContainerClassName="px-4 pb-16 pt-6"
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[COLOR_TOKENS.action]} tintColor={COLOR_TOKENS.action} />
      }
    >
      <View className="mb-4 flex-row items-center gap-2.5">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={handleBack}
          className="size-9 items-center justify-center rounded-full border border-line bg-surface shadow-2xs active:bg-surface-hover"
        >
          <ChevronLeft size={18} color={COLOR_TOKENS.text} />
        </Pressable>
        <View className="flex-1">
          <View className="flex-row flex-wrap items-start justify-between gap-2">
            <Text className="text-xl font-semibold text-text">{stage.label}</Text>
            <View className="flex-row flex-wrap items-center gap-2">
              <StageKindBadge kind={stage.kind} nouns={nouns} />
              <StageStatusBadge status={stage.status} />
            </View>
          </View>
          {stage.scheduledOn !== null ? (
            <Text className="mt-1 text-sm text-text-secondary">{stage.scheduledOn}</Text>
          ) : null}
        </View>
      </View>

      <ReviewClockPanel stage={stage} nouns={nouns} onRefresh={() => void stageQuery.refetch()} />

      <MoneyPanel stage={stage} mode={engagement?.mode ?? "unknown"} nouns={nouns} />

      {engagement === null ? (
        <View className="mt-4">
          <ErrorState
            title="We cannot tell you what approving does yet"
            message="We could not read the agreement this work belongs to, so we will not describe what happens to your money. Try again before you decide anything."
            severity="warning"
            actionLabel="Try again"
            onAction={() => void engagementQuery.refetch()}
            inline
          />
        </View>
      ) : null}

      <View className="mt-6">
        <Text className="text-lg font-semibold text-text">
          {stageKindCopy(stage.kind, nouns).evidenceHeading}
        </Text>
        <StageEvidenceList evidence={stage.evidence} stageNoun={nouns.stage} />
      </View>

      {stage.correctionNote !== null ? (
        <View className="mt-6 rounded-card border border-warning-line bg-warning-surface p-4">
          <Text className="font-semibold text-text">What you asked for</Text>
          <Text className="mt-1 text-sm leading-6 text-text">
            {stage.correctionNote}
          </Text>
        </View>
      ) : null}

      {stage.status === "DISPUTED" ? <DisputedPanel stage={stage} nouns={nouns} /> : null}

      <StageActions
        engagementId={engagementId}
        stage={stage}
        mode={engagement?.mode ?? "unknown"}
        commercialMode={engagement?.commercialMode ?? null}
        nouns={nouns}
        deferToShiftDay={attendanceDecisionOpen}
        onDone={onRefresh}
      />
      <BackLink href={backHref} nouns={nouns} />
    </ScrollView>
  );
}

/** The web `Wrapper`'s closing link, under every state of this screen. */
function BackLink({ href, nouns }: { href: string; nouns: ModeNouns }): ReactNode {
  return (
    <View className="mt-8 flex-row">
      <Link href={href as never} asChild>
        <Pressable accessibilityRole="link" className={buttonStyles({ variant: "ghost" })}>
          <Text className="text-sm font-semibold text-text">
            {`Back to ${nouns.engagement === "agreement" ? "the agreement" : `your ${nouns.engagement}`}`}
          </Text>
        </Pressable>
      </Link>
    </View>
  );
}

function ReviewClockPanel({
  stage,
  nouns,
  onRefresh,
}: {
  stage: StageView;
  nouns: ModeNouns;
  onRefresh: () => void;
}) {
  const countdown = useServerCountdown(stage.autoApprovalDeadline, 30_000);
  const rowNoun = stageRowNoun(stage.kind, nouns);

  if (stage.clock === "not_running") return null;

  if (stage.clock === "stopped") {
    return (
      <View className="mt-4 rounded-card border border-danger-line bg-danger-surface p-4">
        <Text className="font-semibold text-text">The clock is stopped</Text>
        <Text className="mt-1 text-sm leading-6 text-text">
          You raised a problem on this {rowNoun}, so it will{" "}
          <Text className="font-semibold">not</Text> be approved automatically
          and no money moves on it while we look into it.
        </Text>
      </View>
    );
  }

  if (stage.clock === "no_deadline") {
    return (
      <View className="mt-4 rounded-card border border-line bg-surface-sunken p-4">
        <Text className="font-semibold text-text">No deadline is set for this</Text>
        <Text className="mt-1 text-sm leading-6 text-text-secondary">
          Nothing is approved automatically. This {rowNoun} waits until you
          decide, however long that takes.
        </Text>
      </View>
    );
  }

  const expiredLocally = countdown?.isExpired === true;

  return (
    <View className="mt-4 rounded-card border border-warning-line bg-warning-surface p-4">
      <Text className="font-semibold text-text">
        {expiredLocally ? "This review window has closed" : "If you do nothing, this is approved"}
      </Text>
      {expiredLocally ? (
        <>
          <Text className="mt-1 text-sm leading-6 text-text">
            By our clock the window has passed, so this {rowNoun} may already
            have been approved automatically. We have not assumed either way.
          </Text>
          <View className="mt-3">
            <Button variant="outline" onPress={onRefresh}>
              Check what happened
            </Button>
          </View>
        </>
      ) : (
        <>
          <Text className="mt-1 text-sm leading-6 text-text">
            This {rowNoun} is approved automatically on{" "}
            <Text className="font-semibold">{stage.autoApprovalDeadlineLabel}</Text> if
            you do not decide before then — and approving is what moves the money.
            Raising a problem is the only thing that stops it.
          </Text>
          {countdown !== null ? (
            <Text className="mt-2 text-sm text-text-secondary">
              {countdown.announce}
            </Text>
          ) : null}
        </>
      )}
    </View>
  );
}

function MoneyPanel({
  stage,
  mode,
  nouns,
}: {
  stage: StageView;
  mode: "lead_only" | "managed" | "unknown";
  nouns: ModeNouns;
}) {
  return (
    <View className="mt-6">
      <Text className="text-lg font-semibold text-text">
        The money on this {stageRowNoun(stage.kind, nouns)}
      </Text>

      <View className="mt-3 rounded-card border border-line bg-surface">
        <Row label="Agreed for this" value={stage.amountLabel} strong />
        {mode === "managed" ? (
          <>
            <Row label="Funded" value={stage.fundedLabel} />
            {stage.paidLabel !== null ? <Row label="You paid" value={stage.paidLabel} /> : null}
            <Row label="Approved" value={stage.approvedLabel} />
            <Row label="Paid to the professional" value={stage.releasedLabel} />
            {stage.returned.map((row) => (
              <Row key={row.key} label={row.label} value={row.value} />
            ))}
          </>
        ) : null}
      </View>

      {mode === "lead_only" ? (
        <Text className="mt-2 text-sm leading-6 text-text-secondary">
          You pay the professional directly for this work. Vsolve is not holding
          this money, so approving here records that the {nouns.stage} was done —
          it does not send anybody a payment.
        </Text>
      ) : null}

      {stage.kind === "material_advance" ? (
        <Text className="mt-2 text-sm leading-6 text-text-secondary">
          This is money for materials, not for work. Once the professional has
          spent it on goods it is not returned the way unfinished work is — if
          the job stops, the materials are dealt with as goods rather than
          refunded automatically.
        </Text>
      ) : null}

      {mode === "managed" && stage.payoutReleaseDeadlineLabel !== null ? (
        <Text className="mt-2 text-sm leading-6 text-text-secondary">
          Once approved, the money is held until {stage.payoutReleaseDeadlineLabel}{" "}
          before it reaches the professional.
        </Text>
      ) : null}
    </View>
  );
}

function Row({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <View className="flex-row items-baseline justify-between gap-3 border-b border-line p-4 last:border-0">
      <Text className="text-sm text-text-secondary">{label}</Text>
      <Text className={strong ? "text-lg font-semibold text-text" : "text-text"}>{value}</Text>
    </View>
  );
}

function DisputedPanel({ stage, nouns }: { stage: StageView; nouns: ModeNouns }) {
  return (
    <View className="mt-6 rounded-card border border-danger-line bg-danger-surface p-4">
      <Text className="font-semibold text-text">
        You raised a problem on this {stageRowNoun(stage.kind, nouns)}
      </Text>
      <Text className="mt-1 text-sm leading-6 text-text">
        We are looking into it. This {stageRowNoun(stage.kind, nouns)}&apos;s money is on hold and
        nothing is approved automatically. The rest of the job carries on, and
        anything already paid out stays paid out.
      </Text>
      {stage.disputedAt !== null ? (
        <Text className="mt-2 text-sm text-text-secondary">Raised {stage.disputedAt}.</Text>
      ) : null}
    </View>
  );
}

const EVIDENCE_KIND_LABEL: Record<string, string> = {
  NOTE: "Note",
  PHOTO: "Photo",
  VIDEO: "Video",
  DOCUMENT: "Document",
};

function StageEvidenceList({ evidence, stageNoun }: { evidence: readonly EvidenceView[]; stageNoun: string }) {
  if (evidence.length === 0) {
    return (
      <View className="mt-3">
        <EmptyState
          title="Nothing has been submitted yet"
          compact
          description={`The professional shows their work for this ${stageNoun} here. Until they do, there is nothing for you to check.`}
        />
      </View>
    );
  }

  return (
    <View className="mt-3 gap-2">
      {evidence.map((item) => (
        <View key={item.evidenceId} className="rounded-card border border-line bg-surface p-3">
          <View className="flex-row flex-wrap items-baseline justify-between gap-2">
            <Text className="text-sm font-semibold text-text">{EVIDENCE_KIND_LABEL[item.kind] ?? item.kind}</Text>
            {item.submittedAt !== null ? (
              <Text className="text-xs text-text-muted">{item.submittedAt}</Text>
            ) : null}
          </View>
          {item.note !== null ? (
            <Text className="mt-1 text-sm leading-6 text-text">{item.note}</Text>
          ) : null}
          {item.sizeBytes !== null ? (
            <Text className="mt-1 text-xs text-text-secondary">
              {formatBytes(item.sizeBytes)}
              {item.contentType !== null ? ` · ${item.contentType}` : ""}
            </Text>
          ) : null}
          {item.kind !== "NOTE" ? <FileState item={item} /> : null}
        </View>
      ))}
    </View>
  );
}

/** What the record knows about a file and, when it is not readable, why. Fails closed. */
function FileState({ item }: { item: EvidenceView }) {
  if (item.scanStatus === "PENDING") {
    return (
      <Text accessibilityLiveRegion="polite" className="mt-2 text-sm leading-6 text-text-secondary">
        We are still checking this file is safe. It is not ready to look at yet.
      </Text>
    );
  }

  if (item.scanStatus === "INFECTED" || item.scanStatus === "FAILED") {
    return (
      <Text className="mt-2 text-sm leading-6 text-danger-text">
        {`We could not accept this file${item.failureReason !== null ? `: ${item.failureReason}` : "."} Ask the professional to send it again.`}
      </Text>
    );
  }

  if (!item.isReadable) {
    return (
      <Text className="mt-2 text-sm leading-6 text-text-secondary">
        We cannot tell whether this file is safe to open, so we are not offering it.
      </Text>
    );
  }

  return (
    <Text className="mt-2 text-sm leading-6 text-text-secondary">
      Checked and accepted. Opening files from this screen is not available yet — ask the professional to walk you through it, or contact support and we will send it to you.
    </Text>
  );
}

function WhoCameList({ shift }: { shift: ShiftDayView }) {
  return (
    <View className="mt-6">
      <View className="flex-row flex-wrap items-start justify-between gap-2">
        <Text className="text-lg font-semibold text-text">Who came</Text>
        {shift.expectedCount !== null ? <Badge tone="neutral">{`${shift.expectedCount} booked`}</Badge> : null}
      </View>

      {!shift.hasCrew ? (
        <Text className="mt-2 text-sm leading-6 text-text-secondary">
          The supervisor names the crew before they arrive.
        </Text>
      ) : (
        <View className="mt-3 gap-2">
          {shift.crew.map((member) => (
            <WhoCameRow key={member.rowKey} member={member} />
          ))}
        </View>
      )}
    </View>
  );
}

function WhoCameRow({ member }: { member: ShiftCrewMemberView }) {
  return (
    <View className="flex-row items-start justify-between gap-3 rounded-card border border-line p-3">
      <View className="min-w-0 flex-1">
        <Text className="font-medium text-text">{member.displayName}</Text>
        {member.phoneMasked !== null ? (
          <Text className="mt-0.5 text-sm text-text-secondary">{member.phoneMasked}</Text>
        ) : null}
      </View>
      <View className="flex-row flex-wrap items-center gap-2">
        {member.isSupervisor ? <Badge tone="info">Supervisor</Badge> : null}
        {member.isVerified ? <Badge tone="success">Documents checked</Badge> : null}
      </View>
    </View>
  );
}

const DISPUTE_REASON_LABEL: Record<StageDisputeReason, string> = {
  NOT_DONE: "The work was not done",
  PARTIALLY_DONE: "Only part of the work was done",
  POOR_QUALITY: "The work was done badly",
  WRONG_SCOPE: "This is not what we agreed",
  OTHER: "Something else",
};

function StageActions({
  engagementId,
  stage,
  mode,
  commercialMode,
  nouns,
  deferToShiftDay,
  onDone,
}: {
  engagementId: string;
  stage: StageView;
  mode: "lead_only" | "managed" | "unknown";
  commercialMode: EngagementCommercialMode | null;
  nouns: ModeNouns;
  /**
   * The shift-day below is waiting on the Customer's attendance answer, so the generic three
   * controls stand down: only `respond_attendance` leaves the day with an amount to settle.
   */
  deferToShiftDay: boolean;
  onDone: () => void;
}) {
  const approve = useApproveStage();
  const correction = useRequestCorrection();
  const dispute = useDisputeStage();

  const [confirmingApproval, setConfirmingApproval] = useState(false);
  const [correctionNote, setCorrectionNote] = useState("");
  const [disputeReason, setDisputeReason] = useState<StageDisputeReason | null>(null);
  const [disputeNote, setDisputeNote] = useState("");
  const [confirmingDispute, setConfirmingDispute] = useState(false);

  const anyPending = approve.isPending || correction.isPending || dispute.isPending;
  const commandError = approve.error ?? correction.error ?? dispute.error;
  const kindCopy = stageKindCopy(stage.kind, nouns);
  const isMaterial = stage.kind === "material_advance";
  const rowNoun = stageRowNoun(stage.kind, nouns);

  if (deferToShiftDay) {
    return (
      <View className="mt-6">
        <Text className="rounded-card border border-line bg-surface-sunken p-4 text-sm leading-6 text-text-secondary">
          You decide this {rowNoun} by confirming or disputing who turned up —
          that is the one action, and it is below. Approving it any other way
          would leave today with no agreed amount.
        </Text>
      </View>
    );
  }

  if (!stage.canApprove && !stage.canRequestCorrection && !stage.canDispute) {
    return (
      <View className="mt-6">
        <Text className="rounded-card border border-line bg-surface-sunken p-4 text-sm leading-6 text-text-secondary">
          There is nothing to decide on this {rowNoun} right now.
        </Text>
      </View>
    );
  }

  // Derived from the agreement's commercial mode, because the same command does two different
  // things to money depending on who holds it — and an unknown mode says nothing at all.
  const approvalConsequence = ((): string => {
    if (stage.kind === "unknown") {
      return "This app does not recognise what this money is for, so we will not tell you what approving does to it. Please contact support before approving.";
    }
    switch (approvalMoneyEffect(commercialMode)) {
      case "releases_held_earning":
        return isMaterial
          ? `${stage.amountLabel} is approved and set aside for the professional to buy the materials. Once the hold period ends it is theirs, and you cannot take it back from this screen.`
          : `${stage.amountLabel} is approved and set aside for the professional. Once the hold period ends it is theirs, and you cannot take it back from this screen.`;
      case "no_platform_money":
        return `This records that the ${rowNoun} was as agreed. Vsolve is not holding your money for this job, so no payment is sent — you still owe the professional ${stage.amountLabel} directly.`;
      default:
        return "This app cannot describe how this agreement is paid for, so we will not tell you what this does to your money. Please contact support before approving.";
    }
  })();

  return (
    <View className="mt-8">
      <Text accessibilityRole="header" className="text-lg font-semibold text-text">
        What do you want to do?
      </Text>

      {/* Approve */}
      {stage.canApprove ? (
        <View className="mt-3 rounded-card border border-line bg-surface p-4">
          <Text className="font-semibold text-text">{kindCopy.approveHeading}</Text>
          <Text className="mt-1 text-sm leading-6 text-text-secondary">{approvalConsequence}</Text>
          <View className="mt-3 flex-row">
            <Button onPress={() => setConfirmingApproval(true)} disabled={anyPending}>
              {`Approve this ${rowNoun}`}
            </Button>
          </View>
          <ConfirmAction
            open={confirmingApproval}
            onOpenChange={setConfirmingApproval}
            title={`Approve this ${rowNoun}?`}
            consequence={approvalConsequence}
            confirmLabel="Yes, approve it"
            pending={approve.isPending}
            onConfirm={() => {
              approve.mutate(
                { engagementId, stageId: stage.stageId },
                {
                  onSuccess: () => {
                    setConfirmingApproval(false);
                    onDone();
                  },
                },
              );
            }}
          />
        </View>
      ) : null}

      {/* Correction — the one that moves no money */}
      {stage.canRequestCorrection ? (
        <View className="mt-3 rounded-card border border-line bg-surface p-4">
          <Text className="font-semibold text-text">{kindCopy.correctionHeading}</Text>
          <Text className="mt-1 text-sm leading-6 text-text-secondary">
            {isMaterial
              ? "Sends it back so the materials match what you agreed — the right quantity, the right thing. "
              : "Sends it back to be done properly. "}
            <Text className="font-semibold">No money moves</Text>, and nothing
            about what you agreed changes. When they submit again you get a fresh
            window to check it. If you want something{" "}
            <Text className="italic">different</Text> from what you agreed, that is a change to the job
            and the professional has to agree to it — ask them for one instead.
          </Text>
          <Field
            label={isMaterial ? "What is wrong with them" : "What needs doing"}
            description="They see exactly what you write here."
            required
            className="mt-3"
          >
            <Textarea
              value={correctionNote}
              onChangeText={setCorrectionNote}
              placeholder={
                isMaterial
                  ? "Only 30 of the 40 bags were delivered."
                  : "The second coat was missed on the back wall."
              }
            />
          </Field>
          <View className="mt-3 flex-row">
            <Button
              variant="outline"
              disabled={!canSubmitCorrection(correctionNote) || anyPending}
              loading={correction.isPending}
              loadingLabel="Sending"
              onPress={() =>
                correction.mutate(
                  { engagementId, stageId: stage.stageId, note: correctionNote.trim() },
                  {
                    onSuccess: () => {
                      setCorrectionNote("");
                      onDone();
                    },
                  },
                )
              }
            >
              Ask for it to be corrected
            </Button>
          </View>
          {!canSubmitCorrection(correctionNote) ? (
            <Text className="mt-2 text-sm text-text-secondary">
              Say what needs doing first — a {rowNoun} sent back with no
              instruction helps nobody.
            </Text>
          ) : null}
        </View>
      ) : null}

      {/* Dispute — the one that stops the clock */}
      {stage.canDispute ? (
        <View className="mt-3 rounded-card border border-danger-line bg-surface p-4">
          <Text className="font-semibold text-text">Something is wrong</Text>
          <Text className="mt-1 text-sm leading-6 text-text-secondary">
            {mode === "managed"
              ? `Holds ${stage.amountLabel} on this ${rowNoun} and asks us to look into it. `
              : `Records a problem on this ${rowNoun} and asks us to look into it. `}
            It stops <Text className="font-semibold">only this {rowNoun}</Text> —
            the rest of the job carries on and anything already paid out stays
            paid out. It is also the one thing that stops this being approved
            automatically.
          </Text>
          <Field label="What went wrong" required className="mt-3">
            <Select
              placeholder="Choose one"
              value={disputeReason ?? ""}
              options={DISPUTE_REASONS.map((reason) => ({
                value: reason,
                label: DISPUTE_REASON_LABEL[reason],
              }))}
              onChange={(event) =>
                setDisputeReason(
                  event.target.value === ""
                    ? null
                    : (event.target.value as StageDisputeReason),
                )
              }
            />
          </Field>
          <Field
            label="Tell us what happened"
            description={
              disputeReason === "OTHER"
                ? "Required — we cannot act on 'something else' with nothing after it."
                : "Optional, but it is what we and the professional read first."
            }
            required={disputeReason === "OTHER"}
            className="mt-3"
          >
            <Textarea value={disputeNote} onChangeText={setDisputeNote} />
          </Field>
          <View className="mt-3 flex-row">
            <Button
              variant="danger"
              disabled={!canSubmitDispute(disputeReason, disputeNote) || anyPending}
              onPress={() => setConfirmingDispute(true)}
            >
              Raise a problem
            </Button>
          </View>
          <ConfirmAction
            open={confirmingDispute}
            onOpenChange={setConfirmingDispute}
            title={isMaterial ? "Raise a problem on these materials?" : "Raise a problem on this work?"}
            destructive
            consequence={
              mode === "managed"
                ? `${stage.amountLabel} stays where it is and does not reach the professional while we look into this. The rest of the job carries on. This ${rowNoun} will not be approved automatically.`
                : `We record the problem and look into it. Vsolve is not holding money for this job, so nothing is held back — but this ${rowNoun} will not be approved automatically.`
            }
            confirmLabel="Yes, raise it"
            pending={dispute.isPending}
            onConfirm={() => {
              if (disputeReason === null) return;
              dispute.mutate(
                {
                  engagementId,
                  stageId: stage.stageId,
                  reasonCode: disputeReason,
                  note: disputeNote.trim(),
                },
                {
                  onSuccess: () => {
                    setConfirmingDispute(false);
                    setDisputeNote("");
                    setDisputeReason(null);
                    onDone();
                  },
                },
              );
            }}
          />
        </View>
      ) : null}

      {/* The two refusals this screen can meet on a well-formed request, each with a recovery
          that is a re-read rather than the same button again. */}
      {isStageDisputed(commandError) ? (
        <View className="mt-4">
          <ErrorState
            title="This work is already disputed"
            message="A problem was raised on it, so it cannot be approved. We have re-read it — what you see now is what is actually there."
            severity="warning"
            actionLabel="Refresh"
            onAction={onDone}
            inline
          />
        </View>
      ) : isStageTransitionNotAllowed(commandError) ? (
        <View className="mt-4">
          <ErrorState
            title="That is not possible right now"
            message={`This ${nouns.stage} has moved on since this screen loaded. We have re-read it.`}
            severity="warning"
            actionLabel="Refresh"
            onAction={onDone}
            inline
          />
        </View>
      ) : (
        <View className="mt-4">
          <AccessRefusal error={commandError} attempting="do that" />
        </View>
      )}
    </View>
  );
}
