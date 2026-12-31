// Ported from frontend/apps/customer/features/quotes/view/estimate-detail-screen.tsx
import { blocksNewSelection } from "@vsolve/query/native";
import { useActionBarLayout, ActionBar, AppHeader, HeaderAction, Screen, COLOR_TOKENS, Badge, Button, Disclosure, ErrorState, Skeleton, Text, cn } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { useState, type ReactNode } from "react";
import { ActivityIndicator, Alert, View } from "react-native";
import { Share2 } from "lucide-react-native";
import { shareEstimatePdf } from "./estimate-pdf";
import { useEstimateRevision } from "./use-estimate-revision";

import { useRequirement } from "@/features/requirement/queries";
import { TalkToUs, requestSupportMessage } from "@/features/support/view/talk-to-us";
import { engagementHref, estimateConfirmHref, estimateQuestionsHref, requestQuotesHref } from "@/lib/routes";

import {
  canAskAboutPrice,
  discountPreview,
  scopeGaps,
  stageTotalMismatchPaise,
  type QuoteCardView,
} from "../adapters";
import {
  useEntitledQuoteList,
  useRejectQuote,
  useRequestRevision,
  useRevalidateQuote,
  useSelection,
} from "../queries";
import { AccessRefusal } from "./access-refusal";
import { IncludedSupplyCard } from "./included-supply-card";
import { PriceAskSheet } from "./price-ask-sheet";
import { PriceLines, type PriceLineView } from "./price-lines";
import { ChatAction } from "./chat-controls";
import { timelineLabel, validityLabel } from "./quote-card";
import { RejectQuoteDialog } from "./reject-quote-dialog";
import { ShoppingListCard } from "./shopping-list-card";
import { StageMismatchNotice } from "./stage-mismatch-notice";
import { titleForSlug } from "./title-for-slug";
import { VendorMark, VendorTrustLine, vendorTypeLabel } from "./vendor-trust-line";

export function EstimateDetail({
  requirementId,
  proposalId: requestedId,
  visitId,
}: {
  requirementId: string;
  proposalId: string;
  visitId?: string | undefined;
}) {
  const router = useRouter();
  const access = useEntitledQuoteList(requirementId);
  const selectionQuery = useSelection(requirementId);
  const requirementQuery = useRequirement(requirementId);
  const serviceName = requirementQuery.data === undefined ? "this job" : titleForSlug(requirementQuery.data.category_slug);
  const reject = useRejectQuote();
  const revalidate = useRevalidateQuote();
  const revision = useRequestRevision();
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const { stack, sticky } = useActionBarLayout();
  const [refreshing, setRefreshing] = useState(false);

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([access.refetch(), selectionQuery.refetch(), requirementQuery.refetch()]);
    setRefreshing(false);
  };

  const cards = access.list?.cards ?? [];
  const { card, original } = useEstimateRevision(cards, requestedId, visitId);
  const selection = selectionQuery.data;
  const chosen = card && (card.status === "ACCEPTED" || card.status === "SELECTED" ||
    (selection?.proposal === card.proposalId && blocksNewSelection(selection)));
  const canChoose = !chosen && selectionQuery.isSuccess && !access.error && !blocksNewSelection(selection ?? null);
  const back = () => router.canGoBack() ? router.back() : router.replace(requestQuotesHref(requirementId) as never);
  const supportAction = (
    <TalkToUs
      variant="outline"
      label="Talk to us about this"
      message={requestSupportMessage(requirementId)}
    />
  );

  if (access.isPending || !access.entitled || card === null) {
    return (
      <Screen scroll header={<AppHeader title="Estimate" onBack={back} />}>
        {access.isPending ? <Skeleton className="h-72 w-full" /> : access.error ? (
          <AccessRefusal error={access.error} attempting="read this estimate" supportAction={supportAction} onRetry={() => void access.refetch()} />
        ) : (
          <ErrorState
            title={access.entitled ? "This version is no longer available" : "This estimate is not readable yet"}
            message={access.entitled ? "Check the latest estimates for this request." : "You can read the estimate after the professional visits and submits it."}
            severity="warning"
            actionLabel="See all estimates"
            onAction={() => router.replace(requestQuotesHref(requirementId) as never)}
          />
        )}
      </Screen>
    );
  }

  const proposalId = card.proposalId;
  const revised = requestedId !== proposalId;
  const awaitingConfirmation = chosen && selection?.status === "PENDING_RECONFIRMATION";
  const projectId = chosen && !awaitingConfirmation ? selection?.engagement_id ?? requirementQuery.data?.engagement_id : null;
  const gaps = scopeGaps(card, cards);
  const timeline = timelineLabel(card);
  const validity = validityLabel(card);
  const mismatch = stageTotalMismatchPaise(card);
  const openQuestions = card.questions.filter((question) => question.askedByRole === "VENDOR" && question.answer === null).length;
  const chooseable = canChoose && card.isSelectable && !card.isExpired;
  const priceAskable = canChoose && canAskAboutPrice(card);
  const confirmHref = estimateConfirmHref(requirementId, proposalId);
  const questionsHref = estimateQuestionsHref(requirementId, proposalId);

  const priceLines: readonly PriceLineView[] = [
    ...card.itemLines.map((line) => ({
      title: line.title,
      note: line.quantityLabel,
      amountLabel: line.amountLabel,
      amountPaise: line.amountPaise,
    })),
    ...card.labourLines.map((line) => ({
      title: line.team === null ? line.role : `${line.role} — ${line.team}`,
      note: line.crewLabel,
      amountLabel: line.amountLabel,
      amountPaise: line.amountPaise,
    })),
    ...card.otherCharges.map((charge) => ({
      title: charge.label,
      note: null,
      amountLabel: charge.amountLabel,
      amountPaise: charge.amountPaise,
    })),
    ...card.materials.map((material) => ({
      title: material.title,
      note:
        material.quantityLabel === null
          ? "Materials the pro supplies · paid as an advance"
          : `${material.quantityLabel} · materials the pro supplies · paid as an advance`,
      amountLabel: material.amountLabel ?? "—",
      amountPaise: null,
    })),
  ];

  const hasShoppingList = card.materialFulfilmentMode === "PARTNER_TURNKEY" || card.materialList.length > 0;
  const summaryIsMachineJoin =
    card.scopeSummary !== null &&
    card.itemLines.length > 1 &&
    card.itemLines.filter((line) => card.scopeSummary!.includes(line.title)).length >= card.itemLines.length;
  const prose = summaryIsMachineJoin ? null : card.scopeSummary;

  const stackActions = stack || revised;
  const actions = chooseable || projectId ? (
    <ActionBar caption={chooseable ? "Nothing is charged now." : undefined}>
      <View className={cn("mx-auto w-full max-w-3xl gap-2", !stackActions && "flex-row flex-wrap")}>
        {projectId ? (
          <Button block onPress={() => router.replace(engagementHref(projectId) as never)}>View project</Button>
        ) : (
          <>
            {priceAskable ? (
              <Button variant="outline" className={stackActions ? "w-full" : "grow basis-40 px-3"} onPress={() => { revision.reset(); setAsking(proposalId); }}>Ask for a change</Button>
            ) : null}
            <Button className={stackActions ? "w-full" : "grow basis-28 px-3"} onPress={() => router.push(confirmHref as never)}>
              {card.revisionRequest?.status === "OPEN" ? `Choose at ${card.payableLabel}` : revised ? "Choose revised estimate" : "Choose"}
            </Button>
          </>
        )}
      </View>
    </ActionBar>
  ) : null;
  return (
    <Screen scroll refreshing={refreshing} onRefresh={onRefresh}
      header={<AppHeader title="Estimate" onBack={back} actions={
        <>
          <ShareButton card={card} lines={priceLines} serviceName={serviceName} />
          <ChatAction waiting={openQuestions} onPress={() => router.push(questionsHref as never)} />
        </>
      } />}
      footer={sticky ? actions : null}
      contentClassName="mx-auto w-full max-w-3xl gap-3 px-4 pb-5 pt-2">
        <View key={proposalId} className="gap-3">
          <View className="flex-row items-center gap-3">
            <VendorMark name={card.vendorName} />
            <View className="min-w-0 flex-1 gap-1">
              <View className="flex-row flex-wrap items-center gap-2">
                <Text className="max-w-full text-base font-semibold text-text">{card.vendorName ?? "This professional"}</Text>
                {card.isVerified ? <Badge tone="success">Verified</Badge> : null}
              </View>
              <Text className="text-sm text-text-secondary">{vendorTypeLabel(card.vendorType) ?? serviceName}</Text>
              <VendorTrustLine trust={card.trust} />
            </View>
          </View>
          {chosen || revised ? (
            <Text accessibilityLiveRegion="polite" className="rounded-control bg-success-surface p-3 text-sm font-medium text-success-text">
              {awaitingConfirmation ? "Waiting for the professional to confirm. Your booking is not final yet." : chosen ? `You chose ${card.vendorName ?? "this professional"}` : "Your professional sent a revised estimate. Review the changes before choosing."}
            </Text>
          ) : null}
          {!chosen && selection && blocksNewSelection(selection) ? (
            <Text className="text-sm text-text-secondary">You chose another professional for this request.</Text>
          ) : null}
          <View className="gap-1 rounded-card bg-navy-900 p-4">
            <Text className="text-sm text-navy-100">{chosen && !awaitingConfirmation ? "Agreed total" : revised ? "New total" : "Estimate total"}</Text>
            <Text className="text-3xl font-semibold tabular-nums text-white">{card.payableLabel}</Text>
            {revised && original ? <Text className="text-sm text-navy-100">Previously {original.payableLabel}</Text> : null}
            <Text className="text-sm text-navy-100">
              {[timeline, !chosen && !card.isExpired && validity ? validity.text : null, card.revision > 1 ? `Revision ${card.revision}` : null].filter(Boolean).join(" · ")}
            </Text>
            <View className="flex-row flex-wrap gap-2">
              {card.isOutOfBudget ? <Badge tone="warning">Over budget</Badge> : null}
              {!chosen && card.isExpired ? <Badge>Price expired</Badge> : null}
            </View>
          </View>
          <AccessRefusal error={access.error ?? selectionQuery.error} attempting="refresh this estimate" onRetry={() => void onRefresh()} />
          {mismatch !== null ? <StageMismatchNotice card={card} driftPaise={mismatch} /> : null}
          {!chosen && card.revisionRequest !== null ? (
            <RevisionRequestNotice request={card.revisionRequest} priceLabel={card.payableLabel} payablePaise={card.payablePaise} />
          ) : null}
          {card.discountPaise > 0 ? <CustomerDiscountSummary card={card} /> : null}

          <AccessRefusal error={reject.error} attempting="turn this estimate down" supportAction={supportAction} />
          <AccessRefusal error={revalidate.error} attempting="ask for a fresh price" supportAction={supportAction} />

          <Section title="Cost breakdown" defaultOpen={!chosen && !revised && card.revisionRequest === null}>
            <PriceLines lines={priceLines} />
            <Text className="text-sm text-text-secondary">
              {card.taxBasis === "INCLUSIVE" ? `Includes ${card.taxLabel} tax` : `Tax added to service rates: ${card.taxLabel}`}
            </Text>
          </Section>

          {card.stages.length > 0 ? (
            <Section title="Payment stages" defaultOpen={revised && !chosen}>
              <View className="gap-2">
                {card.stages.map((stage, index) => (
                  <View key={`s-${index}`} className="flex-row flex-wrap items-start gap-2 border-t border-line py-3">
                    <View className="min-h-7 min-w-7 shrink-0 items-center justify-center rounded-full bg-action-surface">
                      <Text className="text-xs font-semibold text-signal-700">{index + 1}</Text>
                    </View>
                    <View className="max-w-full grow basis-32">
                      <Text className="font-medium text-text">{stage.title === "" ? `Stage ${index + 1}` : stage.title}</Text>
                      {stage.deliverable !== null ? <Text className="text-sm text-text-secondary">{stage.deliverable}</Text> : null}
                      {stage.endsOn !== null ? <Text className="text-xs text-text-muted">By {stage.endsOn}</Text> : null}
                    </View>
                    <Text className="max-w-full font-medium tabular-nums text-text">{stage.amountLabel}</Text>
                  </View>
                ))}
              </View>
              <Text className="mt-2 text-sm text-text-secondary">
                You fund one stage at a time. Work money reaches the professional after each stage is done.
              </Text>
              {card.completionDays !== null ? (
                <Text className="mt-2 rounded-[10px] border border-success-line bg-success-surface px-3 py-2 text-sm leading-5 text-text">
                  <Text className="text-sm font-semibold text-text">
                    {card.completionDays} working {card.completionDays === 1 ? "day" : "days"}, at this price.
                  </Text>{" "}
                  If the work runs longer, you pay nothing extra — the price above is fixed from the moment you choose them.
                </Text>
              ) : null}
            </Section>
          ) : null}

          {hasShoppingList ? (
            card.materialFulfilmentMode === "PARTNER_TURNKEY" ? (
              <IncludedSupplyCard rows={card.includedSupplyList} />
            ) : (
              <ShoppingListCard
                requirementId={requirementId}
                proposalId={proposalId}
                rows={card.materialList}
                brandTierLabel={card.brandTierLabel}
                vendorName={card.vendorName}
                serviceName={serviceName}
              />
            )
          ) : null}

          {card.rateLabel !== null ? (
            <Section title="Rate">
              <View className="flex-row flex-wrap gap-3">
                <Fact label="Per worker, per day" value={card.rateLabel} />
                <Fact label="Workers" value={card.workerCount === null ? null : String(card.workerCount)} />
                <Fact
                  label="Minimum"
                  value={card.minimumDays === null ? null : `${card.minimumDays} ${card.minimumDays === 1 ? "day" : "days"}`}
                />
              </View>
            </Section>
          ) : null}

          <Section title="Scope and exclusions">
              <View className="gap-3">
                {prose ? <Text className="text-sm text-text">{prose}</Text> : null}
                {card.inclusions.map((line, index) => <Text key={index} className="text-sm text-text">✓ {line}</Text>)}
                <Text className="text-sm font-medium text-text">Not included</Text>
                {card.exclusions.length ? card.exclusions.map((line, index) => (
                  <Text key={index} className="text-sm text-text-secondary">• {line}</Text>
                )) : <Button variant="outline" onPress={() => router.push(questionsHref as never)}>Ask what’s excluded</Button>}
                {gaps.length ? <Text className="text-sm text-warning-text">Other estimates include {gaps.join(", ")}. Check with the professional.</Text> : null}
                <Fact label="Scope notes" value={card.warrantyTerms} empty="None specified" />
                <Fact
                  label="Valid until"
                  value={
                    card.validUntil === null
                      ? null
                      : new Date(card.validUntil).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })
                  }
                  empty="No validity given"
                />
                <Fact label="Written" value={card.visitCompletedAt === null ? null : "On site, after their visit"} empty="Not recorded" />
                <Fact label="Sent" value={new Date(card.submittedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" })} />
                {card.revision > 1 ? <Fact label="Revision" value={String(card.revision)} /> : null}
              </View>
          </Section>
          {canChoose && card.isExpired ? (
            card.hasAskedForRevalidation ? <Text className="text-sm text-text-secondary">Fresh price requested</Text> : (
              <Button variant="outline" onPress={() => revalidate.mutate({ requirementId, proposalId })} loading={revalidate.isPending}>
                Ask for a fresh price
              </Button>
            )
          ) : null}
          {chooseable ? <Button variant="ghost" onPress={() => setRejecting(proposalId)}>Decline estimate</Button> : null}
        </View>
        {!sticky ? actions : null}

      <RejectQuoteDialog
        key={`reject-${proposalId}`}
        open={chooseable && rejecting === proposalId}
        onOpenChange={(open) => setRejecting(open ? proposalId : null)}
        vendorName={card.vendorName}
        replacementsRemaining={access.list?.replacementsRemaining ?? null}
        replacementKind={access.isA5 ? "visit" : "quote"}
        isPending={reject.isPending}
        onReject={(reason, note) => {
          setRejecting(null);
          reject.mutate({ requirementId, proposalId, reason, note });
        }}
      />
      <PriceAskSheet
        key={proposalId}
        open={priceAskable && asking === proposalId}
        onOpenChange={(open) => setAsking(open ? proposalId : null)}
        card={card}
        isPending={revision.isPending}
        error={revision.error}
        supportAction={supportAction}
        onSend={(input) => {
          revision.mutate({ requirementId, proposalId, ...input }, { onSuccess: () => setAsking(null) });
        }}
      />
    </Screen>
  );
}

function CustomerDiscountSummary({ card }: { readonly card: QuoteCardView }) {
  return (
    <View accessibilityLabel="Overall discount applied" className="rounded-[18px] border border-success-line bg-success-surface p-4">
      <View className="flex-row flex-wrap items-center justify-between gap-2">
        <Text className="font-semibold text-text">Overall discount applied</Text>
        <Badge tone="success">{card.discountPercent === null ? "Price reduced" : `${card.discountPercent}% off`}</Badge>
      </View>
      <View className="mt-3 gap-2">
        <View className="flex-row flex-wrap items-baseline justify-between gap-3">
          <Text className="text-sm text-text-secondary">Original estimate</Text>
          <Text className="text-sm text-text-secondary line-through">{card.discountBaseLabel}</Text>
        </View>
        <View className="flex-row flex-wrap items-baseline justify-between gap-3">
          <Text className="text-sm text-text-secondary">Overall discount</Text>
          <Text className="text-sm font-semibold text-success-text">−{card.discountLabel}</Text>
        </View>
        <View className="flex-row flex-wrap items-baseline justify-between gap-3 border-t border-success-line pt-2">
          <Text className="font-semibold text-text">Your final total</Text>
          <Text className="text-lg font-semibold text-text">{card.payableLabel}</Text>
        </View>
      </View>
      <Text className="mt-2 text-xs leading-5 text-success-text">
        The scope, terms and line-item rates are unchanged. The saving is spread across your payment stages automatically.
      </Text>
    </View>
  );
}

export function RevisionRequestNotice({
  request,
  priceLabel,
  payablePaise,
}: {
  request: NonNullable<QuoteCardView["revisionRequest"]>;
  priceLabel: string;
  payablePaise: number;
}) {
  const agreed =
    request.counteredDiscountPercent !== null &&
    request.requestedDiscountPercent !== null &&
    request.counteredDiscountPercent >= request.requestedDiscountPercent;
  const countered =
    request.isPriceAsk &&
    request.counteredDiscountPercent !== null &&
    request.requestedDiscountPercent !== null &&
    request.counteredDiscountPercent < request.requestedDiscountPercent;

  const tone =
    request.status === "OPEN"
      ? "border-info-line bg-info-surface"
      : request.status === "DECLINED"
        ? "border-line bg-surface-sunken"
        : "border-success-line bg-success-surface";

  const heading =
    request.status === "OPEN"
      ? request.isPriceAsk && request.requestedDiscountPercent !== null
        ? `Waiting for a reply · ${request.requestedDiscountPercent}% off requested`
        : "You asked for a revision — waiting for their answer"
      : request.status === "ANSWERED"
        ? countered
          ? `They came back at ${request.counteredDiscountPercent}%, not ${request.requestedDiscountPercent}%`
          : agreed
            ? "They agreed — a new estimate is on this request"
            : "They answered with a fresh estimate"
        : request.isPriceAsk
          ? "They cannot move on price"
          : "They could not make that change";

  return (
    <View className={cn("rounded-[14px] border px-4 py-3", tone)}>
      <Text className="text-sm font-semibold text-text">{heading}</Text>
      <Text className="mt-1 text-sm leading-6 text-text-secondary">
        {request.isPriceAsk && request.requestedDiscountPercent !== null
          ? `Requested total: ${discountPreview(payablePaise, request.requestedDiscountPercent * 100).newTotalLabel}`
          : request.reasonLabel}
        {request.excludedItems.length > 0 ? `: ${request.excludedItems.join(", ")}` : ""}
        {request.note !== null ? ` — “${request.note}”` : ""}
      </Text>
      {request.declineNote !== null ? (
        <Text className="mt-1 text-sm leading-6 text-text">Their note: “{request.declineNote}”</Text>
      ) : null}
      {request.status === "OPEN" ? (
        <Text className="mt-1 text-xs text-text-muted">
          This estimate stays valid, and you can still choose it at {priceLabel} while you wait.
        </Text>
      ) : null}
      {request.status === "DECLINED" ? (
        <Text className="mt-1 text-xs text-text-muted">Their estimate stands at {priceLabel}.</Text>
      ) : null}
    </View>
  );
}

function Section({ title, children, defaultOpen }: { title: string; children: ReactNode; defaultOpen?: boolean }) {
  return (
    <Disclosure summary={title} defaultOpen={defaultOpen ?? false} className="rounded-card border border-line bg-surface px-4 py-1">
      <View className="pb-3">{children}</View>
    </Disclosure>
  );
}

function Fact({ label, value, empty }: { label: string; value: string | null; empty?: string }) {
  if (value === null && empty === undefined) return null;
  return (
    <View className="max-w-full">
      <Text className="text-xs font-semibold text-text-muted">{label}</Text>
      <Text className={cn("mt-0.5 text-sm", value === null ? "text-warning-text" : "text-text")}>{value ?? empty}</Text>
    </View>
  );
}

function ShareButton({ card, lines, serviceName }: {
  card: QuoteCardView;
  lines: readonly PriceLineView[];
  serviceName: string;
}) {
  const [busy, setBusy] = useState(false);

  async function share() {
    if (busy) return;
    setBusy(true);
    try {
      await shareEstimatePdf(card, lines, serviceName);
    } catch {
      Alert.alert("Could not share the estimate", "Please try sharing the PDF again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <HeaderAction label={busy ? "Preparing PDF" : "Share estimate"} onPress={() => void share()}>
      {busy ? <ActivityIndicator color={COLOR_TOKENS.text} /> : <Share2 size={21} color={COLOR_TOKENS.text} />}
    </HeaderAction>
  );
}
