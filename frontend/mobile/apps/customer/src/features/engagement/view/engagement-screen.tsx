// Ported from frontend/apps/customer/features/engagement/view/engagement-screen.tsx
import {
  describeError,
  isProjectCancellable,
  isStageNotFundable,
  liveDayHeading,
  realDays,
  type StageKind,
  isPaymentPreviewChanged,
  usePaymentBox,
  type PaymentReference,
} from "@vsolve/query/native";
import { getApiClient, useCompleteOrOpenCheckout } from "@vsolve/mobile-core";
import { COLOR_TOKENS, Badge, Button, Dialog, EmptyState, ErrorState, Sheet, Skeleton, Text, Timeline, TimelineEvent, buttonStyles, formatMoney } from "@vsolve/mobile-ui";
import { Link, useRouter } from "expo-router";
import { ChevronLeft } from "lucide-react-native";
import { useRef, useState, type ComponentRef, type ReactNode } from "react";
import { Linking, Pressable, RefreshControl, ScrollView, View } from "react-native";
import Svg, { Circle, Path, Rect } from "react-native-svg";

import { AccessRefusal } from "@/features/access/view/access-refusal";
import { AmountChangedNotice, PayBox } from "@/features/payment/view/pay-box";
import { evidenceIndex, toProjectView } from "@/features/project/adapters";
import { useProject } from "@/features/project/queries";
import { ProjectDecisions, ProjectWarranty } from "@/features/project/view/project-panels";
import { toShiftDayView, type ShiftDayView } from "@/features/shift-day/adapters";
import { useShiftDay } from "@/features/shift-day/queries";
import { NotRightSheet } from "@/features/shift-day/view/not-right-sheet";
import { toAmendmentsView, toEngagementEvents, toEngagementView, type EngagementView, type StageView } from "@/features/engagement/adapters";
import { leadOnlyHubPhase } from "@/features/engagement/model/booking-record";
import {
  useEngagement,
  useEngagementAmendments,
  useEngagementEvents,
  useFundStage,
} from "@/features/engagement/queries";
import { AgreedWorkPanel } from "@/features/engagement/view/agreed-work-panel";
import { AgreementHistory } from "@/features/engagement/view/agreement-history";
import { AmendmentPanel } from "@/features/engagement/view/amendment-panel";
import { CompletionPanel } from "@/features/engagement/view/completion-panel";
import {
  EngagementStatusBadge,
  StageKindBadge,
  StageStatusBadge,
  nextActionCopy,
  nounsFor,
  stageKindCopy,
  type ModeNouns,
} from "@/features/engagement/view/engagement-status";
import { EngagementTimeline } from "@/features/engagement/view/engagement-timeline";
import { ProjectCompletionCodePanel } from "@/features/engagement/view/project-completion-code";
import { TodayCard } from "@/features/engagement/view/today-card";
import { toRateTermsView } from "@/features/crew/adapters";
import { RateTermsLink } from "@/features/crew/view/rate-terms-sheet";
import { CompletionRating } from "@/features/ratings/view/completion-rating";
import { CancelSection } from "@/features/requirement/view/cancel-section";
import { BookingSupport } from "@/features/support/view/booking-support";
import { DayChips } from "./day-chips";
import { ProblemSheet } from "./problem-sheet";
import { Receipt } from "./receipt";
import { REQUESTS_HREF, bookCrewHref, engagementListHref, receiptHref, requestHref, stageHref } from "@/lib/routes";

function BackToBookingsButton() {
  const router = useRouter();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Back to Bookings"
      onPress={() => {
        if (router.canGoBack()) {
          router.back();
        } else {
          router.push("/activity");
        }
      }}
      className="mb-4 flex-row items-center gap-1.5 self-start rounded-full border border-line bg-surface px-3 py-1.5 shadow-2xs active:bg-surface-hover"
    >
      <ChevronLeft size={16} color={COLOR_TOKENS.text} />
      <Text className="text-xs font-bold text-navy-900">Back to Bookings</Text>
    </Pressable>
  );
}

export function EngagementScreen({ engagementId }: { engagementId: string }) {
  const engagementQuery = useEngagement(engagementId);
  const amendmentsQuery = useEngagementAmendments(engagementId);
  const fund = useFundStage();
  const [fundingStageId, setFundingStageId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const completionCodeY = useRef<number | null>(null);

  const view = engagementQuery.data === undefined ? null : toEngagementView(engagementQuery.data);
  const amendments = amendmentsQuery.data === undefined ? null : toAmendmentsView(amendmentsQuery.data);
  const isProject = view?.mode === "managed";
  const projectQuery = useProject(engagementId, isProject);
  const project =
    projectQuery.data === undefined || view === null
      ? null
      : toProjectView(projectQuery.data, evidenceIndex(view.stages));

  const refetchAll = async () => {
    setRefreshing(true);
    await Promise.all([
      engagementQuery.refetch(),
      amendmentsQuery.refetch(),
      ...(isProject ? [projectQuery.refetch()] : []),
    ]);
    setRefreshing(false);
  };

  const requestLink = view === null ? REQUESTS_HREF : requestHref(view.requirementId);
  const nouns = nounsFor(view?.mode ?? "unknown");
  const fundingStage = view?.stages.find((stage) => stage.stageId === fundingStageId) ?? null;

  if (engagementQuery.isPending) {
    return (
      <View className="px-4 pb-16 pt-6">
        <Text className="sr-only">Loading your agreement</Text>
        <Skeleton className="h-64 w-full" />
      </View>
    );
  }

  if (view === null) {
    const presentation = describeError(engagementQuery.error, "read");
    return (
      <View className="gap-4 px-4 pb-16 pt-6">
        <ErrorState
          title={presentation.title}
          message={presentation.message}
          severity={presentation.severity}
          actionLabel="Try again"
          onAction={() => void engagementQuery.refetch()}
          reference={presentation.reference}
        />
        <Link href={requestLink} asChild>
          <Pressable className={buttonStyles({ variant: "ghost" })}>
            <Text className="text-sm font-semibold text-text-link">Back to this request</Text>
          </Pressable>
        </Link>
      </View>
    );
  }

  if (view.mode === "lead_only") {
    return (
      <ScrollView
        className="flex-1"
        contentContainerClassName="gap-4 px-4 pb-16 pt-6"
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={refetchAll} colors={[COLOR_TOKENS.action]} tintColor={COLOR_TOKENS.action} />
        }
      >
        <BackToBookingsButton />
        <LeadOnlyHub view={view} onRefresh={refetchAll} />
      </ScrollView>
    );
  }

  return (
    <ScrollView
      ref={scrollRef}
      className="flex-1"
      contentContainerClassName="px-4 pb-16 pt-6"
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={refetchAll} colors={[COLOR_TOKENS.action]} tintColor={COLOR_TOKENS.action} />
      }
    >
      <BackToBookingsButton />
      {isProject ? (
        <ProjectHero
          view={view}
          nouns={nouns}
          onFund={setFundingStageId}
          isFunding={fund.isPending}
          onShowCompletionCode={() => {
            if (completionCodeY.current !== null) {
              scrollRef.current?.scrollTo({ y: completionCodeY.current, animated: true });
            }
          }}
        />
      ) : (
        <View>
          <View className="flex-row flex-wrap items-start justify-between gap-2">
            <View className="min-w-0">
              <Text className="text-xs font-bold uppercase tracking-[0.12em] text-text-muted">{nouns.engagementTitle}</Text>
              <Text className="mt-0.5 text-xl font-semibold text-text">{view.serviceName ?? nouns.engagementTitle}</Text>
            </View>
            <View className="flex-row flex-wrap items-center gap-2">
              {view.isDisputed ? <Badge tone="danger">Problem raised</Badge> : null}
              <EngagementStatusBadge status={view.status} />
            </View>
          </View>
          {view.createdAt !== null ? <Text className="mt-1 text-sm text-text-secondary">Agreed on {view.createdAt}</Text> : null}
        </View>
      )}

      {isProject ? null : <ModePanel view={view} />}
      {isProject ? null : <ProgressPanel view={view} nouns={nouns} />}
      <AgreedWorkPanel engagement={view} nouns={nouns} quotesHref={`${requestLink}/quotes`} />
      {isProject ? <ProjectMoneyFlow view={view} /> : <Totals view={view} />}
      <StageList view={view} nouns={nouns} onFund={setFundingStageId} isFunding={fund.isPending} />
      {fundingStage === null ? null : (
        <FundStageDialog engagementId={engagementId} stage={fundingStage} nouns={nouns} onClose={() => setFundingStageId(null)} />
      )}
      {isStageNotFundable(fund.error) ? (
        <View className="mt-4">
          <ErrorState
            title={`That ${nouns.stage} cannot be funded right now`}
            message="Either it is already funded, an earlier one is not, or this agreement is paid directly to the professional. We have re-read it — what you see now is what is actually there."
            severity="warning"
            inline
          />
        </View>
      ) : (
        <View className="mt-4">
          <AccessRefusal error={fund.error} attempting={`fund this ${nouns.stage}`} />
        </View>
      )}
      <AmendmentPanel engagement={view} nouns={nouns} />
      {isProject ? (
        <ProjectDecisions
          engagementId={engagementId}
          project={project}
          isPending={projectQuery.isPending}
          error={projectQuery.error}
          engagementNoun={nouns.engagement}
          stageNoun={nouns.stage}
          stagesNoun={nouns.stages}
          onDone={refetchAll}
          showRecoveryRoute={view.status === "CANCELLED" || view.isDisputed}
        />
      ) : null}
      {isProject ? (
        <View
          onLayout={(event) => {
            completionCodeY.current = event.nativeEvent.layout.y;
          }}
        >
          <ProjectCompletionCodePanel engagementId={view.engagementId} status={view.status} />
        </View>
      ) : (
        <CompletionPanel engagement={view} project={project} nouns={nouns} onDone={refetchAll} />
      )}
      {isProject ? (
        <ProjectWarranty
          project={project}
          isPending={projectQuery.isPending}
          engagementNoun={nouns.engagement}
        />
      ) : null}
      {isProject ? (
        <View accessibilityLabel="Agreement versions" className="mt-6">
          <RecordDisclosure
            icon="agreement"
            title="Agreement versions"
            hint="Original scope, accepted changes and totals"
          >
            {amendments === null ? (
              <Text className="pt-4 text-sm leading-6 text-text-secondary">
                We could not read the change history just now, so no unverified version is shown.
              </Text>
            ) : (
              <AgreementHistory
                engagement={view}
                amendments={amendments}
              />
            )}
          </RecordDisclosure>
        </View>
      ) : (
        <View className="mt-8">
          <Text accessibilityRole="header" className="text-lg font-semibold text-text">
            What was agreed, and how it changed
          </Text>
          {amendments === null ? (
            <Text className="mt-2 text-sm leading-6 text-text-secondary">
              We could not read the change history just now, so we are not going to show you a version of this agreement we cannot vouch for.
            </Text>
          ) : (
            <AgreementHistory
              engagement={view}
              amendments={amendments}
            />
          )}
        </View>
      )}
      <EngagementTimeline engagementId={engagementId} />
      {isProject && isProjectCancellable(view.status) ? (
        <CancelSection requirementId={view.requirementId} subject="project" />
      ) : null}
      <BookingSupport reference={view.engagementId} />
      <View className={isProject ? "mt-6" : "mt-8"}>
        <CompletionRating
          subject="engagement"
          id={view.engagementId}
          isComplete={["COMPLETED", "WARRANTY", "CLOSED"].includes(view.status)}
        />
      </View>
      <View className={isProject ? "mt-6" : "mt-8"}>
        {isProject ? (
          <RecordDisclosure
            icon="folder"
            title="Project records"
            hint="Request, visits, quote and payment receipts"
          >
            <View className="pt-4">
              <Receipt engagementId={view.engagementId} variant="inline" />
            </View>
            <View className="mt-4 gap-2">
              <Link href={requestLink} asChild>
                <Pressable
                  accessibilityRole="link"
                  className={buttonStyles({ variant: "outline", className: "flex-row justify-between" })}
                >
                  <Text className="text-sm font-semibold text-text">Open request history</Text>
                  <ForwardChevron />
                </Pressable>
              </Link>
              <Link href={engagementListHref("managed")} asChild>
                <Pressable
                  accessibilityRole="link"
                  className={buttonStyles({ variant: "ghost", className: "flex-row justify-between" })}
                >
                  <Text className="text-sm font-semibold text-text">{`All your ${nouns.engagement}s`}</Text>
                  <ForwardChevron />
                </Pressable>
              </Link>
            </View>
          </RecordDisclosure>
        ) : (
          <>
            <Text accessibilityRole="header" className="text-lg font-semibold text-text">
              The record
            </Text>
            <Text className="mt-1 text-sm leading-6 text-text-secondary">
              What you asked for, who was invited, what they quoted, when they visited and what you chose all stay on the request it came from, for both of you.
            </Text>
            <Receipt engagementId={view.engagementId} variant="inline" />
            <View className="mt-3 flex-row flex-wrap gap-2">
              <Link href={requestLink} asChild>
                <Pressable accessibilityRole="link" className={buttonStyles({ variant: "outline" })}>
                  <Text className="text-sm font-semibold text-text">Open the full history</Text>
                </Pressable>
              </Link>
              {view.mode !== "unknown" ? (
                <Link href={engagementListHref(view.mode)} asChild>
                  <Pressable accessibilityRole="link" className={buttonStyles({ variant: "ghost" })}>
                    <Text className="text-sm font-semibold text-text">{`All your ${nouns.engagement}s`}</Text>
                  </Pressable>
                </Link>
              ) : null}
            </View>
          </>
        )}
      </View>
    </ScrollView>
  );
}

/** The web's `<details>` record card: icon, title and hint, opening onto a canvas panel. */
function RecordDisclosure({
  icon,
  title,
  hint,
  children,
}: {
  icon: "agreement" | "folder";
  title: string;
  hint: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <View className="overflow-hidden rounded-card border border-line bg-surface">
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={title}
        onPress={() => setOpen((current) => !current)}
        className="min-h-16 flex-row items-center gap-3 px-4 py-3 active:bg-surface-hover"
      >
        <RecordIcon kind={icon} />
        <View className="min-w-0 flex-1">
          <Text className="text-sm font-extrabold text-text">{title}</Text>
          <Text className="text-xs font-medium text-text-secondary">{hint}</Text>
        </View>
        <Svg
          width={16}
          height={16}
          viewBox="0 0 24 24"
          fill="none"
          style={open ? { transform: [{ rotate: "180deg" }] } : undefined}
        >
          <Path d="m6 9 6 6 6-6" stroke={COLOR_TOKENS.textMuted} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      </Pressable>
      {open ? <View className="border-t border-line bg-canvas px-4 pb-4">{children}</View> : null}
    </View>
  );
}

function ForwardChevron() {
  return (
    <Svg width={16} height={16} viewBox="0 0 24 24" fill="none">
      <Path d="m9 18 6-6-6-6" stroke={COLOR_TOKENS.text} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function RecordIcon({ kind }: { kind: "agreement" | "folder" }) {
  const path =
    kind === "agreement" ? "M7 3h7l4 4v14H7V3Zm7 0v5h5M10 13h5m-5 4h5" : "M3 7h7l2 2h9v10H3V7Zm0 0V5h6l2 2";
  return (
    <View className="size-9 shrink-0 items-center justify-center rounded-full bg-surface-sunken">
      <Svg width={16} height={16} viewBox="0 0 24 24" fill="none">
        <Path d={path} stroke={COLOR_TOKENS.actionActive} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
    </View>
  );
}

function firstUnsettledDay(stages: readonly StageView[]): StageView | null {
  const ordered = [...stages].sort((left, right) => left.position - right.position);
  const open = ordered.find((stage) => {
    const chipState = stage.shiftSummary?.chip.state ?? null;
    return chipState !== "paid" && stage.status !== "CANCELLED";
  });
  return open ?? ordered[ordered.length - 1] ?? null;
}

function LeadOnlyHub({ view, onRefresh }: { view: EngagementView; onRefresh: () => void }) {
  const amendmentsQuery = useEngagementAmendments(view.engagementId);
  const amendments = amendmentsQuery.data === undefined ? null : toAmendmentsView(amendmentsQuery.data);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [notRightDay, setNotRightDay] = useState<ShiftDayView | null>(null);
  const [problemOpen, setProblemOpen] = useState(false);

  const phase = leadOnlyHubPhase(view.status);
  const isDone = phase === "done";
  const isCompleting = phase === "completion";
  const activeDay = isDone || isCompleting ? null : firstUnsettledDay(view.stages);
  const terms = view.crewTerms === null ? null : toRateTermsView(view.crewTerms);
  const liveAmendment = amendments === null ? null : amendments.live;
  const pendingAmendmentForDay =
    activeDay === null || liveAmendment === null ? null : liveAmendment.stageId === activeDay.stageId ? liveAmendment : null;
  // "Today" is only said on the day itself — the server decides which day that is.
  const activeHeading =
    activeDay === null
      ? ""
      : liveDayHeading(activeDay.shiftSummary?.dayState ?? null, activeDay.scheduledOn, activeDay.label);

  return (
    <View className="gap-4">
      <View className="flex-row flex-wrap items-start justify-between gap-2">
        <Text className="text-xl font-semibold text-text">{view.serviceName ?? "Your booking"}</Text>
        <EngagementStatusBadge status={view.status} />
      </View>
      {view.partnerContact !== null ? (
        <View className="flex-row flex-wrap items-center justify-between gap-2 rounded-card border border-line bg-surface p-3">
          <View className="min-w-0">
            <Text className="font-semibold text-text">👷 {view.partnerContact.name} · supervisor</Text>
            {view.partnerContact.phone !== "" ? (
              <Text className="mt-0.5 text-sm text-text-secondary">📞 {view.partnerContact.phone}</Text>
            ) : null}
          </View>
          {view.partnerContact.phone !== "" ? (
            <Button size="sm" onPress={() => void Linking.openURL(view.partnerContact!.telHref)}>
              Call
            </Button>
          ) : null}
        </View>
      ) : view.contactReleasedAt !== null ? (
        <Text className="text-sm text-text-secondary">You can contact each other from {view.contactReleasedAt}.</Text>
      ) : null}
      {realDays(view.stages).length > 0 ? (
        <View accessibilityLabel="Days">
          <DayChips engagementId={view.engagementId} days={view.stages} />
        </View>
      ) : null}
      {isCompleting ? (
        <CompletionPanel engagement={view} project={null} nouns={nounsFor(view.mode)} onDone={onRefresh} embedded />
      ) : isDone ? (
        <DoneCard view={view} />
      ) : activeDay !== null ? (
        <View>
          <Text className="mb-1 text-xs font-bold uppercase tracking-[0.08em] text-text-muted">{activeHeading}</Text>
          <TodayCard
            engagementId={view.engagementId}
            requirementId={view.requirementId}
            day={activeDay}
            pendingAmendment={pendingAmendmentForDay}
            onDone={onRefresh}
            onNotRight={setNotRightDay}
          />
        </View>
      ) : (
        <EmptyState title="Nothing to do right now" compact description="Check the days above for what is next." />
      )}
      {view.accessReceipt !== null ? (
        <Receipt engagementId={view.engagementId} variant="inline" />
      ) : terms !== null ? (
        <View className="flex-row flex-wrap items-center justify-between gap-2 rounded-card border border-line bg-surface p-4">
          <View className="min-w-0">
            <Text className="text-sm text-text">{`${terms.leadDayReceiptLabel} a day to the crew`}</Text>
          </View>
          <RateTermsLink terms={terms} />
        </View>
      ) : null}
      {view.siteAddress !== null ? (
        <View className="flex-row items-start gap-2">
          <Text className="text-sm text-text-secondary">📍</Text>
          <Text className="flex-1 text-sm text-text-secondary">{view.siteAddress.summary}</Text>
        </View>
      ) : null}
      <View className="flex-row justify-end">
        <Pressable accessibilityRole="button" onPress={() => setProblemOpen(true)}>
          <Text className="text-sm font-semibold text-danger-text underline">⚠ Problem</Text>
        </Pressable>
      </View>
      <View className="flex-row flex-wrap items-center gap-x-4 gap-y-1 border-t border-line pt-4">
        <Link href={receiptHref(view.engagementId)} asChild>
          <Pressable accessibilityRole="link">
            <Text className="text-sm font-semibold text-text-link underline">Payment record</Text>
          </Pressable>
        </Link>
        <Pressable accessibilityRole="button" onPress={() => setHistoryOpen(true)}>
          <Text className="text-sm font-semibold text-text-link underline">History</Text>
        </Pressable>
        {terms !== null ? <RateTermsLink terms={terms} /> : null}
      </View>
      <BookingSupport reference={view.engagementId} />
      <View className="mt-2">
        <CompletionRating subject="engagement" id={view.engagementId} isComplete={isDone} />
      </View>
      <HistorySheet engagementId={view.engagementId} open={historyOpen} onOpenChange={setHistoryOpen} />
      <ProblemSheet
        open={problemOpen}
        onOpenChange={setProblemOpen}
        engagementId={view.engagementId}
        requirementId={view.requirementId}
        firstDayStageId={view.stages[0]?.stageId ?? null}
        canRecordFirstDay={
          activeDay !== null &&
          activeDay.position === 1 &&
          // Nobody can have arrived, or failed to, on a day that has not started.
          activeDay.shiftSummary?.dayState !== "upcoming"
        }
        onDone={() => {
          setProblemOpen(false);
          onRefresh();
        }}
      />
      {notRightDay !== null ? (
        <NotRightDaySheet
          engagementId={view.engagementId}
          shift={notRightDay}
          onClose={() => setNotRightDay(null)}
          onDone={() => {
            setNotRightDay(null);
            onRefresh();
          }}
        />
      ) : null}
    </View>
  );
}

function NotRightDaySheet({
  engagementId,
  shift,
  onClose,
  onDone,
}: {
  engagementId: string;
  shift: ShiftDayView;
  onClose: () => void;
  onDone: () => void;
}) {
  const dayQuery = useShiftDay(engagementId, shift.stageId, true);
  const live = dayQuery.data === undefined ? shift : toShiftDayView(dayQuery.data);

  return (
    <NotRightSheet
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      engagementId={engagementId}
      day={live}
      amendmentHref="#amendments"
      onDone={onDone}
    />
  );
}

function DoneCard({ view }: { view: EngagementView }) {
  return (
    <View className="rounded-card border border-success-line bg-success-surface p-4">
      <Text className="font-semibold text-text">✅ Done · {view.serviceName ?? "Your booking"}</Text>
      {view.stages.map((stage) => (
        <View key={stage.stageId} className="mt-1 flex-row justify-between">
          <Text className="text-sm text-text">{stage.label}</Text>
          <Text className="text-sm text-text">{stage.shiftSummary?.chip.label ?? stage.amountLabel}</Text>
        </View>
      ))}
      {view.crewTerms !== null ? (
        <View className="mt-3 flex-row justify-between border-t border-success-line pt-3">
          {/* The agreed figure, not what changed hands: a short day settles for less. */}
          <Text className="text-sm text-text">Agreed with the crew</Text>
          <Text className="text-sm font-semibold text-text">{view.crewTerms.leadReceiptLabel}</Text>
        </View>
      ) : null}
      {view.accessReceipt !== null ? (
        <View className="mt-1 flex-row items-center justify-between">
          <Text className="text-sm text-text">Booking fee (Vsolve)</Text>
          <View className="flex-row items-center gap-2">
            <Text className="text-sm font-semibold text-text">{view.accessReceipt.paidLabel}</Text>
            <Link href={receiptHref(view.engagementId)} asChild>
              <Pressable accessibilityRole="link">
                <Text className="text-sm text-text-link underline">Payment record</Text>
              </Pressable>
            </Link>
          </View>
        </View>
      ) : null}
      {view.serviceSlug !== null ? (
        <Link href={bookCrewHref(view.serviceSlug)} asChild>
          <Pressable className={buttonStyles({ variant: "outline", className: "mt-4 w-full justify-center" })}>
            <Text className="text-sm font-semibold text-text">Book {view.partnerContact?.name ?? "this crew"} again</Text>
          </Pressable>
        </Link>
      ) : null}
    </View>
  );
}

function HistorySheet({
  engagementId,
  open,
  onOpenChange,
}: {
  engagementId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  }) {
  const query = useEngagementEvents(open ? engagementId : null);
  const events = query.data === undefined ? null : toEngagementEvents(query.data);
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="History">
      {query.isPending ? (
        <Skeleton className="h-32 w-full" />
      ) : events === null ? (
        <ErrorState
          title={describeError(query.error, "read").title}
          message={describeError(query.error, "read").message}
          severity={describeError(query.error, "read").severity}
          actionLabel="Try again"
          onAction={() => void query.refetch()}
          reference={describeError(query.error, "read").reference}
          inline
        />
      ) : events.length === 0 ? (
        <EmptyState title="Nothing has happened yet" compact description="Every step on this booking is recorded here as it happens." />
      ) : (
        <Timeline label="Everything that has happened on this booking">
          {events.map((event) => (
            <TimelineEvent
              key={event.eventId}
              title={event.title}
              timestamp={event.at ?? ""}
              actor={event.actorIsSystem ? "Automatic — no one had to do anything" : "Somebody decided this"}
            >
              {event.transition}
            </TimelineEvent>
          ))}
        </Timeline>
      )}
    </Sheet>
  );
}

function ModePanel({ view }: { view: EngagementView }) {
  if (view.mode === "managed") {
    return (
      <View className="mt-4 rounded-card border border-success-line bg-success-surface p-4">
        <View className="flex-row items-start justify-between gap-3">
          <Text className="flex-1 font-semibold text-text">You pay through Vsolve, one stage at a time</Text>
          <Badge tone="success">Staged funding</Badge>
        </View>
        <Text className="mt-2 text-sm leading-6 text-text">
          You are never asked for the whole project up front. Each stage is funded when it starts, and the money reaches the professional after you have approved what they did. If the work stops, only the unearned stages are at stake.
        </Text>
        <Text className="mt-2 text-sm leading-6 text-text-secondary">
          What you paid for the site visits is separate and is already spent — it paid the professionals who came out and wrote your estimates. It does not come off these stages.
        </Text>
        {view.workMayStartAt === null ? (
          <Text className="mt-2 text-sm text-text-secondary">Work starts once the first stage is funded.</Text>
        ) : null}
      </View>
    );
  }
  return (
    <View className="mt-4 rounded-card border border-line bg-surface-sunken p-4">
      <Text className="font-semibold text-text">We cannot describe this agreement</Text>
      <Text className="mt-2 text-sm leading-6 text-text-secondary">
        This app does not recognise how this job is being paid for, so it is not going to guess. Nothing here is a promise about who holds your money.
      </Text>
    </View>
  );
}

function actionStageKind(view: EngagementView): StageKind | null {
  if (view.nextAction === "fund_stage") return view.nextFundableStageKind;
  if (view.nextAction !== "review_stage") return null;
  const reviewing = view.stagesAwaitingReviewIds[0] ?? null;
  if (reviewing === null) return null;
  return view.stages.find((stage) => stage.stageId === reviewing)?.kind ?? null;
}

function ProgressPanel({ view, nouns }: { view: EngagementView; nouns: ModeNouns }) {
  const { done, total } = view.progress;
  const active = view.stages.find((stage) => stage.stageId === view.activeStageId) ?? null;
  return (
    <View className="mt-6 rounded-card border border-line bg-surface p-4">
      <Text className="text-sm text-text-secondary">
        {done} of {total} {total === 1 ? nouns.stage : nouns.stages} done
      </Text>
      {active !== null ? (
        <Text className="mt-1 font-medium text-text">
          Now: {active.label}
          {active.scheduledOn !== null ? ` · ${active.scheduledOn}` : ""}
        </Text>
      ) : null}
      <Text className="mt-2 text-sm leading-6 text-text">{nextActionCopy(view.nextAction, nouns, actionStageKind(view))}</Text>
    </View>
  );
}

function Totals({ view }: { view: EngagementView }) {
  return (
    <View className="mt-6">
      <Text accessibilityRole="header" className="text-lg font-semibold text-text">
        What was agreed
      </Text>
      <View className="mt-3 rounded-card border border-line bg-surface">
        {/* Three published numbers, not a subtraction. */}
        <MoneyRow label="Originally agreed" value={view.totalLabel} />
        {view.amendmentDeltaPaise !== 0 ? (
          <MoneyRow label={view.amendmentDeltaPaise < 0 ? "Changes took off" : "Changes added"} value={view.amendmentDeltaLabel} />
        ) : null}
        <MoneyRow label="Agreed now" value={view.stagedTotalLabel} strong />
        <MoneyRow label="Tax" value={view.taxLabel} />
        {view.mode === "managed" ? (
          <>
            <MoneyRow label="Funded" value={view.fundedTotalLabel} />
            {view.paidTotalLabel !== null ? <MoneyRow label="You paid" value={view.paidTotalLabel} /> : null}
            <MoneyRow label="Approved" value={view.approvedTotalLabel} />
            <MoneyRow label="Paid to the professional" value={view.releasedTotalLabel} />
            {view.returned.map((row) => (
                <MoneyRow key={row.key} label={row.label} value={row.value} />
              ))}
          </>
        ) : null}
        {view.commissionTreatment !== null ? <MoneyRow label="Commission" value={view.commissionTreatment} /> : null}
      </View>
    </View>
  );
}

function MoneyRow({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <View className="flex-row items-baseline justify-between gap-3 border-b border-line p-4 last:border-0">
      <Text className="text-sm text-text-secondary">{label}</Text>
      <Text className={strong ? "text-lg font-semibold text-text" : "text-text"}>{value}</Text>
    </View>
  );
}

function ProjectHero({
  view,
  nouns,
  onFund,
  isFunding,
  onShowCompletionCode,
}: {
  view: EngagementView;
  nouns: ModeNouns;
  onFund: (stageId: string) => void;
  isFunding: boolean;
  /** The web's `#completion-code` anchor: scrolls the page to the completion code panel. */
  onShowCompletionCode: () => void;
}) {
  const active = view.stages.find((stage) => stage.stageId === view.activeStageId) ?? null;
  const nextFundable = view.stages.find((stage) => stage.stageId === view.nextFundableStageId) ?? null;
  const reviewStage = view.stages.find((stage) => stage.stageId === view.stagesAwaitingReviewIds[0]) ?? null;
  const focus = reviewStage ?? nextFundable ?? active;
  const [protectionOpen, setProtectionOpen] = useState(false);

  return (
    <View className="overflow-hidden rounded-card border border-navy-700 bg-surface">
      <View className="bg-navy-900 px-5 py-5">
        <View className="flex-row flex-wrap items-start justify-between gap-3">
          <View className="min-w-0">
            <Text className="text-sm font-semibold text-navy-100">Your project</Text>
            <Text accessibilityRole="header" className="mt-1 text-3xl font-extrabold leading-tight text-white">
              {view.serviceName ?? focus?.label ?? "Project journey"}
            </Text>
            {view.serviceName !== null && focus !== null ? (
              <Text className="mt-1 text-sm font-semibold text-navy-100">{focus.label}</Text>
            ) : null}
            {view.createdAt !== null ? (
              <Text className="mt-2 text-sm font-medium text-navy-100">Agreed {view.createdAt}</Text>
            ) : null}
          </View>
          <View className="flex-row flex-wrap items-center gap-2">
            {view.isDisputed ? <Badge tone="danger">Problem raised</Badge> : null}
            <EngagementStatusBadge status={view.status} />
          </View>
        </View>

        <ProjectStageMap view={view} />
      </View>

      <View className="gap-5 px-5 py-5">
        <View className="min-w-0 flex-row items-start gap-3">
          <View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            className="size-11 shrink-0 items-center justify-center rounded-full border border-action-line bg-action-surface"
          >
            <ActionGlyph action={view.nextAction} />
          </View>
          <View className="min-w-0 flex-1">
            <Text className="text-xs font-bold uppercase text-text-muted">What happens next</Text>
            <Text className="mt-1 text-lg font-extrabold leading-snug text-text">
              {nextActionCopy(view.nextAction, nouns, actionStageKind(view))}
            </Text>
            {focus?.scheduledOn !== null && focus?.scheduledOn !== undefined ? (
              <Text className="mt-1 text-sm font-medium text-text-secondary">{focus.scheduledOn}</Text>
            ) : null}
          </View>
        </View>
        <ProjectHeroAction
          view={view}
          reviewStage={reviewStage}
          nextFundable={nextFundable}
          onFund={onFund}
          isFunding={isFunding}
          onShowCompletionCode={onShowCompletionCode}
        />
      </View>

      <View className="border-t border-line">
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: protectionOpen }}
          onPress={() => setProtectionOpen((current) => !current)}
          className="min-h-14 flex-row items-center gap-3 px-5 py-3 active:bg-surface-hover"
        >
          <Text className="flex-1 text-sm font-extrabold text-text">How stage payments protect you</Text>
          <Chevron open={protectionOpen} />
        </Pressable>
        {protectionOpen ? (
          <View className="border-t border-line bg-canvas px-5 py-5">
            <PaymentProtectionFlow />
            <Text className="mt-4 text-sm font-medium leading-6 text-text-secondary">
              You fund only the stage that is ready. Work money reaches the professional after
              you approve that stage. Site-visit fees remain separate from project work.
            </Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

/** Stage circle colours, from the web's border / background / text classes per status. */
const MAP_STAGE_CLASS: Record<string, { circle: string; ink: string }> = {
  PENDING: { circle: "border-navy-500 bg-navy-800", ink: "#b0c2e8" },
  IN_PROGRESS: { circle: "border-action-line bg-action", ink: COLOR_TOKENS.text },
  CORRECTION_REQUESTED: { circle: "border-action-line bg-action", ink: COLOR_TOKENS.text },
  AWAITING_REVIEW: { circle: "border-white bg-white", ink: COLOR_TOKENS.text },
  APPROVED: { circle: "border-success-line bg-success-surface", ink: COLOR_TOKENS.success },
  RELEASED: { circle: "border-success-line bg-success-surface", ink: COLOR_TOKENS.success },
  DISPUTED: { circle: "border-danger-line bg-danger-surface", ink: COLOR_TOKENS.danger },
  CANCELLED: { circle: "border-navy-600 bg-navy-800", ink: "#7d9ad6" },
};

function ProjectStageMap({ view }: { view: EngagementView }) {
  if (view.stages.length === 0) {
    return <Text className="mt-6 text-sm font-medium text-navy-100">Stages will appear here once agreed.</Text>;
  }

  return (
    <View accessibilityLabel="Project stages" className="mt-7 flex-row">
      {view.stages.map((stage, index) => {
        const tone = MAP_STAGE_CLASS[stage.status] ?? MAP_STAGE_CLASS.PENDING;
        const isFirst = index === 0;
        const isLast = index === view.stages.length - 1;
        const body = (
          <>
            {/* The ring-4 ring-navy-900 around each circle, which masks the connector behind it. */}
            <View className="-m-1 rounded-full bg-navy-900 p-1">
              <View className={`size-10 items-center justify-center rounded-full border-2 ${tone.circle}`}>
                <StageGlyph status={stage.status} color={tone.ink} />
              </View>
            </View>
            <Text className="mt-2 text-center text-xs font-bold leading-4 text-white">
              {stage.label}
            </Text>
          </>
        );

        return (
          <View key={stage.stageId} className="relative min-w-0 flex-1 items-center px-1">
            <View
              className="absolute top-5 h-0.5 bg-navy-600"
              style={{ left: isFirst ? "50%" : 0, right: isLast ? "50%" : 0 }}
            />
            {stage.status === "PENDING" ? (
              <View className="min-w-0 items-center">{body}</View>
            ) : (
              <Link href={stageHref(view.engagementId, stage.stageId) as never} asChild>
                <Pressable
                  accessibilityRole="link"
                  accessibilityLabel={`Open ${stage.label}`}
                  className="min-w-0 items-center rounded-control"
                >
                  {body}
                </Pressable>
              </Link>
            )}
          </View>
        );
      })}
    </View>
  );
}

function StageGlyph({ status, color }: { status: StageView["status"]; color: string }) {
  if (status === "APPROVED" || status === "RELEASED") {
    return (
      <Svg width={16} height={16} viewBox="0 0 24 24" fill="none">
        <Path d="m5 12 4 4 10-10" stroke={color} strokeWidth={2.7} strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
    );
  }
  if (status === "DISPUTED" || status === "CANCELLED") {
    return (
      <Svg width={16} height={16} viewBox="0 0 24 24" fill="none">
        <Path d="m7 7 10 10m0-10L7 17" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
    );
  }
  if (status === "IN_PROGRESS") {
    // The web pulses a halo behind the dot; the halo is drawn still here.
    return (
      <View className="size-4 items-center justify-center">
        <View className="absolute size-4 rounded-full opacity-20" style={{ backgroundColor: color }} />
        <View className="size-2 rounded-full" style={{ backgroundColor: color }} />
      </View>
    );
  }
  return <View className="size-2 rounded-full" style={{ backgroundColor: color }} />;
}

function ActionGlyph({ action }: { action: EngagementView["nextAction"] }) {
  const ink = COLOR_TOKENS.actionActive;
  if (action === "review_stage" || action === "accept_completion") {
    return (
      <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
        <Path d="m5 12 4 4 10-10" stroke={ink} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
    );
  }
  if (action === "fund_stage") {
    return (
      <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
        <Rect x={3} y={6} width={18} height={13} rx={2} stroke={ink} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
        <Path d="M3 10h18m-5 5h2" stroke={ink} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
    );
  }
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
      <Circle cx={12} cy={12} r={8} stroke={ink} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M12 8v4m0 4h.01" stroke={ink} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function ProjectHeroAction({
  view,
  reviewStage,
  nextFundable,
  onFund,
  isFunding,
  onShowCompletionCode,
}: {
  view: EngagementView;
  reviewStage: StageView | null;
  nextFundable: StageView | null;
  onFund: (stageId: string) => void;
  isFunding: boolean;
  onShowCompletionCode: () => void;
}) {
  if (view.nextAction === "review_stage" && reviewStage !== null) {
    return (
      <Link href={stageHref(view.engagementId, reviewStage.stageId) as never} asChild>
        <Pressable accessibilityRole="link" className={buttonStyles({ size: "lg", className: "w-full" })}>
          <Text className="text-base font-semibold text-action-text">Check this stage</Text>
        </Pressable>
      </Link>
    );
  }
  if (view.nextAction === "fund_stage" && nextFundable !== null) {
    return (
      <Button
        size="lg"
        onPress={() => onFund(nextFundable.stageId)}
        loading={isFunding}
        loadingLabel="Opening payment"
        className="w-full"
      >
        {`Fund ${nextFundable.amountLabel}`}
      </Button>
    );
  }
  if (view.nextAction === "accept_completion") {
    return (
      <Pressable
        accessibilityRole="link"
        onPress={onShowCompletionCode}
        className={buttonStyles({ size: "lg", className: "w-full" })}
      >
        <Text className="text-base font-semibold text-action-text">Show completion code</Text>
      </Pressable>
    );
  }
  return null;
}

function PaymentProtectionFlow() {
  const steps = [
    ["wallet", "Fund a stage"],
    ["work", "Professional works"],
    ["check", "You approve"],
    ["payout", "They are paid"],
  ] as const;

  return (
    <View accessibilityLabel="How stage payments move" className="flex-row">
      {steps.map(([icon, label], index) => (
        <View key={label} className="relative min-w-0 flex-1 items-center px-1">
          <View
            className="absolute top-4 h-px bg-line"
            style={{ left: index === 0 ? "50%" : 0, right: index === steps.length - 1 ? "50%" : 0 }}
          />
          <View className="-m-1 rounded-full bg-canvas p-1">
            <View className="size-8 items-center justify-center rounded-full bg-surface">
              <MoneyGlyph kind={icon} />
            </View>
          </View>
          <Text className="mt-2 text-center text-xs font-bold leading-4 text-text-secondary">{label}</Text>
        </View>
      ))}
    </View>
  );
}

function ProjectMoneyFlow({ view }: { view: EngagementView }) {
  const steps = [
    ["Agreed", view.stagedTotalLabel, "wallet"],
    ["Funded", view.fundedTotalLabel, "lock"],
    ["Approved", view.approvedTotalLabel, "check"],
    ["Paid out", view.releasedTotalLabel, "payout"],
  ] as const;
  const [open, setOpen] = useState(false);

  return (
    <View className="mt-6">
      <View className="flex-row items-center justify-between gap-3">
        <View>
          <Text className="text-xs font-bold uppercase text-text-muted">Project money</Text>
          <Text accessibilityRole="header" className="mt-1 text-xl font-extrabold text-text">
            Follow every rupee
          </Text>
        </View>
        {view.returned.length > 0 ? <Badge tone="info">Refund recorded</Badge> : null}
      </View>
      <View className="mt-3 overflow-hidden rounded-card border border-line bg-surface">
        <View accessibilityLabel="Project money flow" className="flex-row bg-canvas px-2 py-5">
          {steps.map(([label, value, icon], index) => (
            <View key={label} className="relative min-w-0 flex-1 items-center px-1">
              <View
                className="absolute top-5 h-0.5 bg-line"
                style={{ left: index === 0 ? "50%" : 0, right: index === steps.length - 1 ? "50%" : 0 }}
              />
              <View className="-m-1 rounded-full bg-canvas p-1">
                <View className="size-10 items-center justify-center rounded-full bg-surface">
                  <MoneyGlyph kind={icon} />
                </View>
              </View>
              <Text className="mt-2 text-xs font-bold text-text-secondary">{label}</Text>
              <Text className="mt-0.5 text-center text-sm font-extrabold text-text">{value}</Text>
            </View>
          ))}
        </View>
        <View className="border-t border-line">
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: open }}
            onPress={() => setOpen((current) => !current)}
            className="min-h-14 flex-row items-center gap-3 px-4 py-3 active:bg-surface-hover"
          >
            <Text className="flex-1 text-sm font-extrabold text-text">Full money breakdown</Text>
            <Chevron open={open} />
          </Pressable>
          {open ? (
            <View className="border-t border-line bg-canvas">
              <MoneyRow label="Originally agreed" value={view.totalLabel} />
              {view.amendmentDeltaPaise !== 0 ? (
                <MoneyRow label={view.amendmentDeltaPaise < 0 ? "Changes took off" : "Changes added"} value={view.amendmentDeltaLabel} />
              ) : null}
              <MoneyRow label="Tax" value={view.taxLabel} />
              {view.returned.map((row) => (
                <MoneyRow key={row.key} label={row.label} value={row.value} />
              ))}
              {view.commissionTreatment !== null ? <MoneyRow label="Commission" value={view.commissionTreatment} /> : null}
            </View>
          ) : null}
        </View>
      </View>
    </View>
  );
}

function MoneyGlyph({ kind }: { kind: "wallet" | "work" | "check" | "lock" | "payout" }) {
  const path = {
    wallet: "M5 6h12a2 2 0 0 1 2 2v10H5a2 2 0 0 1-2-2V6Zm0 0 10-3v3m1 6h3",
    work: "M8 7V5.5A1.5 1.5 0 0 1 9.5 4h5A1.5 1.5 0 0 1 16 5.5V7m-9 0h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Zm-2 5h14",
    check: "m5 12 4 4 10-10",
    lock: "M7 10V8a5 5 0 0 1 10 0v2m-11 0h12v10H6V10Z",
    payout: "M4 12h16m-5-5 5 5-5 5",
  }[kind];
  return (
    <Svg width={16} height={16} viewBox="0 0 24 24" fill="none">
      <Path d={path} stroke={COLOR_TOKENS.actionActive} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function Chevron({ open }: { open: boolean }) {
  return (
    <Svg
      width={16}
      height={16}
      viewBox="0 0 24 24"
      fill="none"
      style={open ? { transform: [{ rotate: "180deg" }] } : undefined}
    >
      <Path d="m6 9 6 6 6-6" stroke={COLOR_TOKENS.textMuted} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

/**
 * The stages, the single funding control, and the way in to each review. Exactly one stage can
 * carry a funding button, and a stage whose charge is in flight shows the pending state only.
 */
function StageList({
  view,
  nouns,
  onFund,
  isFunding,
}: {
  view: EngagementView;
  nouns: ModeNouns;
  onFund: (stageId: string) => void;
  isFunding: boolean;
}) {
  if (view.stages.length === 0) return null;

  return (
    <View className="mt-6">
      <Text className="text-xs font-bold uppercase text-text-muted">Project plan</Text>
      <Text accessibilityRole="header" className="mt-1 text-xl font-extrabold text-text">
        {nouns.stagesHeading}
      </Text>
      <View className="mt-4 gap-3">
        {view.stages.map((stage, index) => (
          <StageRow
            key={stage.stageId}
            stage={stage}
            mode={view.mode}
            nouns={nouns}
            reviewHref={stageHref(view.engagementId, stage.stageId)}
            onFund={onFund}
            isFunding={isFunding}
            isLast={index === view.stages.length - 1}
          />
        ))}
      </View>
    </View>
  );
}

const ROW_STAGE_CLASS: Record<string, { circle: string; ink: string }> = {
  PENDING: { circle: "border-line bg-surface", ink: COLOR_TOKENS.textMuted },
  IN_PROGRESS: { circle: "border-action-line bg-action-surface", ink: COLOR_TOKENS.actionActive },
  CORRECTION_REQUESTED: { circle: "border-action-line bg-action-surface", ink: COLOR_TOKENS.actionActive },
  AWAITING_REVIEW: { circle: "border-warning-line bg-warning-surface", ink: COLOR_TOKENS.warningText },
  APPROVED: { circle: "border-success-line bg-success-surface", ink: COLOR_TOKENS.success },
  RELEASED: { circle: "border-success-line bg-success-surface", ink: COLOR_TOKENS.success },
  DISPUTED: { circle: "border-danger-line bg-danger-surface", ink: COLOR_TOKENS.danger },
  CANCELLED: { circle: "border-line bg-surface-sunken", ink: COLOR_TOKENS.textMuted },
};

function StageRow({
  stage,
  mode,
  nouns,
  reviewHref,
  onFund,
  isFunding,
  isLast,
}: {
  stage: StageView;
  mode: EngagementView["mode"];
  nouns: ModeNouns;
  reviewHref: string;
  onFund: (stageId: string) => void;
  isFunding: boolean;
  isLast: boolean;
}) {
  const kindCopy = stageKindCopy(stage.kind, nouns);
  const isMaterial = stage.kind === "material_advance";
  const tone = ROW_STAGE_CLASS[stage.status] ?? ROW_STAGE_CLASS.PENDING;

  return (
    <View className="relative pl-11">
      {isLast ? null : <View className="absolute bottom-[-12px] left-[18px] top-9 w-px bg-line" />}
      {/* ring-4 ring-canvas around the circle */}
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        className="absolute left-[-4px] top-2 rounded-full bg-canvas p-1"
      >
        <View className={`size-9 items-center justify-center rounded-full border-2 ${tone.circle}`}>
          <StageGlyph status={stage.status} color={tone.ink} />
        </View>
      </View>
      <View className="overflow-hidden rounded-card border border-line bg-surface">
        <View className="p-4">
          <View className="flex-row items-start justify-between gap-3">
            <View className="min-w-0 flex-1">
              <Text className="font-extrabold text-text">{stage.label}</Text>
              {stage.scheduledOn !== null ? (
                <Text className="mt-0.5 text-sm text-text-secondary">{stage.scheduledOn}</Text>
              ) : null}
              <View className="mt-1 flex-row flex-wrap items-center gap-2">
                <StageStatusBadge status={stage.status} />
                <StageKindBadge kind={stage.kind} nouns={nouns} />
              </View>
            </View>
            <Text className="shrink-0 text-lg font-extrabold text-text">{stage.amountLabel}</Text>
          </View>

          {stage.status !== "PENDING" ? (
            <View className="mt-4">
              <Link href={reviewHref as never} asChild>
                <Pressable
                  accessibilityRole="link"
                  className={buttonStyles({ variant: stage.canApprove ? "primary" : "outline", className: "w-full" })}
                >
                  <Text className={`text-sm font-semibold ${stage.canApprove ? "text-action-text" : "text-text"}`}>
                    {stage.canApprove
                      ? isMaterial
                        ? "Check the materials"
                        : "Check the work"
                      : isMaterial
                        ? "See this materials payment"
                        : `See this ${nouns.stage}`}
                  </Text>
                </Pressable>
              </Link>
            </View>
          ) : null}

          {stage.clock === "auto_approves" && stage.autoApprovalDeadlineLabel !== null ? (
            <Text className="mt-2 text-sm leading-6 text-warning-text">
              Approved automatically on {stage.autoApprovalDeadlineLabel} if you do
              not decide.
            </Text>
          ) : stage.clock === "no_deadline" ? (
            <Text className="mt-2 text-sm leading-6 text-text-secondary">
              No deadline is set, so nothing is approved automatically.
            </Text>
          ) : null}

          {stage.status === "CANCELLED" ? (
            <Text className="mt-3 text-sm leading-6 text-text-secondary">
              {isMaterial
                ? "These materials are no longer part of this project. What was already spent on them is shown above."
                : `This ${nouns.stage} is no longer part of this project and nobody is working on it. Nothing more will be asked of you for it.`}
            </Text>
          ) : mode !== "managed" ? null : stage.isFundingPending ? (
            <Text accessibilityLiveRegion="polite" className="mt-3 text-sm leading-6 text-text-secondary">
              We are confirming your payment for this stage. Your bank or UPI app
              tells us the outcome and that can take a few minutes — do not pay again.
            </Text>
          ) : stage.fundingState === "FUNDED" ? (
            <StageMoneyDetails
              summary="Funded"
              detail={isMaterial ? "The professional buys the agreed materials with this money." : "This money is held until you approve the work."}
            />
          ) : stage.isNextToFund && stage.kind === "unknown" ? (
            // Fail closed: this app cannot name what the money is for, so it does not collect it.
            <StageMoneyDetails summary="Why payment is unavailable" detail={kindCopy.fundingPurpose} />
          ) : stage.isNextToFund ? (
            <View className="mt-3">
              <Button
                onPress={() => onFund(stage.stageId)}
                loading={isFunding}
                loadingLabel="Starting your payment"
                className="w-full"
              >
                {isMaterial ? `Pay for these materials — ${stage.amountLabel}` : `Fund this stage — ${stage.amountLabel}`}
              </Button>
              <StageMoneyDetails summary="What this payment covers" detail={kindCopy.fundingPurpose} />
            </View>
          ) : stage.fundingState === "REQUIRED" ? (
            <StageMoneyDetails
              summary="Payment comes later"
              detail={isMaterial ? "You will be asked for this after the earlier work is done." : "You will be asked for this after the previous stage is done."}
            />
          ) : null}
        </View>
      </View>
    </View>
  );
}

function StageMoneyDetails({ summary, detail }: { summary: string; detail: string }) {
  const [open, setOpen] = useState(false);
  return (
    <View className="mt-3 border-t border-line pt-1">
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((current) => !current)}
        className="min-h-11 flex-row items-center gap-2 py-2"
      >
        <Text className="text-sm font-bold text-text">{summary}</Text>
        <Chevron open={open} />
      </Pressable>
      {open ? <Text className="pb-2 text-sm font-medium leading-6 text-text-secondary">{detail}</Text> : null}
    </View>
  );
}

/**
 * Funding one stage: the amount, the consequence, and one press. Capture is confirmed only by the
 * provider's webhook, so once Checkout closes the dialog says the charge is with the provider.
 */
function FundStageDialog({
  engagementId,
  stage,
  nouns,
  onClose,
}: {
  engagementId: string;
  stage: StageView;
  nouns: ModeNouns;
  onClose: () => void;
}) {
  const fund = useFundStage();
  const completeOrOpenCheckout = useCompleteOrOpenCheckout();
  const [settled, setSettled] = useState<"awaiting-provider" | null>(null);
  const [handoffError, setHandoffError] = useState<unknown>(null);
  const [isHandingOff, setIsHandingOff] = useState(false);
  const reference: PaymentReference | null =
    settled === null ? { kind: "STAGE", reference_id: stage.stageId } : null;
  const box = usePaymentBox(getApiClient(), reference);
  const toPay = box.preview?.to_pay_paise ?? null;

  const isWorking = fund.isPending || isHandingOff;
  const failure = fund.error ?? handoffError;

  async function pay() {
    // `useFundStage` keys its idempotency on the stage, so a second press returns the same attempt.
    const funding = box.funding;
    if (funding === null) return;
    setHandoffError(null);
    let checkout;
    try {
      checkout = await fund.mutateAsync({ engagementId, stageId: stage.stageId, funding });
    } catch (error) {
      // The dialog shows `fund.error`.
      if (isPaymentPreviewChanged(error)) void box.refresh();
      return;
    }

    const attemptId = checkout?.payment_attempt_id ?? null;
    if (attemptId === null) {
      setSettled("awaiting-provider");
      return;
    }

    setIsHandingOff(true);
    try {
      await completeOrOpenCheckout(String(attemptId));
      // Checkout closed. Capture only comes from the webhook — never from the widget callback.
      setSettled("awaiting-provider");
    } catch (error) {
      setHandoffError(error);
    } finally {
      setIsHandingOff(false);
    }
  }

  return (
    <Dialog
      // Hidden while Checkout is on screen: a second modal cannot sit over the payment sheet.
      open={!isHandingOff}
      onOpenChange={(next) => {
        if (!next && !isWorking) onClose();
      }}
      title={`Fund this ${nouns.stage}?`}
      description={`${stage.label} — the professional is told to start once this clears.`}
      footer={
        settled !== null ? (
          <Button onPress={onClose}>Done</Button>
        ) : (
          <>
            <Button variant="ghost" onPress={onClose} disabled={isWorking}>
              Cancel
            </Button>
            <Button
              loading={isWorking}
              loadingLabel="Taking payment"
              disabled={box.funding === null}
              onPress={() => void pay()}
            >
              {toPay === 0 ? "Confirm" : `Pay ${toPay === null ? stage.amountLabel : formatMoney(toPay)}`}
            </Button>
          </>
        )
      }
    >
      {settled === "awaiting-provider" ? (
        <Text accessibilityLiveRegion="polite" className="text-sm leading-6 text-text-secondary">
          The charge has been created and is with the payment provider. Your bank
          or UPI app tells us the outcome and that can take a few minutes — do
          not pay again.
        </Text>
      ) : (
        <ScrollView contentContainerClassName="gap-3">
          {reference ? <PayBox box={box} reference={reference} /> : null}
          <Text className="text-sm leading-6 text-text-secondary">
            This money is held against this {nouns.stage}. It reaches the
            professional only after you have seen the work and accepted it, and
            it comes back to you if this {nouns.stage} is never delivered.
          </Text>
          {isPaymentPreviewChanged(failure) ? (
            <AmountChangedNotice />
          ) : failure !== null && failure !== undefined ? (
            <Text accessibilityRole="alert" className="text-sm text-danger-text">
              {describeError(failure, "mutation").message}
            </Text>
          ) : null}
        </ScrollView>
      )}
    </Dialog>
  );
}
