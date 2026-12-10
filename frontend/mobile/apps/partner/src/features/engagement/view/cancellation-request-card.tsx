// Ported from frontend/apps/partner/features/engagement/view/cancellation-request-card.tsx
import { awaitsPartnerAnswer, describeError } from "@vsolve/query/native";
import { Button, ConfirmAction, Text, useT } from "@vsolve/mobile-ui";
import { useState } from "react";
import { View } from "react-native";

import { useDecideCancellation, useLiveCancellation } from "../cancellation-queries";

/**
 * "The customer wants to cancel": the only place a professional can answer. Without it the
 * Customer's cancellation waits until it lapses into an Operations case.
 *
 * Renders nothing when there is no cancellation, which is almost always.
 */
export function CancellationRequestCard({ requirementId }: { readonly requirementId: string }) {
  const t = useT();
  const live = useLiveCancellation(requirementId);
  const decide = useDecideCancellation(requirementId);
  const [answer, setAnswer] = useState<"agree" | "disagree" | null>(null);
  const cancellation = live.data;

  if (!cancellation) return null;

  if (cancellation.status === "DISPUTED") {
    return (
      <View className="rounded-card border border-warning-line bg-warning-surface p-4">
        <Text className="text-sm font-semibold leading-6 text-warning-text">
          {t("work.cancellation.review")}
        </Text>
      </View>
    );
  }

  if (!awaitsPartnerAnswer(cancellation)) return null;

  const open = (next: "agree" | "disagree") => {
    decide.reset();
    setAnswer(next);
  };

  return (
    <View className="gap-3 rounded-card border border-warning-line bg-warning-surface p-4">
      <View>
        <Text accessibilityRole="header" className="text-base font-bold text-text">
          {t("work.cancellation.title")}
        </Text>
        <Text className="mt-1 text-sm leading-6 text-text-secondary">
          {t("work.cancellation.body")}
        </Text>
      </View>
      <View className="gap-2">
        <Button variant="danger" onPress={() => open("agree")}>
          {t("work.cancellation.agree")}
        </Button>
        <Button variant="outline" onPress={() => open("disagree")}>
          {t("work.cancellation.disagree")}
        </Button>
      </View>
      <ConfirmAction
        open={answer !== null}
        onOpenChange={(next) => {
          if (!next) setAnswer(null);
        }}
        title={t(answer === "disagree" ? "work.cancellation.disagreeTitle" : "work.cancellation.agreeTitle")}
        consequence={t(answer === "disagree" ? "work.cancellation.disagreeBody" : "work.cancellation.agreeBody")}
        confirmLabel={t(answer === "disagree" ? "work.cancellation.disagree" : "work.cancellation.agree")}
        cancelLabel={t("work.cancellation.back")}
        destructive={answer !== "disagree"}
        pending={decide.isPending}
        onConfirm={() =>
          decide.mutate(
            { cancellationId: cancellation.id, confirm: answer === "agree" },
            { onSuccess: () => setAnswer(null) },
          )
        }
      >
        {decide.isError ? (
          <Text accessibilityRole="alert" className="text-sm font-semibold text-danger-text">
            {describeError(decide.error, "mutation").message}
          </Text>
        ) : null}
      </ConfirmAction>
    </View>
  );
}
