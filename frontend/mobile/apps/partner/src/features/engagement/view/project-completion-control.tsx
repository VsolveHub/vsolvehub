// Ported from frontend/apps/partner/features/engagement/view/project-completion-control.tsx
import { codeAttemptsRemaining, isWrongJobCode } from "@vsolve/api-client";
import { describeError } from "@vsolve/query/native";
import { Button, Card, Text, cn, useT } from "@vsolve/mobile-ui";
import { useState } from "react";
import { View } from "react-native";

import { useCompleteProjectWithCode, type Engagement } from "@/features/engagement/queries";
import { CodeBoxes, wrongCodeMessage } from "@/features/work-stack/view/code-boxes";

/**
 * "End project": the vendor types the completion code the customer reads out after checking the
 * finished work. It closes every funded stage and the project in one command.
 *
 * The phone app had the command (`useCompleteProjectWithCode`) but no screen for it, so a vendor
 * on the app could finish every stage and still not close the project. The web shows it in a
 * dialog; here it opens in place, because a dialog over the keyboard on a small phone hides the
 * boxes it asks for.
 */
export function ProjectCompletionControl({ engagement }: { readonly engagement: Engagement }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const completion = useCompleteProjectWithCode(engagement.id);
  const terminal = ["COMPLETED", "WARRANTY", "CLOSED"].includes(engagement.status);
  const allFunded = engagement.stages.every(
    (stage) => stage.status === "CANCELLED" || stage.funding_state === "FUNDED",
  );

  if (terminal) {
    return <Text className="text-sm font-semibold text-success-text">{t("work.projectCompletion.completed")}</Text>;
  }
  if (!allFunded || engagement.status === "DISPUTED" || engagement.status === "CANCELLED") return null;

  if (!open) {
    return (
      <Button size="xl" onPress={() => setOpen(true)}>
        {t("work.projectCompletion.endProject")}
      </Button>
    );
  }

  // From the server (contract 1.124.0), never guessed here.
  const length = engagement.completion_code_length;
  const wrongCode = isWrongJobCode(completion.error);

  function submit(digits: string) {
    if (digits.length !== length || completion.isPending) return;
    completion.mutate(
      { code: digits },
      {
        onSuccess: () => {
          setOpen(false);
          setCode("");
        },
        // Cleared so the next try is four deliberate taps; see `CodeBoxes`.
        onError: (error) => {
          if (isWrongJobCode(error)) setCode("");
        },
      },
    );
  }

  return (
    <Card className="gap-3 p-4">
      <Text className="text-lg font-extrabold text-text">{t("work.projectCompletion.dialogTitle")}</Text>
      <Text className="text-sm text-text-secondary">{t("work.projectCompletion.dialogDescription")}</Text>
      <CodeBoxes
        length={length}
        value={code}
        onChange={(next) => {
          setCode(next);
          if (completion.isError) completion.reset();
        }}
        onComplete={submit}
        error={wrongCode}
        disabled={completion.isPending}
        label={t("work.projectCompletion.codeLabel")}
      />
      <Text
        accessibilityLiveRegion="polite"
        className={cn("text-center text-sm", completion.isError ? "font-semibold text-danger-text" : "text-text-muted")}
      >
        {wrongCode
          ? wrongCodeMessage(t, codeAttemptsRemaining(completion.error))
          : completion.isError
            ? describeError(completion.error, "mutation").message
            : t("work.projectCompletion.codeDescription")}
      </Text>
      <View className="flex-row gap-3">
        <Button className="flex-1" variant="outline" disabled={completion.isPending} onPress={() => setOpen(false)}>
          {t("work.projectCompletion.notYet")}
        </Button>
        <Button
          className="flex-1"
          disabled={code.length !== length}
          loading={completion.isPending}
          loadingLabel={t("work.projectCompletion.completing")}
          onPress={() => submit(code)}
        >
          {t("work.projectCompletion.completeProject")}
        </Button>
      </View>
    </Card>
  );
}
