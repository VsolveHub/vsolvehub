// Ported from frontend/apps/customer/features/access/view/request-access-panel.tsx, with the
// unlock surface ported from unlock-panel.tsx. The A3 instant booking is the website's
// `CrewDispatchPanel`; the A5 plan is its `VisitPlanCheckout` around the `VisitTracker`.
import { getApiClient, useCompleteOrOpenCheckout } from "@vsolve/mobile-core";
import { Badge, Button, EmptyState, Skeleton, Text, buttonStyles, formatMoney } from "@vsolve/mobile-ui";
import {
  bookingPhase,
  canCheckOutVisitPlan,
  canReadFullEstimates,
  unlockPhase,
  visitPlanPhase,
  isPaymentPreviewChanged,
  usePaymentBox,
  type PaymentReference,
  type UnlockPhase,
} from "@vsolve/query/native";
import { Link } from "expo-router";
import { useState, type ReactNode } from "react";
import { Pressable, View } from "react-native";

import { useProfileCompletionGate } from "@/features/account/view/profile-completion-dialog";
import { useRateCardState } from "@/features/crew/queries";
import { CrewDispatchPanel } from "@/features/crew/view/crew-dispatch-panel";
import { AmountChangedNotice, PayBox } from "@/features/payment/view/pay-box";
import { firstStageOf, toQuoteListView } from "@/features/quotes/adapters";
import { useCustomerQuotes } from "@/features/quotes/queries";
import { timelineLabel } from "@/features/quotes/view/quote-card";
import type { RequirementArchetype } from "@/features/requirement/adapters";
import { requestEstimateHref, requestQuotesHref, visitHref } from "@/lib/routes";

import {
  toTeaserListView,
  toVisitTrackerView,
  unlockPriceLabel,
  vendorNamesByVisit,
  type TeaserView,
} from "../adapters";
import { useQuoteTeasers, useStartUnlockCheckout, useUnlockState, useVisitPlan } from "../queries";
import { AccessRefusal } from "./access-refusal";
import { VisitPlanCheckout } from "./visit-plan-checkout";
import { VisitTracker } from "./visit-tracker";

export interface RequestAccessPanelProps {
  requirementId: string;
  /** The request is over, so nobody is being invited any more. */
  isClosed?: boolean;
  archetype: RequirementArchetype | null;
  supportAction?: ReactNode;
  /** The request's own facts, for the crew waiting summary. */
  requestFacts?: { addressLine: string | null; startsOn: string | null };
  /** The service being booked. */
  serviceName?: string;
  /** The request's category, so the payment step can name that category's service terms. */
  categorySlug?: string;
}

/**
 * The money surface on one request: the A3 door or the A5 one, never both, decided by the
 * server's inferred archetype. An unrecognised archetype renders nothing.
 */
export function RequestAccessPanel(props: RequestAccessPanelProps) {
  if (props.archetype === "A3_TIME_BLOCK") return <A3Access {...props} />;
  if (props.archetype === "A5_CUSTOM_PROJECT") return <A5Access {...props} />;
  return null;
}

function Card({ children }: { children: ReactNode }) {
  return <View className="gap-3 rounded-card border border-line bg-surface p-4">{children}</View>;
}

function Body({ children }: { children: ReactNode }) {
  return <Text className="text-sm leading-6 text-text-secondary">{children}</Text>;
}

/* ------------------------------------------------------------------------------------------
   A3: the rate-card crew booking, or the quote unlock (the thin-supply fallback)
   ------------------------------------------------------------------------------------------ */

function A3Access({ requirementId, supportAction, requestFacts, serviceName }: RequestAccessPanelProps) {
  const rateQuery = useRateCardState(requirementId);
  const rateState = rateQuery.data ?? null;
  const crewPhase = rateState === null ? null : bookingPhase(rateState);
  const onInstantPath = crewPhase !== null && crewPhase !== "unbooked";
  const showQuoteFallback = !onInstantPath || crewPhase === "fell_back";

  return (
    <View className="gap-6">
      {onInstantPath ? (
        <CrewDispatchPanel
          requirementId={requirementId}
          supportAction={supportAction}
          requestFacts={requestFacts}
          serviceName={serviceName}
        />
      ) : null}
      {showQuoteFallback ? (
        <A3QuoteAccess
          requirementId={requirementId}
          isResolvingDoor={rateQuery.isPending}
          supportAction={supportAction}
        />
      ) : null}
    </View>
  );
}

function A3QuoteAccess({
  requirementId,
  isResolvingDoor,
  supportAction,
}: {
  requirementId: string;
  isResolvingDoor: boolean;
  supportAction?: ReactNode;
}) {
  const profileGate = useProfileCompletionGate("payment");
  const teasersQuery = useQuoteTeasers(requirementId);
  const unlockQuery = useUnlockState(requirementId);
  const checkout = useStartUnlockCheckout();
  const completeOrOpenCheckout = useCompleteOrOpenCheckout();
  const [isHandingOff, setIsHandingOff] = useState(false);
  const [handoffError, setHandoffError] = useState<unknown>(null);

  const unlock = unlockQuery.data ?? null;
  const teasers = teasersQuery.data === undefined ? null : toTeaserListView(teasersQuery.data);
  const phase = unlock === null ? null : unlockPhase(unlock);
  const priceLabel = unlockPriceLabel(unlock?.price_paise ?? null);
  const reference: PaymentReference | null =
    phase === "purchasable" || phase === "failed"
      ? { kind: "QUOTE_UNLOCK", reference_id: requirementId }
      : null;
  const box = usePaymentBox(getApiClient(), reference);

  async function startUnlockPayment() {
    const funding = box.funding;
    if (funding === null) return;
    setHandoffError(null);
    try {
      const started = await checkout.mutateAsync({
        requirementId,
        isRetryAfterFailure: phase === "failed",
        funding,
      });
      setIsHandingOff(true);
      await completeOrOpenCheckout(String(started.payment_attempt_id));
      void unlockQuery.refetch();
    } catch (error) {
      if (isPaymentPreviewChanged(error)) void box.refresh();
      setHandoffError(error);
    } finally {
      setIsHandingOff(false);
    }
  }

  const checkoutError = checkout.error ?? handoffError;

  if (isResolvingDoor || unlockQuery.isPending || teasersQuery.isPending) {
    return <Skeleton className="h-32 w-full" />;
  }
  // The unlock read decides what may be offered, so its failure stops the panel. A failed
  // teaser read would read as "no quotes yet", which is why it is surfaced too.
  const readError = unlockQuery.error ?? teasersQuery.error;
  if (readError) {
    return (
      <AccessRefusal
        error={readError}
        attempting="see the quotes on this request"
        supportAction={supportAction}
        onRetry={() => {
          void unlockQuery.refetch();
          void teasersQuery.refetch();
        }}
        inline={false}
      />
    );
  }

  const usableQuoteCount = unlock?.usable_quote_count ?? teasers?.usableQuoteCount ?? 0;
  const rows = teasers?.teasers ?? [];

  return (
    <Card>
      <Text className="text-lg font-semibold text-text">Quotes for this request</Text>
      {rows.length === 0 ? (
        <EmptyState
          compact
          title="No quotes yet"
          description="Professionals are still looking at this. Nothing is charged until at least one of them has quoted."
        />
      ) : (
        <>
          <Body>
            {usableQuoteCount === 1
              ? "One professional has quoted. Here is what we can show you before you unlock it."
              : `${usableQuoteCount} professionals have quoted. Here is what we can show you before you unlock them.`}
          </Body>
          <View className="gap-2">
            {rows.map((teaser) => (
              <TeaserRow key={teaser.proposalId} teaser={teaser} />
            ))}
          </View>
        </>
      )}
      <View className="gap-3 border-t border-line pt-3">
        <UnlockAction
          phase={phase ?? "not_yet"}
          priceLabel={priceLabel}
          payBox={reference ? <PayBox box={box} reference={reference} /> : null}
          toPayPaise={box.preview?.to_pay_paise ?? null}
          payDisabled={box.funding === null}
          requirementId={requirementId}
          isStarting={checkout.isPending || isHandingOff}
          onStart={() => profileGate.run(() => void startUnlockPayment())}
        />
        {isPaymentPreviewChanged(checkoutError) ? (
          <AmountChangedNotice />
        ) : (
          <AccessRefusal
            error={checkoutError}
            attempting="unlock these quotes"
            supportAction={supportAction}
          />
        )}
      </View>
      {profileGate.dialog}
    </Card>
  );
}

/** Only what the server publishes to somebody who has paid nothing: a band, a type, a flag. */
function TeaserRow({ teaser }: { teaser: TeaserView }) {
  return (
    <View className="flex-row items-start justify-between gap-3 rounded-card border border-line p-3">
      <View className="min-w-0 flex-1">
        <Text className="font-medium text-text">{teaser.bandLabel}</Text>
        <Text className="mt-0.5 text-sm text-text-secondary">{teaser.vendorType}</Text>
        {teaser.isOutOfBudget ? (
          <Text className="mt-1 text-sm text-text-secondary">
            Above the budget you gave us. It is still a real quote — we are not hiding it.
          </Text>
        ) : null}
      </View>
      <View className="items-end gap-1">
        {teaser.isVerified ? <Badge tone="success">Verified</Badge> : null}
        {teaser.isOutOfBudget ? <Badge tone="warning">Over budget</Badge> : null}
      </View>
    </View>
  );
}

function UnlockAction({
  phase,
  priceLabel,
  payBox,
  toPayPaise,
  payDisabled,
  requirementId,
  isStarting,
  onStart,
}: {
  phase: UnlockPhase;
  priceLabel: string | null;
  /** V Coins and To pay, shown above the button while the unlock can be bought. */
  payBox: ReactNode;
  /** The server's To pay, or null until it has answered. */
  toPayPaise: number | null;
  payDisabled: boolean;
  requirementId: string;
  isStarting: boolean;
  onStart: () => void;
}) {
  const amountLabel = toPayPaise === null ? priceLabel : formatMoney(toPayPaise);

  switch (phase) {
    case "unavailable":
      return (
        <Body>
          We cannot offer this yet. There are quotes here, and we have not set a price for reading
          them, so there is nothing to pay and nothing you can do about it from this screen.
        </Body>
      );
    case "not_yet":
      return (
        <Body>
          Nothing is charged until at least one professional has sent a complete quote. When one has,
          you will be able to read it here.
        </Body>
      );
    case "purchasable":
    case "failed":
      return (
        <View className="gap-3">
          {phase === "failed" ? (
            <>
              <Text className="font-medium text-text">That payment did not go through</Text>
              <Body>If money left your account, we will complete this or return it. The quotes are still here and still yours to unlock.</Body>
            </>
          ) : (
            <Body>
              Unlocking shows you the full scope, price and terms of every quote above, and who sent
              them. You are charged once for this request — not per quote, and not again if you come
              back later.
            </Body>
          )}
          {payBox}
          <Button block loading={isStarting} loadingLabel="Starting your payment" disabled={priceLabel === null || payDisabled} onPress={onStart}>
            {toPayPaise === 0
              ? "Confirm"
              : phase === "failed"
                ? amountLabel === null
                  ? "Try again"
                  : `Try again — ${amountLabel}`
                : amountLabel === null
                  ? "Unlock the quotes"
                  : `Unlock the quotes for ${amountLabel}`}
          </Button>
        </View>
      );
    case "pending":
      return (
        <View accessibilityLiveRegion="polite" className="gap-1">
          <Text className="font-medium text-text">We are confirming your payment</Text>
          <Body>
            Your bank or UPI app tells us the outcome, and that can take a few minutes — sometimes
            longer. This screen updates itself when it arrives. Do not pay again: if the first payment
            goes through afterwards, you would have paid twice for one request.
          </Body>
        </View>
      );
    case "granted":
      return (
        <View className="gap-3">
          <Text className="font-medium text-text">You have unlocked these quotes</Text>
          <Body>Read them in full, compare them and choose one. This is paid for once — coming back later costs nothing.</Body>
          <Link href={requestQuotesHref(requirementId) as never} asChild>
            <Pressable accessibilityRole="button" className={buttonStyles({ block: true })}>
              <Text className="text-sm font-semibold text-white">Read the quotes</Text>
            </Pressable>
          </Link>
        </View>
      );
    case "refunded":
      return (
        <Body>
          What you paid to unlock these quotes is returned to you in full. That happens when the date you
          needed the work by passed, or when every professional who quoted fell through before you
          chose one.
        </Body>
      );
    default:
      return <Body>We cannot describe where this request stands right now.</Body>;
  }
}

/* ------------------------------------------------------------------------------------------
   A5: the visit plan, paid once when the first professional confirms a time — the website's
   `A5Access`: the checkout owner around the tracker, with the estimates that have arrived.
   ------------------------------------------------------------------------------------------ */

function A5Access({
  requirementId,
  categorySlug,
  supportAction,
  isClosed = false,
}: RequestAccessPanelProps) {
  const planQuery = useVisitPlan(requirementId);
  const state = planQuery.data ?? null;

  // Entitlement to the figures is the server's answer: estimates are read only once the plan
  // says they may be.
  const quotesQuery = useCustomerQuotes(requirementId, state !== null && canReadFullEstimates(state));
  const vendorNames =
    quotesQuery.data === undefined ? new Map<string, string>() : vendorNamesByVisit(quotesQuery.data.quotes);
  const tracker = state === null ? null : toVisitTrackerView(state, vendorNames);
  const estimates =
    quotesQuery.data === undefined
      ? []
      : toQuoteListView(quotesQuery.data).cards.map((card) => ({
          proposalId: card.proposalId,
          vendorName: card.vendorName,
          priceLabel: card.payableLabel,
          href: requestEstimateHref(requirementId, card.proposalId, card.siteVisitId),
          trust: card.trust,
          startLabel: firstStageOf(card)?.amountLabel ?? null,
          timelineLabel: timelineLabel(card),
        }));

  return (
    <VisitPlanCheckout
      requirementId={requirementId}
      categorySlug={categorySlug}
      state={state}
      onSettled={() => void planQuery.refetch()}
    >
      {(checkoutFlow) => (
        <VisitTracker
          isClosed={isClosed}
          requirementId={requirementId}
          estimates={estimates}
          phase={state === null ? "choosing" : visitPlanPhase(state)}
          tracker={tracker}
          isLoading={planQuery.isPending}
          readError={planQuery.error}
          onRetryRead={() => void planQuery.refetch()}
          checkoutAvailable={state !== null && canCheckOutVisitPlan(state)}
          holdExpiresAt={state?.hold_expires_at ?? null}
          checkoutPriceLabel={checkoutFlow.chargeableLabel}
          onStartCheckout={checkoutFlow.openPayment}
          isStartingCheckout={checkoutFlow.isPending}
          checkoutError={checkoutFlow.error}
          canResumePayment={checkoutFlow.canResumePayment}
          onResumePayment={checkoutFlow.resumePayment}
          estimatesHref={requestQuotesHref(requirementId)}
          visitHref={(siteVisitId) => visitHref(requirementId, siteVisitId)}
          supportAction={supportAction}
        />
      )}
    </VisitPlanCheckout>
  );
}
