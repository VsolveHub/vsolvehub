// Ported from frontend/apps/customer/features/access/view/visit-tracker.tsx (its phone layout:
// the `main` slot with the plan rail embedded, as the website draws it below `lg`).
import { COLOR_TOKENS,
  Badge,
  Button,
  Disclosure,
  EmptyState,
  ErrorState,
  Skeleton,
  Text,
  buttonStyles } from "@vsolve/mobile-ui";
import { describeError, useServerCountdown, type VisitPlanPhase } from "@vsolve/query/native";
import { Link } from "expo-router";
import LottieView from "lottie-react-native";
import { useState, type ReactNode } from "react";
import { Pressable, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import searchAnimationData from "@/features/bookings/view/search-lottie.json";
import {
  findCustomerVisitSlot,
  readCustomerVisitSlotGrid,
} from "@/features/project-request/model/customer-visit-slots";
import { CustomerVisitSlotChooser } from "@/features/project-request/view/parts/customer-visit-slot-chooser";
import type { VendorTrustView } from "@/features/quotes/adapters";
import { VendorTrustLine } from "@/features/quotes/view/vendor-trust-line";

import { calendarDay, formatVisitSlot, type VisitSlotRow, type VisitTrackerView } from "../adapters";
import { useCustomerVisitSlotGrid, useDropVisitSlot, useReplaceVisitSlot } from "../queries";
import { AccessRefusal } from "./access-refusal";
import { VendorIdentity } from "./vendor-identity";
import { VisitDetailAside, VisitDetailPrimary } from "./visit-detail-body";

/**
 * The A5 tracker — one row per share, because the shares are the slots the Customer chose. A
 * slot nobody has taken yet is a row that says so and shows the refund it is owed. Every amount
 * is the server's; identity appears only where a vendor has confirmed.
 */
export interface VisitTrackerProps {
  requirementId: string;
  /** The request is over, so nobody is being invited any more. */
  isClosed?: boolean;
  phase: VisitPlanPhase;
  tracker: VisitTrackerView | null;
  isLoading: boolean;
  readError: unknown;
  onRetryRead: () => void;
  onStartCheckout: () => void;
  checkoutAvailable: boolean;
  /** When the professional's hold on the held slot ends; null when nothing is held. */
  holdExpiresAt?: string | null;
  /** The server's chargeable amount after any carried credit. */
  checkoutPriceLabel: string | null;
  isStartingCheckout: boolean;
  checkoutError: unknown;
  canResumePayment: boolean;
  onResumePayment: () => void;
  /** Where the delivered estimates are read. */
  estimatesHref: string;
  /** Where one visit's own page lives. */
  visitHref: (visitId: string) => string;
  supportAction?: ReactNode;
  estimates?: readonly {
    proposalId: string;
    vendorName: string | null;
    priceLabel: string;
    href?: string;
    trust?: VendorTrustView;
    startLabel?: string | null;
    timelineLabel?: string | null;
  }[];
  planSwitcher?: ReactNode;
  brief?: ReactNode;
}

/** Token values for drawn glyphs, plus the website's own `orange-*` ring colours. */
const COLOR = {
  white: COLOR_TOKENS.white,
  actionText: COLOR_TOKENS.text,
  actionActive: COLOR_TOKENS.actionActive,
  warningText: COLOR_TOKENS.warningText,
  successText: COLOR_TOKENS.success,
  muted: COLOR_TOKENS.textMuted,
  warm400: "#a89f90",
} as const;

export function VisitTracker({
  requirementId,
  isClosed = false,
  phase,
  tracker,
  isLoading,
  readError,
  onRetryRead,
  checkoutAvailable,
  holdExpiresAt = null,
  checkoutPriceLabel,
  onStartCheckout,
  isStartingCheckout,
  checkoutError,
  canResumePayment,
  onResumePayment,
  estimatesHref,
  visitHref,
  supportAction,
  planSwitcher,
  brief,
  estimates = [],
}: VisitTrackerProps) {
  if (isLoading) {
    return (
      <View accessibilityLabel="Loading your site visits">
        <Skeleton className="h-32 w-full" />
      </View>
    );
  }

  if (readError !== null && readError !== undefined) {
    return (
      <AccessRefusal
        error={readError}
        attempting="see your site visits"
        supportAction={supportAction}
        onRetry={onRetryRead}
        inline={false}
      />
    );
  }

  // A closed request arranges no more visits: a slot the server never staffed is not "searching"
  // any more, even when its matching state has not been settled yet. Showing the search animation
  // there put "Matching in progress" under "This request was cancelled".
  const hasNoVisitToShow =
    tracker === null ||
    tracker.rows.length === 0 ||
    (isClosed && tracker.rows.every((row) => row.visitId === null));

  const isSearchingForProfessionals =
    !isClosed &&
    tracker !== null &&
    tracker.rows.length > 0 &&
    tracker.rows.every((row) => row.state === "awaiting") &&
    estimates.length === 0;

  if (isSearchingForProfessionals) {
    return <VendorSearchPanel tracker={tracker} />;
  }

  const planRail = (
    <VisitPlanRail
      embedded
      phase={phase}
      tracker={tracker}
      checkoutAvailable={checkoutAvailable}
      holdExpiresAt={holdExpiresAt}
      checkoutPriceLabel={checkoutPriceLabel}
      onStartCheckout={onStartCheckout}
      isStartingCheckout={isStartingCheckout}
      checkoutError={checkoutError}
      canResumePayment={canResumePayment}
      onResumePayment={onResumePayment}
      planSwitcher={planSwitcher}
      brief={brief}
    />
  );

  const invitedNote =
    tracker !== null && tracker.rows.some((row) => row.vendor === null) ? (
      <Text className="mt-2 text-sm leading-6 text-text-secondary">
        We do not show you who has been invited. Once somebody confirms a time we tell you their
        name and show you their photograph, because they are coming into your home — their phone
        number stays with us until you have agreed the work.
      </Text>
    ) : null;

  const bookedAlone = bookedSingleVisit(tracker);
  if (bookedAlone !== null && tracker !== null) {
    return (
      <View className="gap-4">
        <VisitDetailPrimary
          row={bookedAlone}
          planSize={tracker.planSize}
          requirementId={requirementId}
          supportAction={supportAction}
          chargeSummary={tracker.isCharged ? { amountLabel: bookedAlone.money.amountLabel } : null}
        />
        {bookedAlone.state === "completed" && tracker.isCharged ? (
          <Disclosure summary="Visit fee" hint={`${tracker.paidLabel ?? tracker.priceLabel} paid`}
            className="rounded-card border border-line bg-surface px-4 py-1">
            <View className="gap-3 pb-3">
              <PlanStatement phase={phase} tracker={tracker} />
              <Text className="text-sm text-text-secondary">The visit fee covers travel, the visit and the estimate. It is separate from the project price.</Text>
              {planSwitcher}
              {brief}
            </View>
          </Disclosure>
        ) : (
          <>
            <Disclosure summary="How these visits work">
              <PlanStatement phase={phase} tracker={tracker} />
              {invitedNote}
            </Disclosure>
            {planRail}
          </>
        )}
        <View className="gap-4">
          <VisitDetailAside row={bookedAlone} requirementId={requirementId} supportAction={supportAction} />
        </View>
      </View>
    );
  }

  return (
    <View className="overflow-hidden rounded-[10px] border border-line bg-surface shadow-sm">
      <View className="border-b border-line bg-canvas px-4 py-4">
        <View className="flex-row items-center justify-between gap-3">
          <View className="min-w-0 flex-1">
            <Text className="text-xs font-semibold uppercase text-text-muted">
              On-site estimate journey
            </Text>
            <Text accessibilityRole="header" className="mt-1 text-xl font-semibold leading-tight text-text">
              See every visit at a glance
            </Text>
          </View>
          {tracker?.isCharged ? <Badge tone="success">Paid</Badge> : null}
        </View>
        {!hasNoVisitToShow && tracker !== null ? (
          <VisitJourney tracker={tracker} visitHref={visitHref} />
        ) : null}
      </View>

      <View className="p-4">
        {hasNoVisitToShow || tracker === null ? (
          <EmptyState
            compact
            title="No visits yet"
            description={
              isClosed
                ? "This request is closed, so no visits will be arranged."
                : "We are inviting professionals who cover this work. Each one that accepts confirms a time here."
            }
          />
        ) : (
          <View className="gap-3">
            {tracker.rows.map((row) => (
              <VisitRow
                key={row.id}
                row={row}
                planSize={tracker.planSize}
                isCharged={tracker.isCharged}
                visitHref={visitHref}
                requirementId={requirementId}
                siblingStarts={tracker.rows
                  .filter((other) => other.id !== row.id && other.scheduledFor !== null)
                  .map((other) => other.scheduledFor as string)}
              />
            ))}
          </View>
        )}

        {estimates.length > 0 ? (
          <View className="mt-5 rounded-[10px] border border-line bg-canvas p-3">
            <Text accessibilityRole="header" className="text-xs font-medium uppercase text-text-secondary">
              {estimates.length === 1 ? "The estimate so far" : "The estimates so far"}
            </Text>
            <View className="mt-2 gap-1.5">
              {estimates.map((estimate, index) => (
                <Link key={estimate.proposalId} href={(estimate.href ?? estimatesHref) as never} asChild>
                  <Pressable
                    accessibilityRole="link"
                    accessibilityHint="Read this estimate in full"
                    className="flex-row items-center gap-3 rounded-control border border-line bg-surface px-3 py-2.5 active:bg-surface-hover"
                  >
                    <View className="min-w-0 flex-1">
                      <Text className="text-sm font-semibold text-text">
                        {estimate.vendorName ?? `Estimate ${index + 1}`}
                      </Text>
                      {estimate.trust !== undefined ? <VendorTrustLine trust={estimate.trust} /> : null}
                      {estimate.startLabel || estimate.timelineLabel ? (
                        <Text className="text-xs text-text-secondary">
                          {[
                            estimate.startLabel ? `Pay ${estimate.startLabel} to start` : null,
                            estimate.timelineLabel ?? null,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </Text>
                      ) : null}
                    </View>
                    <Text className="shrink-0 text-sm font-semibold tabular-nums text-text">
                      {estimate.priceLabel}
                    </Text>
                    <Chevron color={COLOR.warm400} size={14} />
                  </Pressable>
                </Link>
              ))}
            </View>
            <View className="mt-3">
              <Link href={estimatesHref as never} asChild>
                <Pressable accessibilityRole="button" className={buttonStyles({ variant: "outline", block: true })}>
                  <Text className="text-sm font-semibold text-text">
                    {estimates.length === 1 ? "Read it in full" : "Compare them in full"}
                  </Text>
                </Pressable>
              </Link>
            </View>
          </View>
        ) : tracker !== null && tracker.rows.some((row) => row.state === "completed") ? (
          // A visit has been and no estimate has landed yet; the page it leads to explains the wait.
          <View className="mt-4 flex-row">
            <Link href={estimatesHref as never} asChild>
              <Pressable accessibilityRole="button" className={buttonStyles({ variant: "outline" })}>
                <Text className="text-sm font-semibold text-text">Read the estimates</Text>
              </Pressable>
            </Link>
          </View>
        ) : null}

        <Disclosure summary="How these visits work" className="mt-5">
          <PlanStatement phase={phase} tracker={tracker} />
          {invitedNote}
        </Disclosure>

        <View className="mt-5">{planRail}</View>
      </View>
    </View>
  );
}

/** A plan of one booked visit — the only case the request page inlines. */
function bookedSingleVisit(tracker: VisitTrackerView | null): VisitSlotRow | null {
  if (tracker === null || tracker.rows.length !== 1) return null;
  const row = tracker.rows[0];
  if (row === undefined || row.visitId === null) return null;
  return row;
}

function Chevron({ color, size = 16 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="m9 18 6-6-6-6" stroke={color} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function VendorSearchPanel({ tracker }: { tracker: VisitTrackerView }) {
  const slots = tracker.planSize === 1 ? "one visit" : `${tracker.planSize} visits`;

  return (
    <View className="overflow-hidden rounded-[10px] border border-line bg-surface shadow-sm">
      <View className="gap-6 p-5">
        <View className="mx-auto aspect-square w-full max-w-[272px] items-center justify-center">
          <View className="relative size-56 items-center justify-center">
            <View className="absolute inset-0 rounded-full border border-[#fed7aa99] bg-[#ffedd533]" />
            <View className="absolute inset-6 rounded-full border border-[#fed7aa] bg-[#fff7ed99]" />
            <View className="z-10 size-48 items-center justify-center overflow-hidden rounded-full border-2 border-[#fed7aae6] bg-white shadow-xl">
              <LottieView source={searchAnimationData} autoPlay loop style={{ width: 170, height: 170 }} />
            </View>
          </View>
        </View>

        <View className="min-w-0">
          <Text className="text-xs font-semibold uppercase text-text-muted">Matching in progress</Text>
          <Text accessibilityRole="header" className="mt-2 text-2xl font-semibold leading-tight text-text">
            Finding the best professionals for this job
          </Text>
          <Text className="mt-3 text-sm font-medium leading-6 text-text-secondary">
            We are checking verified professionals nearby. The first accepted visit will appear here
            with the professional and time.
          </Text>

          <JourneySteps
            label="Matching journey"
            className="mt-6"
            dot={32}
            steps={[
              { label: "Request ready", state: "done" },
              { label: `Finding ${slots}`, state: "active" },
              { label: "Time confirmed", state: "next" },
            ]}
            labelClassName="mt-2 text-xs font-medium leading-4 text-text-secondary"
            doneTone="soft"
          />
        </View>
      </View>
    </View>
  );
}

type StepState = "done" | "active" | "next";

/**
 * The website's three-step journeys: dots on a line, the line drawn from the first dot's centre
 * to the last one's (its `before:` rule), done ticked, active pulsing in the action colour.
 */
function JourneySteps({
  label,
  steps,
  dot,
  className = "",
  labelClassName,
  doneTone,
}: {
  label: string;
  steps: readonly { label: string; state: StepState }[];
  /** Dot size in pixels: `size-8` is 32, `size-6` is 24. */
  dot: number;
  className?: string;
  labelClassName: string;
  /** `soft` is a success-tinted dot (matching); `solid` a filled one (payment). */
  doneTone: "soft" | "solid";
}) {
  return (
    <View accessibilityLabel={label} className={`flex-row ${className}`.trim()}>
      {steps.map((step, index) => (
        <View key={step.label} className="relative min-w-0 flex-1 items-center">
          <View
            className="absolute h-px bg-line"
            style={{
              top: dot / 2,
              left: index === 0 ? "50%" : 0,
              right: index === steps.length - 1 ? "50%" : 0,
            }}
          />
          <View
            className={`z-10 items-center justify-center rounded-full border-4 border-surface ${
              step.state === "done"
                ? doneTone === "soft"
                  ? "bg-success-surface"
                  : "bg-success-text"
                : step.state === "active"
                  ? "bg-action"
                  : "bg-surface-sunken"
            }`}
            style={{ width: dot + 8, height: dot + 8, marginTop: -4 }}
          >
            {step.state === "done" ? (
              <Svg width={dot / 2.3} height={dot / 2.3} viewBox="0 0 24 24" fill="none">
                <Path
                  d={doneTone === "soft" ? "m5 12 5 5 9-10" : "m5 12 4 4 10-10"}
                  stroke={doneTone === "soft" ? COLOR.successText : COLOR.white}
                  strokeWidth={3}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </Svg>
            ) : (
              <View
                className={`rounded-full ${step.state === "active" ? "bg-action-text" : "bg-text-muted"}`}
                style={{ width: dot / 4, height: dot / 4 }}
              />
            )}
          </View>
          <Text className={`text-center ${labelClassName}`}>{step.label}</Text>
        </View>
      ))}
    </View>
  );
}

/**
 * The plan, the amount and the one control. Nothing here is charged by being rendered: the
 * checkout opens only when the server says a professional is holding a slot.
 */
function VisitPlanRail({
  phase,
  tracker,
  checkoutAvailable,
  holdExpiresAt,
  checkoutPriceLabel,
  onStartCheckout,
  isStartingCheckout,
  checkoutError,
  canResumePayment,
  onResumePayment,
  planSwitcher,
  brief,
  embedded = false,
}: {
  phase: VisitPlanPhase;
  tracker: VisitTrackerView | null;
  checkoutAvailable: boolean;
  holdExpiresAt: string | null;
  checkoutPriceLabel: string | null;
  onStartCheckout: () => void;
  isStartingCheckout: boolean;
  checkoutError: unknown;
  canResumePayment: boolean;
  onResumePayment: () => void;
  planSwitcher?: ReactNode;
  brief?: ReactNode;
  embedded?: boolean;
}) {
  // Above the early return: a hook. The server's own end of the hold, counted on its clock.
  const holdCountdown = useServerCountdown(holdExpiresAt);
  if (tracker === null) return null;

  const held = tracker.rows.find((row) => row.state === "held") ?? null;
  // The hold is a deadline: past it the slot is handed back and the server refuses the payment.
  const holdEnded = holdCountdown !== null && holdCountdown.isExpired;
  const canPay = checkoutAvailable && !holdEnded;
  const paid = phase === "active" || phase === "settled";
  const status = paid
    ? { label: "Paid", tone: "success" as const }
    : phase === "pending"
      ? { label: "Confirming", tone: "info" as const }
      : canPay
        ? { label: "Ready", tone: "warning" as const }
        : { label: "Not charged", tone: "neutral" as const };

  return (
    <View
      accessibilityLabel="Visit plan payment"
      className={`gap-4 ${
        embedded ? "border-t border-line pt-5" : "rounded-[10px] border border-line bg-surface p-4 shadow-sm"
      }`}
    >
      <View className="flex-row flex-wrap items-start justify-between gap-3">
        <View className="min-w-0 grow basis-44 flex-row items-center gap-3">
          <View className="size-11 shrink-0 items-center justify-center rounded-full bg-navy-900">
            <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
              <Path
                d="M7 3v3m10-3v3M5 9h14M6 5h12a1 1 0 0 1 1 1v13H5V6a1 1 0 0 1 1-1Z"
                stroke={COLOR.white}
                strokeWidth={1.8}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </Svg>
          </View>
          {/* The plan as it now stands, not as it was bought. */}
          <View className="min-w-0 flex-1">
            <Text className="text-xs font-medium uppercase text-text-muted">
              {tracker.liveSlots === 1 ? "1 visit" : `${tracker.liveSlots} visits`}
              {tracker.droppedSlots > 0 ? (
                <Text className="font-medium text-text-muted">{` · ${tracker.droppedSlots} dropped`}</Text>
              ) : null}
            </Text>
            <Text className="mt-0.5 text-2xl font-semibold leading-none tabular-nums text-text">
              {paid && tracker.paidLabel !== null ? tracker.paidLabel : (checkoutPriceLabel ?? tracker.priceLabel)}
            </Text>
          </View>
        </View>
        <Badge tone={status.tone}>{status.label}</Badge>
      </View>

      <JourneySteps
        label="Payment journey"
        dot={24}
        steps={[
          {
            label: "Pro accepts",
            state: canPay || phase === "pending" || paid ? "done" : "active",
          },
          {
            label: "Pay once",
            state: paid ? "done" : canPay || phase === "pending" ? "active" : "next",
          },
          { label: "Visits lock", state: paid ? "done" : "next" },
        ]}
        labelClassName="mt-2 text-xs font-medium leading-4 text-text-secondary"
        doneTone="solid"
      />

      {canPay ? (
        <View className="gap-2">
          <Button
            block
            size="lg"
            onPress={onStartCheckout}
            loading={isStartingCheckout}
            loadingLabel="Starting your payment"
          >
            {`${phase === "failed" ? "Try again" : "Pay"} ${checkoutPriceLabel ?? tracker.priceLabel} and lock the visits`}
          </Button>
          {held !== null ? (
            <Text className="text-center text-sm leading-5 text-text-secondary">
              {`${formatVisitSlot(held.scheduledFor, held.timeZone) ?? "The confirmed slot"} is held for you${
                holdCountdown !== null ? ` for ${holdCountdown.display}` : ""
              }.`}
            </Text>
          ) : null}
        </View>
      ) : holdEnded && phase !== "pending" ? (
        <Text
          accessibilityLiveRegion="polite"
          className="rounded-card border border-warning-line bg-warning-surface p-3 text-sm leading-6 text-text"
        >
          The professional’s hold on this time ended. If any payment was taken, it will be returned. We are offering your visit again.
        </Text>
      ) : phase === "chosen" ? (
        <Text className="text-sm font-medium leading-5 text-text-secondary">
          Payment opens only after a professional accepts a time.
        </Text>
      ) : phase === "pending" ? (
        <View>
          <Text className="text-sm font-medium leading-5 text-text-secondary">
            Your bank is responding. This page updates automatically.
          </Text>
          {canResumePayment ? (
            <View className="mt-3 flex-row">
              <Button onPress={onResumePayment} loading={isStartingCheckout} loadingLabel="Opening payment">
                Continue payment
              </Button>
            </View>
          ) : null}
        </View>
      ) : paid ? (
        <Text className="text-sm font-medium leading-5 text-text-secondary">
          Your visits are locked. No further visit payment is needed.
        </Text>
      ) : null}

      <AccessRefusal error={checkoutError} attempting="pay for these visits" />

      {tracker.openSlots > 0 ? (
        <Text className="text-sm leading-5 text-text-secondary">
          A visit that never happens refunds its share on its own — you do not have to ask.
        </Text>
      ) : null}

      <Disclosure summary="Payment and refund details" hint="Visit fee only">
        <Text className="text-sm leading-6 text-text-secondary">
          Travel and the professional’s time on site, plus a written estimate you keep whether or
          not you hire them. It is not part of the project price. Any visit that is not filled
          refunds its share automatically.
        </Text>
      </Disclosure>

      {planSwitcher}
      {brief}
    </View>
  );
}

/** What the plan as a whole is doing, in one paragraph. */
function PlanStatement({ phase, tracker }: { phase: VisitPlanPhase; tracker: VisitTrackerView | null }) {
  const size = tracker?.planSize ?? 0;
  const price = tracker?.priceLabel ?? null;
  const paidLabel = tracker?.paidLabel ?? null;
  const body = (children: ReactNode) => (
    <Text className="mt-1 text-sm leading-6 text-text-secondary">{children}</Text>
  );

  switch (phase) {
    case "unpriced":
      return body("We cannot offer site visits for this yet. Nothing has been charged.");
    case "choosing":
      return body("You have not chosen how many professionals should visit. Nothing has been charged.");
    case "chosen":
      return body(
        <>
          {`You asked for ${size === 1 ? "one professional" : `${size} professionals`} to visit and estimate on site. `}
          <Text className="font-semibold text-text">Nothing has been charged.</Text>
          {` You pay ${price ?? "for the plan"} once, when the first one confirms a time.`}
        </>,
      );
    case "pending":
      return body(
        "We are confirming your payment for these visits. Your bank or UPI app tells us the outcome and that can take a few minutes. Do not pay again — this page updates itself.",
      );
    case "active":
      return body(
        `${paidLabel === null ? "You paid" : `You paid ${paidLabel}`} for ${size === 1 ? "one visit" : `${size} visits`}. Any slot nobody fills refunds its share of that on its own — you do not have to ask.`,
      );
    case "failed":
      return body(
        "The payment for these visits did not go through and the slot that was being held has gone back. If money left your account, we will complete this or return it.",
      );
    case "void":
      return body("This request closed before any professional confirmed a visit. Nothing was charged.");
    case "settled":
      return body(
        "Every visit on this plan is settled — paid to the professional who came, or refunded to you.",
      );
    default:
      return body("We cannot describe where these visits stand right now.");
  }
}

const SLOT_BADGE: Record<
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

/** The ring and glyph colour each visit state takes in the journey strip. */
function journeyTint(state: VisitSlotRow["state"]): { ring: string; color: string } {
  switch (state) {
    case "awaiting":
      return { ring: "border-info-line bg-selected-surface", color: COLOR.actionActive };
    case "held":
      return { ring: "border-warning-line bg-warning-surface", color: COLOR.warningText };
    case "scheduled":
    case "in_progress":
      return { ring: "border-action-line bg-action-surface", color: COLOR.actionActive };
    case "completed":
      return { ring: "border-success-line bg-success-surface", color: COLOR.successText };
    default:
      return { ring: "border-line bg-surface-sunken", color: COLOR.muted };
  }
}

function VisitJourney({
  tracker,
  visitHref,
}: {
  tracker: VisitTrackerView;
  visitHref: (visitId: string) => string;
}) {
  return (
    <View className="mt-5 flex-row">
      {tracker.rows.map((row, index) => {
        const tint = journeyTint(row.state);
        const body = (
          <>
            <View
              className={`z-10 size-11 items-center justify-center rounded-full border-2 ${tint.ring}`}
            >
              <VisitStateGlyph state={row.state} color={tint.color} />
            </View>
            <Text className="mt-2 text-xs font-medium text-text-secondary">{`Visit ${row.position}`}</Text>
            <Text className="mt-0.5 text-center text-xs font-semibold leading-4 text-text">
              {journeyLabel(row)}
            </Text>
          </>
        );
        return (
          <View key={row.id} className="relative min-w-0 flex-1 items-center px-1">
            <View
              className="absolute h-0.5 bg-line"
              style={{
                top: 21,
                left: index === 0 ? "50%" : 0,
                right: index === tracker.rows.length - 1 ? "50%" : 0,
              }}
            />
            {row.visitId === null ? (
              <View className="min-w-0 items-center">{body}</View>
            ) : (
              <Link href={visitHref(row.visitId) as never} asChild>
                <Pressable
                  accessibilityRole="link"
                  accessibilityLabel={`Open visit ${row.position}`}
                  className="min-w-0 items-center"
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

function journeyLabel(row: VisitSlotRow): string {
  switch (row.state) {
    case "awaiting":
      return "Matching";
    case "held":
      return "Held for you";
    case "scheduled":
      return "Booked";
    case "in_progress":
      return "On site";
    case "completed":
      return "Visit complete";
    case "vendor_no_show":
      return "Did not arrive";
    case "customer_no_show":
      return "Visit missed";
    case "cancelled":
      return "Cancelled";
    default:
      return "Update";
  }
}

function VisitStateGlyph({ state, color }: { state: VisitSlotRow["state"]; color: string }) {
  if (state === "completed") {
    return (
      <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
        <Path d="m5 12 4 4 10-10" stroke={color} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
    );
  }
  if (state === "awaiting") {
    return (
      <View className="size-5 items-center justify-center">
        <View className="absolute size-5 rounded-full opacity-20" style={{ backgroundColor: color }} />
        <View className="size-2.5 rounded-full" style={{ backgroundColor: color }} />
      </View>
    );
  }
  if (state === "cancelled" || state === "vendor_no_show" || state === "customer_no_show") {
    return (
      <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
        <Path d="m7 7 10 10M17 7 7 17" stroke={color} strokeWidth={2} strokeLinecap="round" />
      </Svg>
    );
  }
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
      <Path
        d="M7 3v3m10-3v3M5 9h14M6 5h12a1 1 0 0 1 1 1v13H5V6a1 1 0 0 1 1-1Z"
        stroke={color}
        strokeWidth={1.9}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

/** Whether a visit falls on the reader's today. Not-today is the quiet answer on any doubt. */
function isToday(scheduledFor: string | null): boolean {
  if (scheduledFor === null) return false;
  const when = new Date(scheduledFor);
  if (Number.isNaN(when.getTime())) return false;
  return when.toDateString() === new Date().toDateString();
}

/** One slot, as a card you scan: who, when, how much, and what state it is in. */
function VisitRow({
  row,
  planSize,
  isCharged,
  visitHref,
  requirementId,
  siblingStarts,
}: {
  row: VisitSlotRow;
  planSize: number;
  isCharged: boolean;
  visitHref: (visitId: string) => string;
  requirementId: string;
  siblingStarts: readonly string[];
}) {
  const badge = SLOT_BADGE[row.state] ?? SLOT_BADGE.awaiting;
  const when = formatVisitSlot(row.scheduledFor, row.timeZone);
  const day = calendarDay(row.scheduledFor, row.timeZone);
  const today = isToday(row.scheduledFor);

  // Order matters: an unmatched or dropped share also has no visit.
  if (row.state === "unmatched") {
    return (
      <UnmatchedVisitRow
        row={row}
        planSize={planSize}
        requirementId={requirementId}
        shareAmountLabel={row.money.amountLabel}
        isCharged={isCharged}
        siblingStarts={siblingStarts}
      />
    );
  }
  if (row.state === "dropped") return <DroppedVisitRow row={row} planSize={planSize} />;
  if (row.visitId === null) return <AwaitingVisitRow row={row} planSize={planSize} />;

  return (
    <View
      className={`rounded-[10px] border p-3 shadow-sm ${
        today ? "border-action-line bg-action-surface" : "border-line bg-surface"
      }`}
    >
      <View className="flex-row items-start justify-between gap-3">
        {row.vendor !== null ? (
          <View className="min-w-0 flex-1">
            <VendorIdentity vendor={row.vendor} />
          </View>
        ) : (
          <View className="min-w-0 flex-1">
            <Text className="text-sm font-medium text-text">
              {row.state === "awaiting" ? "Still finding a professional" : "We will name them before they arrive"}
            </Text>
            <Text className="text-sm text-text-secondary">{`Visit ${row.position} of ${planSize}`}</Text>
          </View>
        )}
        <Badge tone={badge.tone}>{badge.label}</Badge>
      </View>

      <Link href={visitHref(row.visitId) as never} asChild>
        <Pressable
          accessibilityRole="link"
          accessibilityHint={today ? "Open today's visit" : "Open this visit"}
          className={`mt-3 flex-row items-center gap-3 rounded-control px-3 py-2.5 ${
            today ? "bg-action active:bg-action-hover" : "bg-surface-sunken active:bg-warm-200"
          }`}
        >
          <SlotWhen when={when} day={day} onAction={today} />
          <SlotMoney row={row} onAction={today} />
          <Chevron color={COLOR.actionText} />
        </Pressable>
      </Link>
    </View>
  );
}

/** The money, in three words rather than three lines. */
const MONEY_CLAUSE: Record<VisitSlotRow["money"]["kind"], string> = {
  unspent: "ready",
  committed: "covering this visit",
  earned: "paid out",
  refunded: "refunded",
  replaced: "held for a free replacement",
};

/** The day, as a tile where there is one and as words where there is not. */
function SlotWhen({
  when,
  day,
  onAction = false,
}: {
  when: string | null;
  day: { weekday: string; dayOfMonth: string; month: string } | null;
  onAction?: boolean;
}) {
  return (
    <View className="min-w-0 flex-1 flex-row items-center gap-2.5">
      {day === null ? null : (
        <View
          className={`min-h-9 min-w-9 max-w-full p-1 items-center justify-center rounded-plate ${
            onAction ? "bg-navy-900/10" : "bg-surface"
          }`}
        >
          <Text className="text-xs font-medium uppercase leading-none text-text opacity-70">{day.weekday}</Text>
          <Text className="text-sm font-semibold leading-none text-text">{day.dayOfMonth}</Text>
        </View>
      )}
      <Text className="min-w-0 flex-1 text-sm font-semibold text-text">
        {when ?? "Time being confirmed"}
      </Text>
    </View>
  );
}

function SearchBeacon() {
  return (
    <View className="size-28 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#fed7aa] bg-white shadow-sm">
      <LottieView source={searchAnimationData} autoPlay loop style={{ width: 85, height: 85 }} />
    </View>
  );
}

function AwaitingVisitRow({ row, planSize }: { row: VisitSlotRow; planSize: number }) {
  return (
    <View className="rounded-[10px] border border-info-line bg-selected-surface p-4">
      <View className="items-center gap-4">
        <SearchBeacon />
        <View className="min-w-0 items-center">
          <View className="flex-row flex-wrap items-center justify-center gap-2">
            <Badge tone="info" dot>
              Matching now
            </Badge>
            <Text className="text-xs font-medium uppercase text-text-secondary">
              {`Visit ${row.position} of ${planSize}`}
            </Text>
          </View>
          <Text accessibilityRole="header" className="mt-3 text-center text-xl font-semibold leading-tight text-text">
            Finding your next professional
          </Text>
          <Text className="mt-1 text-center text-sm font-medium leading-6 text-text-secondary">
            We are checking verified professionals near you. The moment one accepts, their visit
            time appears here.
          </Text>
        </View>
      </View>
    </View>
  );
}

/** Matching gave up, said plainly, with both ways out: a different time, or do without. */
function UnmatchedVisitRow({
  row,
  planSize,
  requirementId,
  shareAmountLabel,
  isCharged,
  siblingStarts,
}: {
  row: VisitSlotRow;
  planSize: number;
  requirementId: string;
  siblingStarts: readonly string[];
  shareAmountLabel: string | null;
  /** The plan is paid, so this visit's share is refunded instead of never being taken. */
  isCharged: boolean;
}) {
  const drop = useDropVisitSlot();
  const replace = useReplaceVisitSlot();
  const [confirming, setConfirming] = useState(false);
  const [picking, setPicking] = useState(false);
  const [draftStart, setDraftStart] = useState<string | null>(null);

  // The same grid the request wizard picks from, read only once the Customer asks for it.
  const gridQuery = useCustomerVisitSlotGrid(requirementId, picking);
  const grid = gridQuery.data === undefined ? null : readCustomerVisitSlotGrid(gridQuery.data);
  const chosen = findCustomerVisitSlot(grid, draftStart);
  const chosenToken = chosen !== null && chosen.isAvailable ? chosen.token : null;

  return (
    <View className="rounded-[10px] border border-warning-line bg-warning-surface p-4">
      <View className="gap-4">
        <View className="min-w-0">
          <View className="flex-row flex-wrap items-center gap-2">
            <Badge tone="warning">No professional found</Badge>
            <Text className="text-xs font-medium uppercase text-text-secondary">
              {`Visit ${row.position} of ${planSize}`}
            </Text>
          </View>
          <Text accessibilityRole="header" className="mt-3 text-xl font-semibold leading-tight text-text">
            Nobody could take this visit
          </Text>
          <Text className="mt-1 text-sm font-medium leading-6 text-text-secondary">
            {`We asked every verified professional who covers your area, and none of them could make this time. Your other ${planSize === 2 ? "visit is" : "visits are"} unaffected.`}
          </Text>
          {shareAmountLabel !== null && !isCharged ? (
            <Text className="mt-2 text-sm font-medium text-text">You have not been charged for this visit.</Text>
          ) : null}
        </View>

        {drop.error ? (
          <ErrorState
            inline
            severity="warning"
            title="We could not drop this visit"
            message={describeError(drop.error, "mutation").message}
          />
        ) : null}

        {picking ? (
          <View className="gap-3">
            <CustomerVisitSlotChooser
              planSize={1}
              visitNumbers={[row.position]}
              blockedStarts={siblingStarts}
              title="Pick a new time for this visit"
              description="We will ask every professional who covers your area again, for the time you choose."
              grid={grid}
              selectedStarts={[draftStart]}
              onChange={(_index, startsAt) => setDraftStart(startsAt)}
              isLoading={gridQuery.isPending}
              error={gridQuery.error}
              onRetry={() => void gridQuery.refetch()}
            />
            {replace.error ? (
              <ErrorState
                inline
                severity="warning"
                title="We could not use that time"
                message={describeError(replace.error, "mutation").message}
              />
            ) : null}
            <View className="flex-row flex-wrap gap-2">
              <Button
                variant="primary"
                size="sm"
                disabled={chosenToken === null}
                loading={replace.isPending}
                loadingLabel="Asking again"
                onPress={() => {
                  if (chosenToken === null) return;
                  replace.mutate(
                    { requirementId, shareId: row.id, slotId: chosenToken },
                    { onSuccess: () => setPicking(false) },
                  );
                }}
              >
                Ask again at this time
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onPress={() => {
                  setPicking(false);
                  setDraftStart(null);
                }}
              >
                Cancel
              </Button>
            </View>
          </View>
        ) : confirming ? (
          <View className="rounded-[10px] border border-line bg-surface p-3">
            <Text className="text-sm font-medium text-text">
              {`Drop this visit${shareAmountLabel === null ? "" : ` and take ${shareAmountLabel} off the plan`}?`}
            </Text>
            <Text className="mt-1 text-sm leading-6 text-text-secondary">
              {`You keep your other ${planSize === 2 ? "visit" : "visits"}. This cannot be undone — you would need to start a new request for another visit.`}
            </Text>
            <View className="mt-3 flex-row flex-wrap gap-2">
              <Button
                variant="primary"
                size="sm"
                loading={drop.isPending}
                loadingLabel="Dropping"
                onPress={() => drop.mutate({ requirementId, shareId: row.id })}
              >
                Yes, drop it
              </Button>
              <Button variant="ghost" size="sm" onPress={() => setConfirming(false)}>
                Keep looking
              </Button>
            </View>
          </View>
        ) : (
          <View className="flex-row flex-wrap gap-2">
            <Button variant="primary" size="sm" onPress={() => setPicking(true)}>
              Try a different time
            </Button>
            <Button variant="outline" size="sm" onPress={() => setConfirming(true)}>
              Do without this visit
            </Button>
          </View>
        )}
      </View>
    </View>
  );
}

/** A slot the Customer chose to do without. Stated, not hidden — they paid for a plan. */
function DroppedVisitRow({ row, planSize }: { row: VisitSlotRow; planSize: number }) {
  return (
    <View className="rounded-[10px] border border-line bg-surface-sunken p-4">
      <View className="flex-row flex-wrap items-center gap-2">
        <Badge tone="neutral">Dropped</Badge>
        <Text className="text-xs font-medium uppercase text-text-secondary">{`Visit ${row.position} of ${planSize}`}</Text>
      </View>
      <Text className="mt-2 text-sm leading-6 text-text-secondary">
        {`You chose to do without this visit after nobody could take it.${
          row.money.amountLabel === null
            ? " You are not charged for it."
            : ` ${row.money.amountLabel} is not part of what you pay.`
        }`}
      </Text>
    </View>
  );
}

/** What this slot's money did, in three words. */
function SlotMoney({ row, onAction = false }: { row: VisitSlotRow; onAction?: boolean }) {
  return (
    <Text
      className={`shrink-0 text-right text-xs font-semibold tabular-nums ${
        onAction ? "text-action-text opacity-80" : "text-text-secondary"
      }`}
    >
      {`${row.money.amountLabel} ${MONEY_CLAUSE[row.money.kind]}`}
    </Text>
  );
}
