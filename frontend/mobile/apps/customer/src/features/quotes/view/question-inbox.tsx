// Ported from frontend/apps/customer/features/quotes/view/question-inbox.tsx
import { AppHeader, Text, cn, useKeyboardHeight } from "@vsolve/mobile-ui";
import type { ReactNode } from "react";
import { useState } from "react";
import { Modal, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ChatAction, ChatComposer } from "./chat-controls";
import { toQuestionView } from "../adapters";
import { useAnswerQuestion, useRequirementQuestions } from "../queries";
import { AccessRefusal } from "./access-refusal";

function when(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function QuestionInbox({
  requirementId,
  supportAction,
  open: controlledOpen,
  onOpenChange,
}: {
  requirementId: string;
  supportAction?: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight();
  const [internalOpen, setInternalOpen] = useState(false);
  const isControlled = controlledOpen !== undefined;
  const isOpen = isControlled ? controlledOpen : internalOpen;
  const setIsOpen = (next: boolean) => {
    if (!isControlled) setInternalOpen(next);
    onOpenChange?.(next);
  };

  const query = useRequirementQuestions(requirementId);
  const answer = useAnswerQuestion();
  const [draftAnswer, setDraftAnswer] = useState("");
  const allQuestions = (query.data?.questions ?? []).map(toQuestionView);
  const waiting = allQuestions.filter((question) => (question.askedByRole === "VENDOR" || question.askedByRole === "OPERATIONS") && question.answer === null);
  const activeQuestionToAnswer = waiting.length > 0 ? waiting[0] : null;

  return (
    <>
      {allQuestions.length > 0 ? <ChatAction waiting={waiting.length} onPress={() => setIsOpen(true)} /> : null}
      <Modal visible={isOpen} animationType="slide" onRequestClose={() => setIsOpen(false)}>
        <View testID="chat-window" className="flex-1 bg-canvas" style={{ paddingTop: insets.top, paddingBottom: keyboardHeight, paddingLeft: insets.left, paddingRight: insets.right }}>
          <AppHeader title="Questions" onBack={() => setIsOpen(false)} backLabel="Back to request" />

          <ScrollView className="flex-1" keyboardShouldPersistTaps="handled" contentContainerClassName="gap-4 p-4">
            <AccessRefusal error={answer.error} attempting="send that answer" supportAction={supportAction} />
            <Text className="text-center text-xs text-text-muted">Keep details to the work. Direct phone numbers unlock once booked.</Text>
            {allQuestions.length === 0 ? (
              <View className="min-h-56 items-center justify-center px-6">
                <Text className="text-sm font-medium text-navy-900">No questions yet</Text>
                <Text className="mt-1 text-center text-xs leading-relaxed text-text-secondary">
                  Have questions regarding site access, materials, or requirements? Messages from professionals will appear here.
                </Text>
              </View>
            ) : (
              allQuestions.map((row) => {
                const isPro = row.askedByRole === "VENDOR" || row.askedByRole === "OPERATIONS";
                return (
                  <View key={row.id} className="gap-2">
                    <ChatBubble side={isPro ? "theirs" : "mine"} at={row.askedAt}>
                      {row.question}
                    </ChatBubble>
                    {row.answer !== null && row.answer.trim() !== "" ? (
                      <ChatBubble side={isPro ? "mine" : "theirs"} at={row.answeredAt ?? row.askedAt}>
                        {row.answer}
                      </ChatBubble>
                    ) : isPro ? (
                      <Text className="pl-2 text-left text-xs font-medium text-warning-text">
                        Waiting for your reply
                      </Text>
                    ) : null}
                  </View>
                );
              })
            )}
          </ScrollView>

          {activeQuestionToAnswer ? (
            <ChatComposer
              placeholder="Type your answer…"
              draft={draftAnswer}
              onChange={setDraftAnswer}
              disabled={answer.isPending}
              bottom={keyboardHeight ? 0 : insets.bottom}
              onSend={() => {
                if (draftAnswer.trim() === "" || answer.isPending || activeQuestionToAnswer === null) return;
                answer.mutate(
                  { requirementId, questionId: activeQuestionToAnswer.id, answer: draftAnswer.trim() },
                  { onSuccess: () => setDraftAnswer("") },
                );
              }}
            />
          ) : (
            <View className="border-t border-line bg-surface p-3.5" style={{ paddingBottom: Math.max(16, insets.bottom) }}>
              <Text className="text-center text-xs text-text-muted">
                {allQuestions.some((question) => question.answer === null) ? "Waiting for a reply" : "All questions have been answered."}
              </Text>
            </View>
          )}
        </View>
      </Modal>
    </>
  );
}

function ChatBubble({ side, at, children }: { side: "mine" | "theirs"; at: string; children: string }) {
  const isMine = side === "mine";
  return (
    <View className={cn("gap-1", isMine ? "items-end" : "items-start")}>
      <View
        className={cn(
          "max-w-[84%] rounded-2xl px-4 py-2.5",
          isMine ? "rounded-br-sm bg-navy-900" : "rounded-bl-sm border border-line/80 bg-white",
        )}
      >
        <Text className={cn("text-sm leading-relaxed", isMine ? "text-white" : "text-navy-900")}>{children}</Text>
        <Text className={cn("mt-1 text-right text-xs", isMine ? "text-navy-200" : "text-text-muted")}>{when(at)}</Text>
      </View>
    </View>
  );
}
