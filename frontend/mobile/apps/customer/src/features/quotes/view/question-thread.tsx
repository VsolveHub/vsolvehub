// Ported from frontend/apps/customer/features/quotes/view/question-thread-screen.tsx
import { describeError } from "@vsolve/query/native";
import { AppHeader, COLOR_TOKENS, ErrorState, Skeleton, Text, cn } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, RefreshControl, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { TalkToUs, requestSupportMessage } from "@/features/support/view/talk-to-us";
import { requestEstimateHref, requestQuotesHref } from "@/lib/routes";

import type { QuestionView } from "../adapters";
import { useAnswerQuestion, useAskVendorQuestion, useEntitledQuoteList } from "../queries";
import { AccessRefusal } from "./access-refusal";
import { useEstimateRevision } from "./use-estimate-revision";
import { ChatComposer } from "./chat-controls";

const MAX_OPEN_QUESTIONS = 3;

function formatAt(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", {
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function QuestionThread({ requirementId, proposalId }: { requirementId: string; proposalId: string }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const access = useEntitledQuoteList(requirementId);
  const answer = useAnswerQuestion();
  const ask = useAskVendorQuestion();
  const { card } = useEstimateRevision(access.list?.cards ?? [], proposalId);
  const supportAction = (
    <TalkToUs
      variant="outline"
      label="Talk to us about this"
      message={requestSupportMessage(requirementId)}
    />
  );

  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} className="flex-1 bg-canvas"
      style={{ paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }}>
      <AppHeader title={card?.vendorName ?? "Questions"} backLabel="Back to estimate" onBack={() => {
        if (router.canGoBack()) router.back();
        else router.replace(requestEstimateHref(requirementId, card?.proposalId ?? proposalId, card?.siteVisitId) as never);
      }} />
      {access.isPending ? (
        <View accessibilityState={{ busy: true }} className="py-6">
          <Text className="sr-only">Loading</Text>
          <Skeleton className="h-40 w-full" />
        </View>
      ) : card === null && access.error ? (
        <AccessRefusal error={access.error} attempting="load questions" supportAction={supportAction} onRetry={() => void access.refetch()} />
      ) : card === null ? (
        <View className="py-6">
          <ErrorState
            title="This version is no longer available"
            message="Check the latest estimates for this request."
            severity="warning"
            actionLabel="See all estimates"
            onAction={() => router.replace(requestQuotesHref(requirementId) as never)}
          />
        </View>
      ) : (
        <View className="mx-auto w-full max-w-2xl flex-1">
          <AccessRefusal error={answer.error} attempting="send that answer" supportAction={supportAction} />
          {ask.error && !answer.error ? (
            <ErrorState
              inline
              title={describeError(ask.error, "mutation").title}
              message={describeError(ask.error, "mutation").message}
              severity="error"
            />
          ) : null}
          <ThreadBody
            questions={card.questions}
            vendorName={card.vendorName}
            canAsk={access.entitled}
            isAnswering={answer.isPending}
            isAsking={ask.isPending}
            onRefresh={async () => { await access.refetch(); }}
            onAnswer={(questionId, text, onSuccess) => answer.mutate({ requirementId, questionId, answer: text }, { onSuccess })}
            onAsk={(question, onSuccess) => ask.mutate({ requirementId, proposalId: card.proposalId, question }, { onSuccess })}
          />
        </View>
      )}
    </KeyboardAvoidingView>
  );
}

function ThreadBody({
  questions,
  vendorName,
  onAnswer,
  onAsk,
  onRefresh,
  isAnswering,
  isAsking,
  canAsk,
}: {
  questions: readonly QuestionView[];
  vendorName: string | null;
  onAnswer: (questionId: string, answer: string, onSuccess: () => void) => void;
  onAsk?: (question: string, onSuccess: () => void) => void;
  onRefresh?: () => Promise<void>;
  isAnswering: boolean;
  isAsking: boolean;
  canAsk: boolean;
}) {
  const insets = useSafeAreaInsets();
  const [draft, setDraft] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  const handleRefresh = async () => {
    if (onRefresh) {
      setRefreshing(true);
      await onRefresh();
      setRefreshing(false);
    }
  };

  const openMine = questions.filter((question) => question.askedByRole === "CUSTOMER" && question.answer === null).length;
  const left = Math.max(0, MAX_OPEN_QUESTIONS - openMine);
  const who = vendorName ?? "Professional";
  const pendingVendorQuestion = questions.find(
    (q) => (q.askedByRole === "VENDOR" || q.askedByRole === "OPERATIONS") && q.answer === null,
  );
  const blocked = isAnswering || isAsking || (pendingVendorQuestion === undefined && (!canAsk || left === 0));

  function handleSubmit() {
    if (draft.trim() === "" || isAnswering || isAsking) return;
    if (pendingVendorQuestion) {
      onAnswer(pendingVendorQuestion.id, draft.trim(), () => setDraft(""));
    } else if (onAsk && canAsk && left > 0) {
      onAsk(draft.trim(), () => setDraft(""));
    }
  }

  return (
    <View className="flex-1 justify-between">
      <ScrollView
        className="flex-1"
        keyboardShouldPersistTaps="handled"
        contentContainerClassName="mx-auto w-full max-w-2xl gap-4 p-4"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            colors={[COLOR_TOKENS.action]}
            tintColor={COLOR_TOKENS.action}
          />
        }
      >
        <Text className="text-center text-xs text-text-muted">Keep details to the work. Phone numbers unlock once booked.</Text>
        {questions.length === 0 ? (
          <View className="rounded-card border border-line bg-surface-sunken p-6">
            <Text className="text-center text-sm font-semibold text-text">No questions asked yet</Text>
            <Text className="mt-1 text-center text-xs text-text-muted">
              Use this chat to ask {who} about job scope, timing, materials, or site details.
            </Text>
          </View>
        ) : (
          questions.map((question) => {
            const isVendor = question.askedByRole === "VENDOR" || question.askedByRole === "OPERATIONS";
            return (
              <View key={question.id} className="gap-2">
                <ChatBubble side={isVendor ? "theirs" : "mine"} who={isVendor ? who : "You"} at={question.askedAt}>
                  {question.question}
                </ChatBubble>
                {question.answer !== null && question.answer.trim() !== "" ? (
                  <ChatBubble
                    side={isVendor ? "mine" : "theirs"}
                    who={isVendor ? "You" : who}
                    at={question.answeredAt ?? question.askedAt}
                  >
                    {question.answer}
                  </ChatBubble>
                ) : isVendor ? (
                  <Text className="pl-2 text-left text-xs font-medium text-warning-text">
                    Waiting for your reply below…
                  </Text>
                ) : (
                  <Text className="pr-2 text-right text-xs font-medium text-text-muted">
                    Waiting for {who} to answer…
                  </Text>
                )}
              </View>
            );
          })
        )}
      </ScrollView>

      {canAsk && !pendingVendorQuestion ? (
        <Text className="px-4 py-1 text-right text-xs text-text-muted">{left} {left === 1 ? "question" : "questions"} left</Text>
      ) : null}
      <ChatComposer draft={draft} onChange={setDraft} disabled={blocked} bottom={insets.bottom} onSend={handleSubmit}
        placeholder={pendingVendorQuestion ? "Type your answer…" : left > 0 ? "Ask a question…" : "Wait for a reply…"} />
    </View>
  );
}

function ChatBubble({
  side,
  at,
  who,
  children,
}: {
  side: "mine" | "theirs";
  at: string;
  who: string;
  children: string;
}) {
  const isMine = side === "mine";
  return (
    <View className={cn("gap-1", isMine ? "items-end" : "items-start")}>
      <View
        className={cn(
          "max-w-[85%] rounded-[18px] px-4 py-2.5",
          isMine ? "rounded-br-[4px] bg-navy-900" : "rounded-bl-[4px] border border-line/70 bg-surface",
        )}
      >
        <Text className={cn("text-sm leading-relaxed", isMine ? "text-white" : "text-navy-900")}>{children}</Text>
      </View>
      <Text className="px-1.5 text-xs text-text-muted">
        {who} · {formatAt(at)}
      </Text>
    </View>
  );
}
