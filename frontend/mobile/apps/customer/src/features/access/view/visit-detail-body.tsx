// Ported from frontend/apps/customer/features/access/view/visit-detail-body.tsx
import {
  Badge,
  Button,
  ConfirmAction,
  Disclosure,
  Skeleton,
  Text,
  Timeline,
  TimelineEvent,
  buttonStyles,
} from "@vsolve/mobile-ui";
import { canReadFullEstimates } from "@vsolve/query/native";
import { Link } from "expo-router";
import { useState, type ReactNode } from "react";
import { Pressable, View } from "react-native";

import { toQuoteListView, type QuoteCardView } from "@/features/quotes/adapters";
import { useCustomerQuotes } from "@/features/quotes/queries";
import { requestEstimateHref, requestQuotesHref } from "@/lib/routes";

import { calendarDay, formatVisitSlot, type VisitSlotRow } from "../adapters";
import {
  useIssueVisitArrivalCode,
  useReportVendorNoShow,
  useVisitArrivalCode,
  useVisitPlan,
} from "../queries";
import { AccessRefusal } from "./access-refusal";
import { ArrivalCodePanel } from "./arrival-code-panel";
import { VendorIdentity } from "./vendor-identity";
import { SlotMoneyLine, slotMoneySummary } from "./visit-money";

/**
 * The visit record itself — who, when, what happens next, the money — shared by the visit's
 * own page and the request page's one-visit layout so the two cannot drift. Arrival and the
 * no-show command live in `VisitDetailAside`.
 */
export interface VisitChargeSummary {
  amountLabel: string;
}

export interface VisitDetailPrimaryProps {
  row: VisitSlotRow;
  planSize: number;
  requirementId: string;
  supportAction?: ReactNode;
  /** Paid status and amount, shown on the request when this is the only visit. */
  chargeSummary?: VisitChargeSummary | null;
}

export function VisitDetailPrimary({
  row,
  planSize,
  requirementId,
  supportAction,
  chargeSummary = null,
}: VisitDetailPrimaryProps) {
  const planQuery = useVisitPlan(requirementId);
  const mayReadEstimates = planQuery.data !== undefined && canReadFullEstimates(planQuery.data);
  const estimatesQuery = useCustomerQuotes(requirementId, mayReadEstimates);
  const estimate =
    !mayReadEstimates || row.visitId === null || estimatesQuery.data === undefined
      ? null
      : (toQuoteListView(estimatesQuery.data).cards.find(
          (card) => card.siteVisitId === row.visitId,
        ) ?? null);

  if (row.state === "completed") {
    return (
      <View className="gap-3">
        {estimate ? (
          <VisitEstimateSummary estimate={estimate} href={requestEstimateHref(requirementId, estimate.proposalId, estimate.siteVisitId)} />
        ) : mayReadEstimates && estimatesQuery.isPending ? (
          <Skeleton className="h-40 w-full" />
        ) : mayReadEstimates && estimatesQuery.error ? (
          <AccessRefusal error={estimatesQuery.error} attempting="read the estimate from this visit"
            supportAction={supportAction} onRetry={() => void estimatesQuery.refetch()} inline={false} />
        ) : null}
        <Disclosure key={estimate ? "received" : "waiting"} summary="Site visit" hint="Completed" defaultOpen={!estimate}
          className="rounded-card border border-line bg-surface px-4 py-1">
          <View className="gap-3 pb-3">
            {row.vendor ? <VendorIdentity vendor={row.vendor} size="lg" /> : null}
            {estimate ? (
              <Timeline label="Site visit">
                <TimelineEvent title="Visit confirmed" timestamp={formatVisitSlot(row.scheduledFor, row.timeZone) ?? ""} tone="success" />
                <TimelineEvent title="Site visit completed" timestamp="" tone="success" />
                <TimelineEvent title="Estimate received" timestamp={`Revision ${estimate.revision}`} tone="success" />
              </Timeline>
            ) : <VisitProgress row={row} requirementId={requirementId} />}
            <Text className="text-sm text-text-secondary">{slotMoneySummary(row)}</Text>
            <SlotMoneyLine row={row} />
          </View>
        </Disclosure>
      </View>
    );
  }

  return (
    <View className="min-w-0 gap-4">
      <VisitHeader row={row} planSize={planSize} chargeSummary={chargeSummary} />

      {row.vendor !== null ? (
        <View className="rounded-card border border-line bg-surface p-4">
          <Text accessibilityRole="header" className="text-sm font-semibold text-text">
            Who is coming
          </Text>
          <VendorIdentity vendor={row.vendor} size="lg" className="mt-3" />
          <Text className="mt-3 text-sm leading-6 text-text-secondary">
            You can reach them through us until the work is agreed. We pass messages on the same
            day.
          </Text>
        </View>
      ) : null}

      <VisitProgress row={row} requirementId={requirementId} />

      {estimate ? (
        <VisitEstimateSummary estimate={estimate} href={requestEstimateHref(requirementId, estimate.proposalId, estimate.siteVisitId)} />
      ) : null}
      <VisitMoneyCard row={row} />
    </View>
  );
}

export interface VisitDetailAsideProps {
  row: VisitSlotRow;
  requirementId: string;
  supportAction?: ReactNode;
}

export function VisitDetailAside({ row, requirementId, supportAction }: VisitDetailAsideProps) {
  const siteVisitId = row.visitId;
  const noShow = useReportVendorNoShow();
  const issueCode = useIssueVisitArrivalCode();
  const codeQuery = useVisitArrivalCode(
    siteVisitId,
    row.state === "scheduled" || row.state === "in_progress",
  );

  return (
    <>
      <ArrivalCodePanel
        code={codeQuery.data ?? null}
        isLoading={codeQuery.isPending && codeQuery.fetchStatus !== "idle"}
        onIssue={() => {
          if (siteVisitId === null) return;
          issueCode.mutate({ siteVisitId });
        }}
        isIssuing={issueCode.isPending}
        issueError={issueCode.error}
        supportAction={supportAction}
      />

      <VisitCommands
        row={row}
        onReportNoShow={(visitId) =>
          noShow.mutate({
            siteVisitId: visitId,
            requirementId,
            reasonCode: "VENDOR_DID_NOT_ARRIVE",
          })
        }
        isPending={noShow.isPending}
      />

      <AccessRefusal error={noShow.error} attempting="update this visit" supportAction={supportAction} />
    </>
  );
}

/** The estimate produced by this visit, matched through `proposal.site_visit.id`. */
function VisitEstimateSummary({ estimate, href }: { estimate: QuoteCardView; href: string }) {
  return (
    <View className="gap-2 rounded-card border border-line bg-surface p-4">
      <Text className="text-sm font-medium text-success-text">Estimate ready</Text>
      <View className="flex-row flex-wrap items-center gap-2">
        <Text accessibilityRole="header" className="max-w-full text-base font-medium text-text">
          {estimate.vendorName ?? "This professional"}
        </Text>
        {estimate.isVerified ? <Badge tone="success">Verified</Badge> : null}
      </View>
      <Text className="text-2xl font-semibold tabular-nums text-text">{estimate.payableLabel}</Text>
      {estimate.completionDays !== null ? (
        <Text className="text-sm text-text-secondary">{estimate.completionDays} working {estimate.completionDays === 1 ? "day" : "days"}</Text>
      ) : null}
      <Link href={href as never} asChild>
        <Pressable accessibilityRole="button" className={buttonStyles({ variant: "primary", className: "mt-2" })}>
          <Text className="shrink text-center text-sm font-medium text-action-text">View estimate</Text>
        </Pressable>
      </Link>
    </View>
  );
}

const STATE_BADGE: Record<
  VisitSlotRow["state"],
  { label: string; tone: "neutral" | "info" | "success" | "warning" | "danger" }
> = {
  awaiting: { label: "Waiting for a professional", tone: "neutral" },
  unmatched: { label: "No professional found", tone: "warning" },
  dropped: { label: "Dropped", tone: "neutral" },
  held: { label: "Holding a time for you", tone: "warning" },
  scheduled: { label: "Confirmed", tone: "success" },
  in_progress: { label: "On site", tone: "info" },
  completed: { label: "Visited", tone: "success" },
  cancelled: { label: "Cancelled", tone: "neutral" },
  vendor_no_show: { label: "They did not come", tone: "danger" },
  customer_no_show: { label: "Nobody was on site", tone: "warning" },
};

function VisitHeader({
  row,
  planSize,
  chargeSummary,
}: {
  row: VisitSlotRow;
  planSize: number;
  chargeSummary: VisitChargeSummary | null;
}) {
  const badge = STATE_BADGE[row.state] ?? STATE_BADGE.awaiting;
  const when = formatVisitSlot(row.scheduledFor, row.timeZone);
  const day = calendarDay(row.scheduledFor, row.timeZone);

  return (
    <View className="flex-row flex-wrap items-center gap-3 rounded-card border border-line bg-surface p-4 shadow-sm">
      {day === null ? null : (
        <View className="min-h-14 min-w-14 max-w-full px-1 py-1 items-center justify-center rounded-control bg-action-secondary">
          <Text className="text-xs font-medium uppercase tracking-[1px] text-action-secondary-text opacity-75">
            {day.weekday}
          </Text>
          <Text className="text-2xl font-semibold leading-none text-action-secondary-text">
            {day.dayOfMonth}
          </Text>
          <Text className="text-xs font-medium uppercase tracking-[0.6px] text-action-secondary-text opacity-75">
            {day.month}
          </Text>
        </View>
      )}

      <View className="min-w-0 grow basis-36 gap-1">
        <Text accessibilityRole="header" className="text-lg font-semibold tracking-tight text-text">
          {when ?? "No time confirmed yet"}
        </Text>
        <View className="flex-row flex-wrap items-center gap-2">
          <Text className="text-sm font-medium text-text-secondary">
            {`Visit ${row.position} of ${planSize}`}
          </Text>
          {chargeSummary !== null ? <Badge tone={badge.tone}>{badge.label}</Badge> : null}
        </View>
      </View>

      {chargeSummary !== null ? (
        <View className="max-w-full gap-1">
          <View className="flex-row flex-wrap items-center gap-2">
            <Text className="text-xs font-medium text-text-secondary">Status</Text>
            <Badge tone="success">Paid</Badge>
          </View>
          <Text className="mt-1 text-sm text-text-secondary">
            Amount <Text className="font-semibold text-text">{chargeSummary.amountLabel}</Text>
          </Text>
        </View>
      ) : (
        <Badge tone={badge.tone}>{badge.label}</Badge>
      )}
    </View>
  );
}

function VisitProgress({ row, requirementId }: { row: VisitSlotRow; requirementId: string }) {
  const reached = (states: VisitSlotRow["state"][]) => states.includes(row.state);
  const when = formatVisitSlot(row.scheduledFor, row.timeZone);

  return (
    <View className="rounded-card border border-line bg-surface p-4">
      <Text accessibilityRole="header" className="text-sm font-semibold text-text">
        What happens
      </Text>
      <Timeline label="This visit, step by step" className="mt-3">
        <TimelineEvent
          title="A professional took this slot"
          timestamp={row.vendor === null ? "Not yet" : "Confirmed"}
          actor={row.vendor?.displayName}
          tone={row.vendor === null ? "neutral" : "success"}
        />
        <TimelineEvent
          title="They arrive and you share your code"
          timestamp={when ?? "Not scheduled yet"}
          tone={reached(["in_progress", "completed"]) ? "success" : "neutral"}
        />
        <TimelineEvent
          title="They finish looking and leave"
          timestamp={row.state === "completed" ? "Done" : "After they have seen the work"}
          tone={row.state === "completed" ? "success" : "neutral"}
        />
        <TimelineEvent
          title="Their written estimate reaches you"
          timestamp={
            row.estimateDueAt === null
              ? "After the visit"
              : `By ${formatVisitSlot(row.estimateDueAt, row.timeZone) ?? "after the visit"}`
          }
          tone="neutral"
        >
          {row.state === "completed" ? (
            <Link href={requestQuotesHref(requirementId) as never} asChild>
              <Pressable accessibilityRole="link">
                <Text className="text-sm font-medium text-text-link">Read the estimates</Text>
              </Pressable>
            </Link>
          ) : (
            <Text className="text-sm text-text-secondary">
              If it does not arrive, this visit refunds its share or we send somebody else, free.
            </Text>
          )}
        </TimelineEvent>
      </Timeline>
    </View>
  );
}

function VisitCommands({
  row,
  onReportNoShow,
  isPending,
}: {
  row: VisitSlotRow;
  onReportNoShow: (visitId: string) => void;
  isPending: boolean;
}) {
  const [reporting, setReporting] = useState(false);
  const visitId = row.visitId;
  if (visitId === null || !row.canReportNoShow) return null;

  return (
    <View className="items-start gap-2">
      <Button variant="ghost" onPress={() => setReporting(true)}>
        They did not turn up
      </Button>
      <ConfirmAction
        open={reporting}
        onOpenChange={setReporting}
        title="Tell us they did not come?"
        consequence="This visit will not cost you anything, and we will either refund its share of the plan or send another professional free. It also counts against them, so only do this if nobody turned up."
        confirmLabel="Yes, nobody came"
        pending={isPending}
        onConfirm={() => {
          setReporting(false);
          onReportNoShow(visitId);
        }}
      />
    </View>
  );
}

function VisitMoneyCard({ row }: { row: VisitSlotRow }) {
  return (
    <View className="gap-3 rounded-card border border-line bg-surface p-4 shadow-sm">
      <View className="relative self-start overflow-hidden rounded-plate border border-line bg-canvas py-3 pl-5 pr-4">
        <View className="absolute bottom-0 left-0 top-0 w-1 bg-line-strong" />
        <Text className="text-xs font-medium uppercase tracking-[0.9px] text-text-secondary">
          Held for this visit
        </Text>
        <Text className="mt-0.5 text-2xl font-semibold leading-none tabular-nums text-text">
          {row.money.amountLabel}
        </Text>
      </View>
      <View className="min-w-0">
        <Text className="text-sm font-semibold leading-6 text-text">{slotMoneySummary(row)}</Text>
        <Disclosure summary="What happens to this money" className="mt-1.5">
          <SlotMoneyLine row={row} />
        </Disclosure>
      </View>
    </View>
  );
}
