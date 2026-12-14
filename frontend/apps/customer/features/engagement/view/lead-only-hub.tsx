"use client";

import { toRateTermsView } from "@/features/crew/adapters";
import { RateTermsSheet } from "@/features/crew/view/rate-terms-sheet";
import { toShiftDayView, type ShiftDayView } from "@/features/shift-day/adapters";
import { useShiftDay } from "@/features/shift-day/queries";
import { NotRightSheet } from "@/features/shift-day/view/not-right-sheet";
import { describeError, liveDayHeading, realDays } from "@vsolve/query";
import { Badge, EmptyState, ErrorState, Sheet, Skeleton, Timeline, TimelineEvent, buttonStyles } from "@vsolve/ui";
import { AlertTriangle, ArrowLeft, Check, History, MapPin, Phone, ChevronRight, Info } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { BookingSupport } from "@/features/support/view/booking-support";
import { CompletionRating } from "@/features/ratings/view/completion-rating";
import { bookCrewHref, engagementListHref } from "@/lib/routes";

import { toAmendmentsView, toEngagementEvents, type EngagementView, type StageView } from "../adapters";
import { leadOnlyHubPhase } from "../model/booking-record";
import { useEngagementAmendments, useEngagementEvents } from "../queries";
import { BookingProgress } from "./booking-progress";
import { BookingDetails } from "./booking-details";
import { CompletionPanel } from "./completion-panel";
import { DayChips } from "./day-chips";
import { EngagementStatusBadge, nounsFor } from "./engagement-status";
import { ProblemSheet } from "./problem-sheet";
import { Receipt } from "./receipt";
import { TodayCard } from "./today-card";
import { BookingAmendmentRequest } from "./booking-amendment-request";
import { PendingExtraSummary } from "./pending-extra-summary";

/**
 * The A3 booking hub — `/jobs/{id}` for `lead_only` engagements, screen 5.
 *
 * Everything the request-review, the money breakdown, the stage list and the
 * completion panel used to say for a workforce booking is said once here: a
 * header contact card, the day chips, one live `TodayCard` for whichever day
 * needs an answer, the money said once, the address, a Problem button, and
 * three links — Receipt, History, Rate & terms — at the bottom. The A5/managed
 * branch of `EngagementScreen` never reaches this component.
 */

export interface LeadOnlyHubProps {
  view: EngagementView;
  onRefresh: () => void;
}

export function LeadOnlyHub({ view, onRefresh }: LeadOnlyHubProps) {
  const amendmentsQuery = useEngagementAmendments(view.engagementId);
  const amendments = amendmentsQuery.data === undefined ? null : toAmendmentsView(amendmentsQuery.data);
  const [termsOpen, setTermsOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [problemOpen, setProblemOpen] = useState(false);
  const [notRightDay, setNotRightDay] = useState<ShiftDayView | null>(null);

  const days = realDays(view.stages);
  const phase = leadOnlyHubPhase(view.status);
  const isDone = phase === "done";
  const isCompleting = phase === "completion";
  const activeDay = isDone || isCompleting || view.status === "CANCELLED" ? null : firstUnsettledDay(view.stages);
  const terms = view.crewTerms === null ? null : toRateTermsView(view.crewTerms);
  const liveAmendment = amendments === null ? null : amendments.live;
  const pendingApproval = view.status !== "CANCELLED" && liveAmendment?.isDecidable === true ? liveAmendment : null;
  const requestDay = view.stages.find((stage) => stage.stageId === pendingApproval?.stageId);
  // "Today" is only said on the day itself — the server decides which day that is.
  const activeHeading =
    activeDay === null
      ? ""
      : liveDayHeading(activeDay.shiftSummary?.dayState ?? null, activeDay.scheduledOn, activeDay.label);

  return (
    <div className="mx-auto w-full max-w-[70rem] pb-2 sm:pb-8">
      <HubHeader view={view} />

      <div className="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,1.42fr)_minmax(20rem,1fr)] lg:gap-5">
        <div className="min-w-0 space-y-4">
          {pendingApproval !== null ? <BookingAmendmentRequest engagementId={view.engagementId} amendment={pendingApproval} rates={view.crewTerms?.addOnRates} dayLabel={requestDay === undefined ? undefined : [requestDay.label, requestDay.scheduledOn].filter(Boolean).join(" · ")} onDone={onRefresh} /> : null}
          {isCompleting ? (
            <CompletionPanel engagement={view} project={null} nouns={nounsFor(view.mode)} onDone={onRefresh} onReportProblem={() => setProblemOpen(true)} embedded />
          ) : (
            <section aria-label={activeHeading || "Booking update"} className="rounded-2xl border border-[#f1d7bc] bg-linear-to-br from-[#fffbf5] to-surface p-4 sm:p-6 has-[[data-completed]]:border-success-line has-[[data-completed]]:from-[#f4fcf7] has-[[data-arrival-update]]:border-success-line has-[[data-arrival-update]]:from-[#f4fcf7] [&>[data-slot=today-card]]:border-0 [&>[data-slot=today-card]]:bg-transparent [&>[data-slot=today-card]]:p-0">
              {view.status === "CANCELLED" ? (
                <h2 className="text-lg font-semibold">Booking cancelled</h2>
              ) : isDone ? (
                <DoneCard view={view} />
              ) : activeDay !== null ? (
                <>
                  <p className="mb-3 text-xs font-medium text-text-secondary">{activeHeading}</p>
                  <TodayCard key={activeDay.stageId} engagementId={view.engagementId} requirementId={view.requirementId} day={activeDay} pendingAmendment={null} onDone={onRefresh} onNotRight={setNotRightDay} />
                </>
              ) : <EmptyState title="Nothing to do right now" compact description="Check the days below for what is next." />}
            </section>
          )}

          {days.length > 0 || view.siteAddress !== null ? (
            <section aria-label="Schedule and location" className="rounded-2xl border border-line bg-surface p-4 sm:p-6">
              {days.length > 0 ? (
                <div>
                  <div className="mb-4 flex items-center justify-between gap-3">
                    <h2 className="text-sm font-semibold text-text">Work schedule</h2>
                    <span className="rounded bg-surface-sunken px-2 py-1 text-[11px] text-text-secondary">{days.length} {days.length === 1 ? "day" : "days"}</span>
                  </div>
                  <DayChips engagementId={view.engagementId} days={view.stages} layout="rows" />
                </div>
              ) : null}
              {view.siteAddress !== null ? (
                <div className={`flex items-start gap-3 ${days.length > 0 ? "mt-4 border-t border-line pt-4" : ""}`}>
                  <MapPin className="mt-0.5 size-4 shrink-0 text-text-muted" aria-hidden />
                  <div className="min-w-0">
                    <h2 className="text-sm font-semibold text-text">Work location</h2>
                    <p className="mt-1 break-words text-sm text-text-secondary">{[view.siteAddress.locality, view.siteAddress.city].filter(Boolean).join(", ") || view.siteAddress.summary}</p>
                    {(view.siteAddress.locality || view.siteAddress.city) ? (
                      <BookingDetails className="group">
                        <summary className="flex min-h-11 cursor-pointer items-center rounded text-xs font-semibold text-text-link focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus-ring">
                          <span className="group-open:hidden">View full address</span>
                          <span className="hidden group-open:inline">Show less</span>
                        </summary>
                        <p className="break-words text-sm leading-6 text-text-secondary">{view.siteAddress.summary}</p>
                      </BookingDetails>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </section>
          ) : null}



          {isDone ? <CompletionRating subject="engagement" id={view.engagementId} isComplete={isDone} /> : null}
        </div>

        <aside className="min-w-0 space-y-4" aria-label="Booking information">
          <div className="rounded-2xl border border-line bg-surface p-4 sm:p-6">
            {view.accessReceipt !== null ? (
              <Receipt engagementId={view.engagementId} variant="inline" pendingAmendment={pendingApproval} />
            ) : terms !== null ? (
              <p className="text-sm text-text-secondary">{terms.leadDayReceiptLabel} a day to the crew</p>
            ) : <p className="text-sm text-text-secondary">Payment details will appear here when available.</p>}
            {view.accessReceipt === null ? <PendingExtraSummary amendment={pendingApproval} /> : null}
            <nav aria-label="Booking records" className="border-t border-line">
              <button type="button" onClick={() => setHistoryOpen(true)} className={recordRow}>
                <History className="size-4" aria-hidden /> Booking history
                <ChevronRight className="ml-auto size-4" aria-hidden />
              </button>
              {terms !== null ? (
                <>
                  <button type="button" onClick={() => setTermsOpen(true)} className={recordRow}>
                    <Info className="size-4" aria-hidden /> Rates &amp; terms
                    <ChevronRight className="ml-auto size-4" aria-hidden />
                  </button>
                  <RateTermsSheet terms={terms} open={termsOpen} onOpenChange={setTermsOpen} />
                </>
              ) : null}
            </nav>
          </div>
          <div className="rounded-2xl border border-line bg-surface px-4 sm:px-6">
            <BookingSupport reference={view.engagementId} variant="booking" embedded />
            <button type="button" onClick={() => setProblemOpen(true)} className={recordRow + " min-h-12 border-t border-line"}>
              <AlertTriangle className="size-4 text-warning-text" aria-hidden /> Report a problem
              <ChevronRight className="ml-auto size-4" aria-hidden />
            </button>
          </div>
        </aside>
      </div>

      <HistorySheet
        engagementId={view.engagementId}
        open={historyOpen}
        onOpenChange={setHistoryOpen}
      />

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
    </div>
  );
}

/**
 * The picked day's own `useShiftDay` read, refetched fresh for the sheet so a
 * confirm elsewhere while the sheet is open never disputes a stale count.
 */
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

function firstUnsettledDay(stages: readonly StageView[]): StageView | null {
  const ordered = stages.filter((stage) => stage.status !== "CANCELLED").sort((left, right) => left.position - right.position);
  const open = ordered.find((stage) => {
    const chipState = stage.shiftSummary?.chip.state ?? null;
    return chipState !== "paid";
  });
  return open ?? ordered[ordered.length - 1] ?? null;
}

const recordRow = "flex min-h-11 w-full items-center gap-3 text-left text-sm font-medium text-text hover:text-text-link focus-visible:outline-2 focus-visible:outline-focus-ring";

function HubHeader({ view }: { view: EngagementView }) {
  return (
    <header>
      <Link href={engagementListHref("lead_only")} className="mb-3 inline-flex min-h-8 items-center gap-1.5 rounded text-xs text-text-secondary hover:text-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring">
        <ArrowLeft className="size-3.5" aria-hidden /> All bookings
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <h1 className="min-w-0 break-words text-2xl font-semibold leading-tight tracking-tight text-text sm:text-[1.9375rem]">{view.serviceName ?? "Your booking"}</h1>
          <div className="flex min-h-[1.875rem] items-center justify-end sm:min-h-[2.4375rem]">
            {view.status === "COMPLETING" ? <Badge tone="warning">Final review</Badge> :
              view.status === "DISPUTED" ? <Badge tone="danger">Under review</Badge> :
              <EngagementStatusBadge status={view.status} />}
          </div>
          <p className="w-full min-w-0 break-words text-[11px] leading-5 text-text-muted sm:text-xs sm:text-text-secondary">
            VSH-{view.engagementId.split("-")[0]?.toUpperCase()}
            {realDays(view.stages)[0]?.scheduledOn ? <span> &middot; {realDays(view.stages)[0]?.scheduledOn}</span> : null}
          </p>
      </div>

      <BookingProgress status={view.status} />
      {view.partnerContact !== null ? (
        <div className="mt-4 flex items-center justify-between gap-3 rounded-2xl border border-line bg-surface px-3 py-3 sm:px-5">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-full bg-[#edf3fd] text-sm font-bold text-[#082962]">
              {view.partnerContact.name.trim().split(/\s+/).slice(0, 2).map((word) => word[0]).join("").toUpperCase()}
            </span>
            <BookingDetails className="min-w-0 flex-1 group">
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1 rounded text-sm font-semibold text-text focus-visible:outline-2 focus-visible:outline-focus-ring [&::-webkit-details-marker]:hidden">
                Supervisor
                <ChevronRight aria-hidden className="size-4 shrink-0 transition-transform group-open:rotate-90" />
              </summary>
              <p className="break-words text-sm font-semibold text-text">{view.partnerContact.name}</p>
              {view.partnerContact.phone ? <p className="mt-0.5 break-words text-xs text-text-secondary">{view.partnerContact.phone}</p> : null}
            </BookingDetails>
          </div>
          {view.partnerContact.phone !== "" ? (
            <a href={view.partnerContact.telHref} className={buttonStyles({ variant: "outline", size: "sm", className: "min-h-11 min-w-11 shrink-0 gap-2 px-3 sm:px-4" })}>
              <Phone className="size-4" aria-hidden /><span className="sr-only sm:not-sr-only">Call supervisor</span>
            </a>
          ) : null}
        </div>
      ) : view.contactReleasedAt !== null ? (
        <p className="mt-2 text-sm text-text-secondary">You can contact each other from {view.contactReleasedAt}.</p>
      ) : null}
    </header>
  );
}

function DoneCard({ view }: { view: EngagementView }) {
  return (
    <section data-completed>
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-success-surface text-success-text"><Check className="size-5" aria-hidden /></span>
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-text">Booking completed</h2>
          <p className="mt-1 text-sm leading-6 text-text-secondary">Your work with {view.partnerContact?.name ?? "the crew"} is complete.</p>
        </div>
      </div>
      {view.serviceSlug !== null ? (
        <div className="mt-5">
          <Link href={bookCrewHref(view.serviceSlug)} className={buttonStyles({ className: "min-h-11" })}>
            Book this crew again
          </Link>
        </div>
      ) : null}
    </section>
  );
}

/**
 * The "History" link's sheet — every event on this booking, in one
 * chronological record. Same read and the same honesty rule
 * `EngagementTimeline` states: nothing here is synthesised, and a failed read
 * says so rather than guessing.
 */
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
        <div aria-busy="true" aria-live="polite">
          <span className="sr-only">Loading the record</span>
          <Skeleton className="h-32 w-full" />
        </div>
      ) : events === null ? (
        (() => {
          const presentation = describeError(query.error, "read");
          return (
            <ErrorState
              title={presentation.title}
              message={presentation.message}
              severity={presentation.severity}
              actionLabel="Try again"
              onAction={() => void query.refetch()}
              reference={presentation.reference}
              inline
            />
          );
        })()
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
              {event.transition !== null ? event.transition : null}
            </TimelineEvent>
          ))}
        </Timeline>
      )}
    </Sheet>
  );
}
