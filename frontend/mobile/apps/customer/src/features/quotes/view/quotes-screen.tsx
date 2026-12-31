// Ported from frontend/apps/customer/features/quotes/view/quotes-screen.tsx
import {
  blocksNewSelection,
  describeError,
  isSelectionConflict,
  isUnlockRequired,
  isVisitPlanRequired,
  useServerCountdown,
  type RejectionReason,
} from "@vsolve/query/native";
import { AppHeader, COLOR_TOKENS, Button, EmptyState, ErrorState, Skeleton, Text, buttonStyles } from "@vsolve/mobile-ui";
import { Link, useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";

import { useVisitPlan } from "@/features/access/queries";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRequirement } from "@/features/requirement/queries";
import { TalkToUs, requestSupportMessage } from "@/features/support/view/talk-to-us";
import { estimateConfirmHref, estimateQuestionsHref, requestEstimateHref, requestHref } from "@/lib/routes";

import {
  priceSpread,
  scopeGaps,
  stageTotalMismatchPaise,
  toSelectionView,
  unansweredVendorQuestions,
  type QuoteListView,
} from "../adapters";
import {
  useEntitledQuoteList,
  useRejectQuote,
  useRequestRevision,
  useRevalidateQuote,
  useSelection,
} from "../queries";
import { AccessRefusal } from "./access-refusal";
import { PriceAskSheet } from "./price-ask-sheet";
import { QuestionInbox } from "./question-inbox";
import { QuoteCard } from "./quote-card";
import { QuoteComparison } from "./quote-comparison";
import { RejectQuoteDialog } from "./reject-quote-dialog";
import { SelectionStatus } from "./selection-status";
import { ShoppingListCard } from "./shopping-list-card";
import { StageMismatchNotice } from "./stage-mismatch-notice";
import { titleForSlug } from "./title-for-slug";
import { canAskAboutPrice } from "../adapters";

export interface QuotesScreenProps {
  requirementId: string;
  requestHref?: string;
}

function countWord(count: number): string {
  return count === 1 ? "One" : count === 2 ? "Two" : count === 3 ? "Three" : String(count);
}

function VisitProgress({ arrived, expected }: { arrived: number; expected: number }) {
  const total = Math.max(expected, arrived);
  return (
    <Text className="mt-2 text-sm font-semibold text-text-secondary">
      {Array.from({ length: total }, (_, index) => (index < arrived ? "●" : "○")).join(" ")}{" "}
      {arrived >= total
        ? `all ${total} ${total === 1 ? "visit" : "visits"} done`
        : `${arrived} of ${total} visits done`}
    </Text>
  );
}

function SupportLink({ requirementId }: { requirementId: string }) {
  return (
    <TalkToUs
      variant="outline"
      label="Talk to us about this"
      message={requestSupportMessage(requirementId)}
    />
  );
}

export function QuotesScreen({ requirementId, requestHref: requestHrefProp }: QuotesScreenProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const backHref = requestHrefProp ?? requestHref(requirementId);
  const access = useEntitledQuoteList(requirementId);
  const planQuery = useVisitPlan(requirementId);
  const requirementQuery = useRequirement(requirementId);
  const selectionQuery = useSelection(requirementId);

  const reject = useRejectQuote();
  const revalidate = useRevalidateQuote();
  const revision = useRequestRevision();

  const [rejecting, setRejecting] = useState<string | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [chatOpen, setChatOpen] = useState(false);

  const list = access.list;
  const isA5 = access.isA5;
  const selection =
    selectionQuery.data === undefined || selectionQuery.data === null
      ? null
      : toSelectionView(selectionQuery.data);
  const countdown = useServerCountdown(selection?.reconfirmBy ?? null, 30_000);
  const selectedCard =
    selection === null ? null : (list?.cards.find((card) => card.proposalId === selection.proposalId) ?? null);

  const canChoose = selectionQuery.isSuccess && !access.error && !blocksNewSelection(selectionQuery.data ?? null);
  const defaultPicked =
    canChoose && list !== null
      ? (list.cards.find((card) => card.isSelectable && !card.isExpired)?.proposalId ?? null)
      : null;
  const pickedId = picked ?? defaultPicked;
  const pickedCard = list?.cards.find((card) => card.proposalId === pickedId) ?? null;
  const askingCard = list?.cards.find((card) => card.proposalId === asking) ?? null;

  const supportAction = <SupportLink requirementId={requirementId} />;
  const requestLabel =
    requirementQuery.data === undefined ? "This request" : titleForSlug(requirementQuery.data.category_slug);
  const expected = planQuery.data?.plan?.plan_size ?? null;
  const arrived = list?.cards.length ?? 0;
  const waiting = list === null ? [] : unansweredVendorQuestions(list.cards);
  const spread = list === null ? null : priceSpread(list.cards, list.isComparableOnOneBasis);
  const noun = isA5 ? "estimate" : "quote";
  const [refreshing, setRefreshing] = useState(false);

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([access.refetch(), planQuery.refetch(), requirementQuery.refetch(), selectionQuery.refetch()]);
    setRefreshing(false);
  };

  return (
    <View className="flex-1 bg-canvas">
      <View className="flex-1 bg-canvas" style={{ paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }}>
        <AppHeader title="Estimates" onBack={() => router.canGoBack() ? router.back() : router.replace(backHref as never)}
          actions={<QuestionInbox requirementId={requirementId} supportAction={supportAction} open={chatOpen} onOpenChange={setChatOpen} />} />
        <ScrollView
          className="flex-1"
          contentContainerStyle={{
            paddingTop: 16,
            paddingBottom: Math.max(insets.bottom + 24, 40),
            paddingHorizontal: 16,
          }}
          contentContainerClassName="mx-auto w-full max-w-[1180px] gap-4"
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[COLOR_TOKENS.action]} tintColor={COLOR_TOKENS.action} />
          }
        >
  
          <View>
            <Text className="text-xl font-semibold leading-snug text-text">
              {arrived === 0
                ? `No ${noun}s yet.`
                : `${countWord(arrived)} ${arrived === 1 ? noun : `${noun}s`} in.`}
            </Text>
            {spread !== null ? (
              <Text className="mt-1 text-sm font-medium text-text-secondary">
                {spread.lowLabel} — {spread.highLabel}
                <Text className="text-sm font-semibold text-text-muted"> · spread {spread.spreadPercent}%</Text>
              </Text>
            ) : null}
            {expected !== null && expected > 0 ? <VisitProgress arrived={arrived} expected={expected} /> : null}
          </View>
  
          {selection !== null ? (
            <SelectionStatus
              selection={selection}
              vendorName={selectedCard?.vendorName ?? null}
              reconfirmRemaining={countdown?.isExpired === false ? countdown.announce : null}
              supportAction={supportAction}
            />
          ) : null}
  
          {waiting.length > 0 ? (
            <View className="rounded-[14px] border border-warning-line bg-warning-surface px-4 py-3">
              <Text className="text-sm font-medium text-text">
                {waiting.length === 1
                  ? `${waiting[0]!.card.vendorName ?? "A professional"} asked you a question`
                  : `${waiting.length} questions are waiting on you`}
              </Text>
              <Text className="mt-0.5 text-sm leading-6 text-text-secondary">“{waiting[0]!.question.question}”</Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => setChatOpen(true)}
                className={buttonStyles({ variant: "primary", size: "sm", className: "mt-2" })}
              >
                <Text className="text-xs font-semibold text-action-text">Answer</Text>
              </Pressable>
            </View>
          ) : null}
  
          <AccessRefusal error={reject.error} attempting="turn this estimate down" supportAction={supportAction} />
          <AccessRefusal error={revalidate.error} attempting="ask for a fresh price" supportAction={supportAction} />
  
          <QuoteBody
            requirementId={requirementId}
            accessPending={access.isPending}
            entitled={access.entitled}
            isA5={isA5}
            serviceName={requestLabel}
            quotesError={access.error}
            onRetryQuotes={access.refetch}
            list={list}
            canChoose={canChoose}
            picked={pickedId}
            chosenId={selection?.proposalId ?? null}
            onPick={setPicked}
            isRevalidating={revalidate.isPending}
            onReject={setRejecting}
            onAskAboutPrice={(id) => { revision.reset(); setAsking(id); }}
            onRevalidate={(proposalId) => revalidate.mutate({ requirementId, proposalId })}
            requestHref={backHref}
          />
  
          {isSelectionConflict(selectionQuery.error) ? (
            <ErrorState
              title="Somebody chose first"
              message="Another session picked a professional a moment ago. This page shows what actually happened."
              severity="warning"
              inline
            />
          ) : null}
        </ScrollView>
      </View>

      {pickedCard !== null && canChoose ? (
        <View className="gap-3 border-t border-line bg-surface px-4 pt-3" style={{ paddingBottom: Math.max(insets.bottom, 12) }}>
          <View>
            <Text className="text-sm font-semibold text-text">
              {pickedCard.vendorName ?? "This professional"} · {pickedCard.payableLabel}
            </Text>
            <Text className="mt-0.5 text-xs font-medium leading-5 text-text-secondary">
              You confirm what you are agreeing to on the next screen. Nothing is charged now.
            </Text>
          </View>
          <Button
            className="min-w-[198px] justify-between gap-4 px-7"
            onPress={() => router.push(estimateConfirmHref(requirementId, pickedCard.proposalId) as never)}
          >
            {`Choose ${pickedCard.vendorName ?? "this professional"} ›`}
          </Button>
        </View>
      ) : null}

      <RejectQuoteDialog
        open={rejecting !== null}
        onOpenChange={(open) => setRejecting(open ? rejecting : null)}
        vendorName={list?.cards.find((card) => card.proposalId === rejecting)?.vendorName ?? null}
        replacementsRemaining={list?.replacementsRemaining ?? null}
        replacementKind={isA5 ? "visit" : "quote"}
        isPending={reject.isPending}
        onReject={(reason: RejectionReason, note: string) => {
          const proposalId = rejecting;
          setRejecting(null);
          if (proposalId !== null) reject.mutate({ requirementId, proposalId, reason, note });
        }}
      />
      <PriceAskSheet
        open={canChoose && askingCard !== null && askingCard.isSelectable && !askingCard.isExpired && askingCard.revisionRequest?.status !== "OPEN"}
        onOpenChange={(open) => setAsking(open ? asking : null)}
        card={askingCard}
        isPending={revision.isPending}
        error={revision.error}
        supportAction={supportAction}
        onSend={(input) => {
          const proposalId = asking;
          if (proposalId === null) return;
          revision.mutate({ requirementId, proposalId, ...input }, { onSuccess: () => setAsking(null) });
        }}
      />

    </View>
  );
}

function QuoteBody({
  requirementId,
  accessPending,
  entitled,
  isA5,
  serviceName,
  quotesError,
  onRetryQuotes,
  list,
  canChoose,
  picked,
  chosenId,
  onPick,
  isRevalidating,
  onReject,
  onAskAboutPrice,
  onRevalidate,
  requestHref: href,
}: {
  requirementId: string;
  accessPending: boolean;
  entitled: boolean;
  isA5: boolean;
  serviceName: string;
  quotesError: unknown;
  onRetryQuotes: () => void;
  list: QuoteListView | null;
  canChoose: boolean;
  picked: string | null;
  chosenId: string | null;
  onPick: (proposalId: string) => void;
  isRevalidating: boolean;
  onReject: (proposalId: string) => void;
  onAskAboutPrice: (proposalId: string) => void;
  onRevalidate: (proposalId: string) => void;
  requestHref: string;
}) {
  if (accessPending) {
    return (
      <View accessibilityState={{ busy: true }}>
        <Text className="sr-only">Loading your estimates</Text>
        <Skeleton className="h-64 w-full" />
      </View>
    );
  }

  if (!entitled) {
    return (
      <EmptyState
        title={isA5 ? "Your estimates are not ready yet" : "These quotes are not unlocked yet"}
        description={
          isA5
            ? "Once a professional has visited and written your estimate, it appears here in full — you will not be asked to pay again to read it."
            : "Unlock them from your request to read the full scope, price and terms."
        }
        action={
          <Link href={href as never} asChild>
            <Pressable accessibilityRole="button" className={buttonStyles({ variant: "primary" })}>
              <Text className="text-sm font-semibold text-action-text">Back to this request</Text>
            </Pressable>
          </Link>
        }
      />
    );
  }

  if (quotesError !== null && quotesError !== undefined) {
    if (isUnlockRequired(quotesError) || isVisitPlanRequired(quotesError)) {
      return (
        <EmptyState
          title="You cannot read these right now"
          description="Your access to these estimates has changed since this page loaded. Open your request to see where it stands."
          action={
            <Link href={href as never} asChild>
              <Pressable accessibilityRole="button" className={buttonStyles({ variant: "primary" })}>
                <Text className="text-sm font-semibold text-action-text">Back to this request</Text>
              </Pressable>
            </Link>
          }
        />
      );
    }
    const presentation = describeError(quotesError, "read");
    return (
      <ErrorState
        title={presentation.title}
        message={presentation.message}
        severity={presentation.severity}
        actionLabel="Try again"
        onAction={onRetryQuotes}
        reference={presentation.reference}
      />
    );
  }

  if (list === null || list.cards.length === 0) {
    return (
      <EmptyState
        title={isA5 ? "No estimates yet" : "No quotes yet"}
        description={
          isA5
            ? "The professionals who visit write your estimate on site. They appear here as they arrive."
            : "Nothing has arrived yet. We will tell you when it does."
        }
      />
    );
  }

  const cards = list.cards;
  const cardList = (
    <View className="gap-4">
      {cards.map((card, index) => (
        <QuoteCard
          key={card.proposalId}
          card={card}
          index={index}
          detailHref={requestEstimateHref(requirementId, card.proposalId, card.siteVisitId)}
          questionsHref={estimateQuestionsHref(requirementId, card.proposalId)}
          scopeGaps={scopeGaps(card, cards)}
          siblings={cards}
          onPick={canChoose ? onPick : undefined}
          isPicked={picked === card.proposalId}
          isChosen={chosenId === card.proposalId}
          onReject={canChoose ? onReject : undefined}
          onRequestRevision={canChoose ? onAskAboutPrice : undefined}
          onAskAboutPrice={canChoose ? onAskAboutPrice : undefined}
          onRevalidate={onRevalidate}
          isRevalidating={isRevalidating}
        />
      ))}
    </View>
  );

  if (cards.length === 1) {
    const only = cards[0]!;
    const mismatch = stageTotalMismatchPaise(only);
    return (
      <View className="gap-4">
        <View className="min-w-0 gap-4">
          {mismatch !== null ? <StageMismatchNotice card={only} driftPaise={mismatch} /> : null}
          {cardList}
        </View>
        <View className="gap-4">
          {only.materialFulfilmentMode === "CUSTOMER_PROCURES" ? (
            <ShoppingListCard
              requirementId={requirementId}
              proposalId={only.proposalId}
              rows={only.materialList}
              brandTierLabel={only.brandTierLabel}
              vendorName={only.vendorName}
              serviceName={serviceName}
            />
          ) : null}
          <View>
            {canChoose && only.isSelectable ? (
              <View className="mt-4 gap-2">
                <Button variant="outline" onPress={() => onReject(only.proposalId)}>
                  {`Get another ${isA5 ? "estimate" : "quote"} — free`}
                </Button>
                {canAskAboutPrice(only) ? (
                  <Button variant="outline" onPress={() => onAskAboutPrice(only.proposalId)}>
                    Ask for a change
                  </Button>
                ) : null}
              </View>
            ) : null}
          </View>
        </View>
      </View>
    );
  }

  return (
    <View className="gap-2">
      {cardList}
      <View className="mt-2">
        <QuoteComparison
          cards={cards}
          isComparableOnOneBasis={list.isComparableOnOneBasis}
          detailHrefFor={(proposalId) => requestEstimateHref(requirementId, proposalId, cards.find((entry) => entry.proposalId === proposalId)?.siteVisitId)}
          confirmHrefFor={(proposalId) => estimateConfirmHref(requirementId, proposalId)}
          pickedId={picked}
          chosenId={chosenId}
          onPick={canChoose ? onPick : undefined}
          canChoose={canChoose}
        />
      </View>
      {!canChoose ? (
        <Text className="text-sm leading-6 text-text-secondary">
          You have already chosen one of these, so the others cannot be picked while that stands. If it falls through, they come back — at no extra charge.
        </Text>
      ) : null}
    </View>
  );
}
